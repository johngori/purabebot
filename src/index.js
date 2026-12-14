const { app, BrowserWindow, ipcMain, Menu, MenuItem, shell, clipboard, safeStorage } = require("electron");
const path = require("path");
const Store = require("electron-store");
const locales = require("./locales");

// Allow electron-store to be used from the preload scripts (renderer side).
Store.initRenderer();
const store = new Store();

let mainWindow = null;
let advancedSettingsWindow = null;
let signOutItem = null;
let myTwitchPageItem = null;

// ---------------------------------------------------------------------------
// OAuth token storage (encrypted with the OS keychain via safeStorage)
// ---------------------------------------------------------------------------
function saveToken(token) {
  store.delete("token");
  store.delete("tokenEnc");
  if (!token) return;
  if (safeStorage.isEncryptionAvailable()) {
    store.set("tokenEnc", safeStorage.encryptString(token).toString("base64"));
  } else {
    // Fallback for environments without an OS keychain (e.g. some Linux setups).
    store.set("token", token);
  }
}

function loadToken() {
  const enc = store.get("tokenEnc");
  if (enc) {
    try {
      return safeStorage.decryptString(Buffer.from(enc, "base64"));
    } catch (e) {
      store.delete("tokenEnc");
      return undefined;
    }
  }
  const plain = store.get("token");
  // Migrate tokens saved in plain text by older versions.
  if (plain && safeStorage.isEncryptionAvailable()) saveToken(plain);
  return plain;
}

function getConfig() {
  return { username: store.get("username"), token: loadToken() };
}

function getRoom() {
  return {
    roomname: store.get("roomname"),
    roompass: store.get("roompass"),
    playercnt: store.get("playercnt"),
    restcnt: store.get("restcnt"),
  };
}

// Only accept IPC from our own windows (pages loaded from the app's files).
function isTrustedSender(event) {
  const frame = event.senderFrame;
  return !!frame && typeof frame.url === "string" && frame.url.startsWith("file://");
}

ipcMain.on("asynchronous-message", (event) => {
  if (!isTrustedSender(event)) return;
  app.whenReady().then(() => event.reply("asynchronous-reply", getConfig()));
});

ipcMain.on("sendData", (event, arg) => {
  if (!isTrustedSender(event) || !arg) return;
  if (arg["username"]) {
    store.set("username", String(arg["username"]));
  } else {
    store.delete("username");
  }
  saveToken(arg["token"] ? String(arg["token"]) : "");
});

ipcMain.on("asynchronous-message2", (event) => {
  if (!isTrustedSender(event)) return;
  event.reply("asynchronous-reply2", getRoom());
});

ipcMain.on("logged-in", (event) => {
  if (!isTrustedSender(event)) return;
  if (signOutItem) signOutItem.enabled = true;
  if (myTwitchPageItem) myTwitchPageItem.enabled = true;
});

ipcMain.on("sendRoomInfo", (event, arg) => {
  if (!isTrustedSender(event) || !arg) return;
  store.set("roomname", arg["roomname"]);
  store.set("roompass", arg["roompass"]);
  store.set("playercnt", arg["playercnt"]);
  store.set("restcnt", arg["restcnt"]);
});

ipcMain.on("settings-updated", (event) => {
  if (!isTrustedSender(event)) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("settings-updated");
  }
});

// Only https links to known sites may be opened in the user's browser.
const ALLOWED_EXTERNAL_HOSTS = ["id.twitch.tv", "www.twitch.tv", "twitch.tv", "twitter.com", "x.com"];
function openExternalSafe(url) {
  try {
    const u = new URL(url);
    if (u.protocol === "https:" && ALLOWED_EXTERNAL_HOSTS.includes(u.hostname)) {
      shell.openExternal(u.toString());
    }
  } catch (e) {
    // ignore malformed URLs
  }
}

ipcMain.on("open-external", (event, url) => {
  if (!isTrustedSender(event)) return;
  openExternalSafe(String(url));
});

if (require("electron-squirrel-startup")) {
  app.quit();
}

// ---------------------------------------------------------------------------
// Auto update (GitHub Releases)
// ---------------------------------------------------------------------------
const updater = require("./updater");
let fileMenu = null;
let profileMenu = null;
let settingsMenu = null;
let currentUpdateInfo = null;

function sendToMain(channel, ...args) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, ...args);
  }
}

async function checkUpdates() {
  try {
    const result = await updater.checkForUpdates();
    if (result.hasUpdate && result.hasInstaller) {
      currentUpdateInfo = result;
      sendToMain("update-available", { latestVersion: result.latestVersion });
    }
  } catch (err) {
    console.error("Update check error:", err);
  }
}

ipcMain.on("check-for-updates", (event) => {
  if (!isTrustedSender(event)) return;
  checkUpdates();
});

let updateInProgress = false;
ipcMain.on("start-update", async (event) => {
  if (!isTrustedSender(event)) return;
  if (updateInProgress || !currentUpdateInfo || !currentUpdateInfo.downloadUrl) return;
  updateInProgress = true;
  try {
    sendToMain("update-downloading", 0);
    const installerPath = await updater.downloadInstaller(
      currentUpdateInfo,
      (percent) => sendToMain("update-downloading", percent)
    );
    sendToMain("update-downloaded");
    updater.runInstallerAndQuit(installerPath);
  } catch (err) {
    console.error("Update download error:", err);
    updateInProgress = false;
    sendToMain("update-error", err.message);
  }
});

