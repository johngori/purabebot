const { ipcRenderer, webUtils } = require('electron');
const { pathToFileURL } = require('url');
const fs = require('fs');
const path = require('path');
const Store = require('electron-store');
const store = new Store();
const _lang = store.get('language', 'ja');
const _locales = require('./locales');
const locale = _locales[_lang] || _locales['ja'];

function t(key) {
    return locale[key] || key;
}

document.querySelectorAll('[data-i18n]').forEach(el => {
    el.innerText = t(el.getAttribute('data-i18n'));
});

// Navigation logic
const navText = document.getElementById('nav-text');
const navRest = document.getElementById('nav-rest');
const navPort = document.getElementById('nav-port');
const secText = document.getElementById('text-settings');
const secRest = document.getElementById('rest-settings');
const secPort = document.getElementById('port-settings');

function switchTab(nav, sec) {
  [navText, navRest, navPort].forEach(n => n.classList.remove('active'));
  [secText, secRest, secPort].forEach(s => s.classList.remove('active'));
  nav.classList.add('active');
  sec.classList.add('active');
}

navText.onclick = () => switchTab(navText, secText);
navRest.onclick = () => switchTab(navRest, secRest);
navPort.onclick = () => switchTab(navPort, secPort);

function getDefaultString(key) {
    const val = locale[key];
    if (typeof val === 'function') {
        return val('{0}', '{1}', '{2}', '{3}');
    }
    return val;
}

// ==========================================
// 1. Text Settings Logic (General Messages)
// ==========================================
const settingsList = document.getElementById('settingsList');
const allCustomLocales = store.get('customLocales', {});
const customLocales = allCustomLocales[_lang] || {};
const inputs = {};

Object.keys(locale).forEach(key => {
    if ((key.startsWith('chat.') || key.startsWith('browser.')) && 
        key !== 'browser.standbyTitle' && 
        key !== 'browser.standbySub' && 
        key !== 'browser.restPrefix') {
        
        const formGroup = document.createElement('div');
        formGroup.className = 'form-group';
        
        const label = document.createElement('label');
        label.innerText = key;
        
        const input = document.createElement('input');
        input.type = 'text';
        input.value = customLocales[key] !== undefined ? customLocales[key] : getDefaultString(key);
        input.placeholder = getDefaultString(key);
        
        inputs[key] = input;
        
        formGroup.appendChild(label);
        formGroup.appendChild(input);
        settingsList.appendChild(formGroup);
    }
});

document.getElementById('btnReset').onclick = () => {
    Object.keys(inputs).forEach(key => {
        inputs[key].value = getDefaultString(key);
    });
};

document.getElementById('btnSaveText').onclick = () => {
    const newCustom = Object.assign({}, customLocales);
    Object.keys(inputs).forEach(key => {
        const val = inputs[key].value.trim();
        const def = getDefaultString(key);
        if (val && val !== def) {
            newCustom[key] = val;
        } else {
            delete newCustom[key];
        }
    });
    
    allCustomLocales[_lang] = newCustom;
    store.set('customLocales', allCustomLocales);
    ipcRenderer.send('settings-updated');
    window.close();
};

// ==========================================
// 2. Rest Settings Logic (Dedicated Section)
// ==========================================
const userDataPath = path.dirname(store.path);
let currentRestPrefixType = store.get('browserRestPrefixType', 'text');
let currentRestPrefixTextSize = store.get('browserRestPrefixTextSize', 'large');
let selectedImageFilePath = null;
const ALLOWED_IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'];
let removeExistingImage = false;

function getExistingIconPath() {
    const ext = store.get('browserRestPrefixImageExt', 'png');
    const iconPath = path.join(userDataPath, `custom_rest_icon.${ext}`);
    if (fs.existsSync(iconPath)) {
        return iconPath;
    }
    return null;
}

const btnRestTextMode = document.getElementById('btnRestTextMode');
const btnRestImageMode = document.getElementById('btnRestImageMode');
const restTextSection = document.getElementById('restTextSection');
const restImageSection = document.getElementById('restImageSection');
const restTextInput = document.getElementById('restTextInput');
const restTextPreviewPrefix = document.getElementById('restTextPreviewPrefix');
const restFileInput = document.getElementById('restFileInput');
const btnRestSelectImage = document.getElementById('btnRestSelectImage');
const btnRestRemoveImage = document.getElementById('btnRestRemoveImage');
const restImagePreviewImg = document.getElementById('restImagePreviewImg');
const sizeButtons = document.querySelectorAll('#restSizeSelector .size-btn');

// Init values
restTextInput.value = customLocales['browser.restPrefix'] !== undefined 
    ? customLocales['browser.restPrefix'] 
    : getDefaultString('browser.restPrefix');
restTextInput.placeholder = getDefaultString('browser.restPrefix');

function updateSizeButtons() {
    sizeButtons.forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-size') === currentRestPrefixTextSize);
    });
}

function updateModeDisplay() {
    if (currentRestPrefixType === 'text') {
        btnRestTextMode.classList.add('active');
        btnRestImageMode.classList.remove('active');
        restTextSection.style.display = 'flex';
        restImageSection.style.display = 'none';
        updateTextPreview();
    } else {
        btnRestImageMode.classList.add('active');
        btnRestTextMode.classList.remove('active');
        restTextSection.style.display = 'none';
        restImageSection.style.display = 'flex';
        updateImagePreview();
    }
}

