const { app, net } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');
const semver = require('semver');

const GITHUB_REPO = 'johngori/purabebot';
const MAX_INSTALLER_BYTES = 500 * 1024 * 1024;

/**
 * Only accept installer URLs that point at this repository's release assets.
 */
function isTrustedDownloadUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:'
      && u.hostname === 'github.com'
      && u.pathname.startsWith(`/${GITHUB_REPO}/releases/download/`);
  } catch (e) {
    return false;
  }
}

/**
 * GitHub reports a SHA-256 for each release asset as "sha256:<hex>".
 */
function parseSha256Digest(digest) {
  if (typeof digest !== 'string') return null;
  const m = digest.match(/^sha256:([0-9a-f]{64})$/i);
  return m ? m[1].toLowerCase() : null;
}

/**
 * Clean version string like 'v2.0.1' -> '2.0.1'
 */
function normalizeVersion(ver) {
  if (!ver) return null;
  const match = ver.match(/\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?/);
  return match ? match[0] : null;
}

/**
 * Fetch latest release from GitHub
 */
async function fetchLatestRelease() {
  const url = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
  const response = await net.fetch(url, {
    headers: {
      'User-Agent': `purabebot-updater/${app.getVersion()}`,
      'Accept': 'application/vnd.github.v3+json'
    }
  });

  if (!response.ok) {
    throw new Error(`GitHub API error: ${response.status} ${response.statusText}`);
  }

  return await response.json();
}

/**
 * Check if a newer version is available on GitHub Releases
 */
async function checkForUpdates() {
  const currentVersion = app.getVersion();
  const release = await fetchLatestRelease();

  if (!release || !release.tag_name) {
    return { hasUpdate: false };
  }

  const latestVersion = normalizeVersion(release.tag_name);
  if (!latestVersion) {
    return { hasUpdate: false };
  }

  const hasUpdate = semver.gt(latestVersion, currentVersion);
  if (!hasUpdate) {
    return { hasUpdate: false, currentVersion, latestVersion };
  }

  // Find Windows installer (.exe)
  const assets = release.assets || [];
  let installerAsset = assets.find(a => a.name && a.name.endsWith('.exe') && a.name.toLowerCase().includes('setup'));
  if (!installerAsset) {
    installerAsset = assets.find(a => a.name && a.name.endsWith('.exe'));
  }

  const sha256 = installerAsset ? parseSha256Digest(installerAsset.digest) : null;

  // Without a trusted URL and a checksum, don't offer an in-app install.
  if (!installerAsset || !sha256 || !isTrustedDownloadUrl(installerAsset.browser_download_url)) {
    return {
      hasUpdate: true,
      hasInstaller: false,
      currentVersion,
      latestVersion,
      releaseUrl: release.html_url,
      releaseNotes: release.body
    };
  }

  return {
    hasUpdate: true,
    hasInstaller: true,
    currentVersion,
    latestVersion,
    assetName: installerAsset.name,
    downloadUrl: installerAsset.browser_download_url,
    sha256,
    releaseUrl: release.html_url,
    releaseNotes: release.body
  };
}

/**
 * Download the installer into a fresh private temp folder and verify its SHA-256
 * against the digest GitHub reports for the release asset.
 */
async function downloadInstaller(updateInfo, onProgress) {
  const { downloadUrl, sha256, latestVersion } = updateInfo;
  if (!isTrustedDownloadUrl(downloadUrl)) {
    throw new Error('Untrusted download URL');
  }
  if (!sha256) {
    throw new Error('Missing installer checksum');
  }
  const version = normalizeVersion(latestVersion);
  if (!version) {
    throw new Error('Invalid version');
  }

  const response = await net.fetch(downloadUrl, {
    headers: {
      'User-Agent': `purabebot-updater/${app.getVersion()}`
    }
  });
  if (!response.ok) {
    throw new Error(`Download failed with status: ${response.status}`);
  }

  const totalBytes = parseInt(response.headers.get('content-length') || '0', 10);
  if (totalBytes > MAX_INSTALLER_BYTES) {
    throw new Error('Installer is too large');
  }

  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'purabebot-update-'));
  const destPath = path.join(dir, `purabebot-setup-${version}.exe`);
  const hash = crypto.createHash('sha256');
  const fileStream = fs.createWriteStream(destPath);
  const finished = new Promise((resolve, reject) => {
    fileStream.on('finish', resolve);
    fileStream.on('error', reject);
  });

  const cleanup = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} };

  try {
    const reader = response.body.getReader();
    let receivedBytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      receivedBytes += value.length;
      if (receivedBytes > MAX_INSTALLER_BYTES) {
        throw new Error('Installer is too large');
      }
      const chunk = Buffer.from(value);
      hash.update(chunk);
      if (!fileStream.write(chunk)) {
        await new Promise(r => fileStream.once('drain', r));
      }
      if (totalBytes > 0 && typeof onProgress === 'function') {
        onProgress(Math.min(100, Math.round((receivedBytes / totalBytes) * 100)), receivedBytes, totalBytes);
      }
    }
    fileStream.end();
    await finished;
  } catch (err) {
    fileStream.destroy();
    cleanup();
    throw err;
  }

  const actual = hash.digest('hex');
  if (actual !== sha256) {
    cleanup();
    throw new Error('Installer checksum mismatch');
  }
  return destPath;
}

/**
 * Launch installer and quit current app
 */
function runInstallerAndQuit(installerPath) {
  if (!fs.existsSync(installerPath)) {
    throw new Error('Installer file not found: ' + installerPath);
  }

  // Run the NSIS installer silently (/S). --force-run makes the electron-builder
  // installer start the app again when it finishes. No shell (cmd.exe) involved.
  const child = spawn(installerPath, ['/S', '--force-run'], {
    detached: true,
    stdio: 'ignore',
    shell: false
  });
  child.unref();

  // 現在のアプリを終了
  app.quit();
}

module.exports = {
  checkForUpdates,
  downloadInstaller,
  runInstallerAndQuit
};