ipcMain.on("show-menu", (event, arg) => {
  if (!isTrustedSender(event) || !mainWindow || !arg) return;
  const { name, x, y } = arg;
  const targetMenu = name === "file" ? fileMenu : name === "profile" ? profileMenu : name === "settings" ? settingsMenu : null;
  if (targetMenu) {
    targetMenu.popup({ window: mainWindow, x: Math.round(Number(x) || 0), y: Math.round(Number(y) || 0) });
  }
});

const secureWebPreferences = (preloadFile) => ({
  preload: path.join(__dirname, "preload", preloadFile),
  nodeIntegration: false,
  contextIsolation: true,
  // The preload script needs Node.js (express, tmi.js, fs), so the renderer
  // sandbox is off; page scripts still have no Node.js access thanks to
  // contextIsolation, and the pages run no scripts of their own (see CSP).
  sandbox: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
});

// Never let our windows navigate away or open new windows.
app.on("web-contents-created", (event, contents) => {
  contents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file://")) e.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: "deny" };
  });
});

function buildMenu(lang) {
  const locale = locales[lang] || locales['ja'];
  const wasEnabled = signOutItem ? signOutItem.enabled : false;

  signOutItem = new MenuItem({
    label: locale['menu.signOut'],
    enabled: wasEnabled,
    click: () => {
      store.delete("username");
      saveToken("");
      signOutItem.enabled = false;
      if (myTwitchPageItem) myTwitchPageItem.enabled = false;
      mainWindow.webContents.send('sign-out');
    }
  });

  myTwitchPageItem = new MenuItem({
    label: locale['menu.myTwitchPage'],
    enabled: wasEnabled,
    click: () => {
      const currentUsername = store.get("username");
      if (currentUsername) {
        openExternalSafe(`https://www.twitch.tv/${encodeURIComponent(currentUsername)}`);
      }
    }
  });

  const fileTemplate = [
    {
      label: locale['menu.copyBrowserSourceUrl'],
      click: () => {
        const currentPort = store.get('port', 3000);
        clipboard.writeText(`http://localhost:${currentPort}/`);
        if (mainWindow) {
          mainWindow.webContents.send('show-toast', locale['msg.copied']);
        }
      }
    },
    { role: 'quit', label: locale['menu.quit'] }
  ];

  const profileTemplate = [
    myTwitchPageItem,
    signOutItem
  ];

  const settingsTemplate = [
    {
      label: locale['menu.language'],
      submenu: [
        {
          label: '日本語',
          type: 'radio',
          checked: lang === 'ja',
          click: () => {
            store.set('language', 'ja');
            buildMenu('ja');
            mainWindow.reload();
          }
        },
        {
          label: 'English',
          type: 'radio',
          checked: lang === 'en',
          click: () => {
            store.set('language', 'en');
            buildMenu('en');
            mainWindow.reload();
          }
        }
      ]
    },
    { type: 'separator' },
    {
      label: locale['label.helpToggle'],
      type: 'checkbox',
      checked: store.get('tglHelp', true),
      click: (menuItem) => {
        store.set('tglHelp', menuItem.checked);
        mainWindow.webContents.send('toggle-help', menuItem.checked);
      }
    },
    {
      label: locale['menu.advancedSettings'],
      click: () => {
        if (advancedSettingsWindow) {
          advancedSettingsWindow.focus();
          return;
        }
        advancedSettingsWindow = new BrowserWindow({
          width: 750,
          height: 600,
          parent: mainWindow,
          modal: true,
          autoHideMenuBar: true,
          icon: __dirname + "/icon.ico",
          webPreferences: secureWebPreferences("advancedSettings.js"),
        });
        advancedSettingsWindow.loadFile(path.join(__dirname, 'advancedSettings.html'));
        advancedSettingsWindow.on('closed', () => {
          advancedSettingsWindow = null;
        });
      }
    }
  ];

  fileMenu = Menu.buildFromTemplate(fileTemplate);
  profileMenu = Menu.buildFromTemplate(profileTemplate);
  settingsMenu = Menu.buildFromTemplate(settingsTemplate);

  const menu = Menu.buildFromTemplate([
    {
      label: locale['menu.file'],
      submenu: fileTemplate
    },
    {
      label: locale['menu.profile'],
      submenu: profileTemplate
    },
    {
      label: locale['menu.settings'],
      submenu: settingsTemplate
    }
  ]);
  mainWindow.setMenu(menu);
}

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 750,
    minWidth: 750,
    maxWidth: 750,
    height: 650,
    minHeight: 650,
    maxHeight: 650,
    icon: __dirname + "/icon.ico",
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0f0f13',
      symbolColor: '#efefef',
      height: 34
    },
    webPreferences: secureWebPreferences("main.js"),
  });

  buildMenu(store.get('language', 'ja'));
  mainWindow.loadFile(path.join(__dirname, "index.html"));

  mainWindow.webContents.on("did-finish-load", () => {
    checkUpdates();
  });

  if (!app.isPackaged && process.env.PURABEBOT_DEVTOOLS === "1") {
    mainWindow.webContents.openDevTools();
  }
};

app.on("ready", () => {
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