function updateTextPreview() {
    const val = restTextInput.value !== '' ? restTextInput.value : getDefaultString('browser.restPrefix');
    const parts = val.split('{0}');
    const prefix = parts[0] !== undefined ? parts[0] : '';
    restTextPreviewPrefix.innerText = prefix;
    restTextPreviewPrefix.className = 'preview-text-prefix size-' + currentRestPrefixTextSize;
}

function updateImagePreview() {
    let src = null;
    if (selectedImageFilePath) {
        src = pathToFileURL(selectedImageFilePath).href;
    } else if (!removeExistingImage && getExistingIconPath()) {
        src = pathToFileURL(getExistingIconPath()).href + '?t=' + Date.now();
    }

    restImagePreviewImg.className = 'preview-icon size-' + currentRestPrefixTextSize;
    if (src) {
        restImagePreviewImg.src = src;
        restImagePreviewImg.style.display = 'inline-block';
        btnRestRemoveImage.style.display = 'inline-block';
    } else {
        restImagePreviewImg.src = '';
        restImagePreviewImg.style.display = 'none';
        btnRestRemoveImage.style.display = 'none';
    }
}

// Event listeners
btnRestTextMode.onclick = () => {
    currentRestPrefixType = 'text';
    updateModeDisplay();
};

btnRestImageMode.onclick = () => {
    currentRestPrefixType = 'image';
    updateModeDisplay();
};

sizeButtons.forEach(btn => {
    btn.onclick = () => {
        currentRestPrefixTextSize = btn.getAttribute('data-size');
        updateSizeButtons();
        updateTextPreview();
        updateImagePreview();
    };
});

restTextInput.oninput = updateTextPreview;

btnRestSelectImage.onclick = () => restFileInput.click();

restFileInput.onchange = (e) => {
    const file = e.target.files[0];
    if (file) {
        const ext = path.extname(file.name).replace('.', '').toLowerCase();
        if (!ALLOWED_IMAGE_EXTS.includes(ext)) {
            restFileInput.value = '';
            return;
        }
        selectedImageFilePath = webUtils.getPathForFile(file);
        removeExistingImage = false;
        updateImagePreview();
    }
};

btnRestRemoveImage.onclick = () => {
    selectedImageFilePath = null;
    removeExistingImage = true;
    restFileInput.value = '';
    updateImagePreview();
};

document.getElementById('btnResetRest').onclick = () => {
    currentRestPrefixType = 'text';
    currentRestPrefixTextSize = 'large';
    restTextInput.value = getDefaultString('browser.restPrefix');
    selectedImageFilePath = null;
    removeExistingImage = true;
    restFileInput.value = '';
    updateSizeButtons();
    updateModeDisplay();
};

document.getElementById('btnSaveRest').onclick = () => {
    store.set('browserRestPrefixType', currentRestPrefixType);
    store.set('browserRestPrefixTextSize', currentRestPrefixTextSize);

    if (currentRestPrefixType === 'image') {
        if (selectedImageFilePath) {
            const ext = path.extname(selectedImageFilePath).replace('.', '').toLowerCase();
            if (!ALLOWED_IMAGE_EXTS.includes(ext)) return;
            const destPath = path.join(userDataPath, `custom_rest_icon.${ext}`);
            fs.copyFileSync(selectedImageFilePath, destPath);
            store.set('browserRestPrefixImageExt', ext);
            store.set('browserRestPrefixImageTime', Date.now());
        } else if (removeExistingImage) {
            const ext = store.get('browserRestPrefixImageExt', 'png');
            const targetPath = path.join(userDataPath, `custom_rest_icon.${ext}`);
            if (fs.existsSync(targetPath)) {
                try { fs.unlinkSync(targetPath); } catch (e) {}
            }
            store.delete('browserRestPrefixImageExt');
            store.set('browserRestPrefixImageTime', Date.now());
        }
    } else {
        // Text mode
        const val = restTextInput.value.trim();
        const def = getDefaultString('browser.restPrefix');
        const newCustom = Object.assign({}, store.get('customLocales', {})[_lang] || {});
        if (val && val !== def) {
            newCustom['browser.restPrefix'] = val;
        } else {
            delete newCustom['browser.restPrefix'];
        }
        allCustomLocales[_lang] = newCustom;
        store.set('customLocales', allCustomLocales);
    }

    ipcRenderer.send('settings-updated');
    window.close();
};

// Initialize display
updateSizeButtons();
updateModeDisplay();

// ==========================================
// 3. Port Settings Logic
// ==========================================
const portInput = document.getElementById('portInput');
const btnSavePort = document.getElementById('btnSavePort');
const portMsg = document.getElementById('portMsg');

portInput.value = store.get('port', 3000);

btnSavePort.onclick = () => {
  const p = parseInt(portInput.value);
  if (p >= 1 && p <= 65535) {
    store.set('port', p);
    portMsg.innerText = t('msg.portSaved') || '保存しました。再起動後に反映されます。';
    portMsg.style.color = 'var(--success-color)';
  } else {
    portMsg.innerText = '1〜65535の数値を入力してください。';
    portMsg.style.color = 'var(--danger-color)';
  }
};
