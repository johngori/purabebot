const btnLoginTwitch = document.getElementById("btn-login-twitch");

const form = document.getElementById('connect-form');
const splashScreen = document.getElementById('splash-screen');
const logPanel = document.getElementById("log-panel");
const logHeader = document.getElementById("log-header");
const btnToggleLog = document.getElementById("btn-toggle-log");
const connectLog = document.getElementById("connect-log");
const btnShare = document.getElementById("btn-share");
const btnHideRoom = document.getElementById("btn-hide-room");
const btnEyeRoom = document.getElementById("btn-eye-room");
const btnEyePass = document.getElementById("btn-eye-pass");
const connectContents = document.getElementById("connect-contents");
const btnRoom = document.getElementById("btn-room");
const btnRefresh = document.getElementById("btn-refresh");
const btnClose = document.getElementById("btn-close");
const fmRoom = document.getElementById("fm-room-name");
const fmPass = document.getElementById("fm-room-pass");
const cntPlayer = document.getElementById("fm-play-count");
const cntRest = document.getElementById("fm-rest-count");
const memberList = document.getElementById("member-list");
const fmAddMember = document.getElementById("fm-add-member");
const btnAddMember = document.getElementById("btn-add");
const btnNext = document.getElementById("btn-next");
const btnReset = document.getElementById("btn-init");
const restMemberList = document.getElementById("rest-id");
var restList = document.getElementById("rest-id").children;
var liMenberList = document.getElementById("member-list").children;

// i18n setup
const Store = require('electron-store');
const _lang = new Store().get('language', 'ja');
const _locales = require('./locales');
const locale = _locales[_lang] || _locales['ja'];

function t(key, ...args) {
    const customLocales = new Store().get('customLocales', {})[_lang] || {};
    let val = customLocales[key];
    
    if (typeof val === 'string') {
        let res = val;
        for (let i = 0; i < args.length; i++) {
            res = res.replace(new RegExp(`\\{${i}\\}`, 'g'), () => String(args[i]));
        }
        return res;
    }

    val = locale[key];
    if (typeof val === 'function') return val(...args);
    return val !== undefined ? val : key;
}

function applyTranslations() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
        el.innerText = t(el.getAttribute('data-i18n'));
    });
}

const { ipcRenderer } = require('electron');
applyTranslations();

// Titlebar Menus (Integrated Header)
document.querySelectorAll('.titlebar-menu-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        const rect = btn.getBoundingClientRect();
        const menuName = btn.getAttribute('data-menu');
        ipcRenderer.send('show-menu', {
            name: menuName,
            x: rect.left,
            y: rect.bottom + 2
        });
    });
});

// Update Badge in Titlebar (Next to Minimize button)
const btnUpdateApp = document.getElementById('btn-update-app');
const updateBadgeText = document.getElementById('update-badge-text');
let isUpdating = false;
let availableVersion = '';

if (btnUpdateApp && updateBadgeText) {
    ipcRenderer.on('update-available', (event, info) => {
        availableVersion = info.latestVersion;
        updateBadgeText.innerText = t('update.btnUpdate', info.latestVersion);
        btnUpdateApp.style.display = 'inline-flex';
    });

    ipcRenderer.on('update-downloading', (event, percent) => {
        isUpdating = true;
        btnUpdateApp.classList.add('downloading');
        updateBadgeText.innerText = t('update.downloading', percent);
    });

    ipcRenderer.on('update-downloaded', () => {
        btnUpdateApp.classList.remove('downloading');
        updateBadgeText.innerText = t('update.install');
    });

    ipcRenderer.on('update-error', (event, errMsg) => {
        isUpdating = false;
        btnUpdateApp.classList.remove('downloading');
        updateBadgeText.innerText = t('update.btnUpdate', availableVersion);
        alert(t('update.error') + (errMsg ? `\n${errMsg}` : ''));
    });

    btnUpdateApp.addEventListener('click', () => {
        if (isUpdating) return;
        isUpdating = true;
        btnUpdateApp.classList.add('downloading');
        updateBadgeText.innerText = t('update.downloading', 0);
        ipcRenderer.send('start-update');
    });
}


const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const app = express();
const server = require('http').createServer(app);
const cron = require('node-cron');
const port = new Store().get('port', 3000);

// The browser-source server is only for this PC (OBS). Bind to loopback only.
const LISTEN_HOST = '127.0.0.1';
const ALLOWED_HOSTS = [`localhost:${port}`, `127.0.0.1:${port}`];
const ALLOWED_ORIGINS = ALLOWED_HOSTS.map(h => `http://${h}`);

function isAllowedOrigin(origin) {
    // Requests without an Origin header (OBS loading the page, same-origin GETs) are fine.
    return origin === undefined || ALLOWED_ORIGINS.includes(origin);
}

var io = require('socket.io')(server, {
    // Reject connections from other websites (e.g. a malicious page open in the
    // streamer's browser) and DNS-rebinding attempts.
    allowRequest: (req, callback) => {
        const ok = ALLOWED_HOSTS.includes(req.headers.host) && isAllowedOrigin(req.headers.origin);
        callback(null, ok);
    }
});

app.disable('x-powered-by');
// Block DNS rebinding: only accept requests addressed to localhost.
app.use((req, res, next) => {
    if (!ALLOWED_HOSTS.includes(req.headers.host)) return res.sendStatus(403);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
});
app.use(express.json({ limit: '4kb' }));
app.use(express.static(__dirname + '/view', {
    etag: false,
    maxAge: 0,
    setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
}));

app.get('/rest-icon', (req, res) => {
    const storeInst = new Store();
    const ext = storeInst.get('browserRestPrefixImageExt', 'png');
    const userDataPath = path.dirname(storeInst.path);
    const iconPath = path.join(userDataPath, `custom_rest_icon.${ext}`);
    if (fs.existsSync(iconPath)) {
        // The icon may be an SVG: never let it run scripts.
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
        res.sendFile(iconPath);
    } else {
        res.sendStatus(404);
    }
});

app.get('/auth', (req, res) => {
    res.send(`
    <html>
      <head>
        <meta charset="utf-8">
        <title>Twitch認証</title>
        <style>body{font-family:sans-serif; text-align:center; padding-top:50px;}</style>
      </head>
      <body>
        <h2 id="msg">認証処理中です...</h2>
        <p>このウィンドウは自動的に閉じます。</p>
        <script>
          const hash = window.location.hash;
          if (hash) {
            fetch('/auth-token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ hash: hash })
            }).then(() => {
              document.getElementById('msg').innerText = '認証が完了しました！アプリに戻ってください。';
              setTimeout(() => window.close(), 2000);
            });
          } else {
            document.getElementById('msg').innerText = 'エラー: 認証トークンが見つかりません。';
          }
        </script>
      </body>
    </html>
  `);
});

// One-time value tying the Twitch redirect to the login we started (CSRF protection).
var oauthState = null;

function stateMatches(received) {
    if (!oauthState || typeof received !== 'string') return false;
    const a = Buffer.from(received);
    const b = Buffer.from(oauthState);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.post('/auth-token', (req, res) => {
    if (!ALLOWED_ORIGINS.includes(req.headers.origin)) return res.sendStatus(403);
    const hash = req.body && req.body.hash;
    if (typeof hash === 'string' && hash.startsWith('#')) {
        const params = new URLSearchParams(hash.substring(1));
        const accessToken = params.get('access_token');
        if (accessToken && stateMatches(params.get('state'))) {
            oauthState = null;
            handleLoginSuccess(accessToken);
            return res.sendStatus(200);
        }
    }
    res.sendStatus(400);
});

io.on('connection', function (socket) {
    socket.emit('refresh', updateInfo());
});

server.listen(port, LISTEN_HOST, function () {
    console.log('server listening. Port:' + port);
});

var minMember;
var maxMember;
var joinable = false;
var roomName = '';
var channelName = '';
var password = '';
var members = [];
var open = false;
var currentRestCnt = 0;
var currentRestMembers = [];
var restMemberQueue = [];
var tglHelp = new Store().get('tglHelp', true);
var hideRoomInfo = new Store().get('hideRoomInfo', false);
var senderUserId = '';
var isQkCoolTime = false;
var arrConfig = { 'username': '', 'token': '' };
var arrRoom = { 'roomname': '', 'roompass': '', 'playercnt': '', 'restcnt': '' };
const tmi = require('tmi.js');
var client;
var info;

function updateInfo() {
    const storeInst = new Store();
    const restPrefixType = storeInst.get('browserRestPrefixType', 'text');
    const restPrefixTextSize = storeInst.get('browserRestPrefixTextSize', 'large');
    const restPrefixImageTime = storeInst.get('browserRestPrefixImageTime', 0);
    const restPrefixImageUrl = restPrefixType === 'image' ? `/rest-icon?t=${restPrefixImageTime}` : '';

    const browserLocales = {
        recruiting: t('browser.recruiting'),
        inGame: t('browser.inGame'),
        helpJoinLeave: t('browser.helpJoinLeave'),
        full: t('browser.full'),
        helpLeave: t('browser.helpLeave'),
        closed: t('browser.closed'),
        standbyTitle: t('browser.standbyTitle'),
        standbySub: t('browser.standbySub'),
        restPrefix: t('browser.restPrefix'),
        restPrefixType: restPrefixType,
        restPrefixTextSize: restPrefixTextSize,
        restPrefixImageUrl: restPrefixImageUrl
    };
    info = { open, joinable, roomName, password, minMember, maxMember, members, currentRestMembers, browserLocales, hideRoomInfo };
    // What is sent to the browser source. When room info is hidden, it never leaves the app.
    return Object.assign({}, info, hideRoomInfo ? { roomName: '', password: '' } : {});
}
updateInfo();

ipcRenderer.on('settings-updated', () => {
    io.emit('refresh', updateInfo());
});

function applyRoomInfoMask(masked) {
    fmRoom.type = masked ? 'password' : 'text';
    fmPass.type = masked ? 'password' : 'text';
    btnEyeRoom.style.display = masked ? 'block' : 'none';
    btnEyePass.style.display = masked ? 'block' : 'none';
}

btnEyeRoom.addEventListener('mousedown', () => { fmRoom.type = 'text'; });
btnEyeRoom.addEventListener('mouseup', () => { if (hideRoomInfo) fmRoom.type = 'password'; });
btnEyeRoom.addEventListener('mouseleave', () => { if (hideRoomInfo) fmRoom.type = 'password'; });

btnEyePass.addEventListener('mousedown', () => { fmPass.type = 'text'; });
btnEyePass.addEventListener('mouseup', () => { if (hideRoomInfo) fmPass.type = 'password'; });
btnEyePass.addEventListener('mouseleave', () => { if (hideRoomInfo) fmPass.type = 'password'; });

if (hideRoomInfo) applyRoomInfoMask(true);

logHeader.onclick = function () {
    logPanel.classList.toggle('hidden');
    btnToggleLog.innerText = logPanel.classList.contains('hidden') ? t('log.show') : t('log.hide');
};

function addLog(message) {
    if (logPanel.style.display === "none") {
        logPanel.style.display = "flex";
        logPanel.classList.remove('hidden');
        btnToggleLog.innerText = t('log.hide');
    }

    const now = new Date();
    const timeStr = now.getHours().toString().padStart(2, '0') + ':' +
        now.getMinutes().toString().padStart(2, '0') + ':' +
        now.getSeconds().toString().padStart(2, '0');

    const line = document.createElement('div');
    line.className = 'log-line';

    const timeSpan = document.createElement('span');
    timeSpan.className = 'log-time';
    timeSpan.innerText = `[${timeStr}]`;

    const msgSpan = document.createElement('span');
    msgSpan.innerText = message;

    line.appendChild(timeSpan);
    line.appendChild(msgSpan);

    connectLog.appendChild(line);
    connectLog.scrollTop = connectLog.scrollHeight;
}

ipcRenderer.on('toggle-help', (event, checked) => {
    tglHelp = checked;
});

ipcRenderer.on('show-toast', (event, message) => {
    let toastContainer = document.getElementById('toast-container');
    if (!toastContainer) {
        toastContainer = document.createElement('div');
        toastContainer.id = 'toast-container';
        toastContainer.className = 'toast-container';
        document.body.appendChild(toastContainer);
    }
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerText = message;
    toastContainer.appendChild(toast);
    
    // trigger reflow
    void toast.offsetWidth;
    toast.classList.add('show');
    
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
});

ipcRenderer.send('asynchronous-message', 'getData');
ipcRenderer.on('asynchronous-reply', (event, arg) => {
    if (arg['username'] && arg['token']) {
        arrConfig.username = arg['username'];
        arrConfig.token = arg['token'];
        btnLoginTwitch.disabled = true;
        addLog(t('log.autoConnecting'));
        fetch('https://id.twitch.tv/oauth2/validate', {
            headers: { 'Authorization': 'OAuth ' + arg['token'] }
        }).then(r => r.json()).then(data => {
            if (!data.scopes || !data.scopes.includes('user:manage:whispers')) {
                arrConfig = { username: '', token: '' };
                ipcRenderer.send('sendData', arrConfig);
                splashScreen.style.display = "none";
                form.style.display = "block";
                btnLoginTwitch.disabled = false;
                addLog(t('log.reAuthRequired'));
            } else {
                senderUserId = data.user_id;
                connectTwitch(arrConfig.username, arrConfig.username, `oauth:${arg['token']}`);
            }
        }).catch(() => {
            splashScreen.style.display = "none";
            form.style.display = "block";
            btnLoginTwitch.disabled = false;
            addLog(t('log.validateFailed'));
        });
    } else {
        splashScreen.style.display = "none";
        form.style.display = "block";
    }
});

ipcRenderer.send('asynchronous-message2', 'getRoomInfo');
ipcRenderer.on('asynchronous-reply2', (event, arg) => {
    if (arg['roomname'] !== undefined) {
        fmRoom.value = arg['roomname'];
    }
    if (arg['roompass'] !== undefined) {
        fmPass.value = arg['roompass'];
    }
    cntPlayer.value = Number.isInteger(parseInt(arg['playercnt'])) ? parseInt(arg['playercnt']) : 6;
    cntRest.value = Number.isInteger(parseInt(arg['restcnt'])) ? parseInt(arg['restcnt']) : 3;
});

require('dotenv').config({ path: path.join(__dirname, '../.env') });
const CLIENT_ID = process.env.TWITCH_CLIENT_ID;

ipcRenderer.on('sign-out', () => {
    if (client) {
        client.disconnect().catch(() => {});
        client = undefined;
    }
    arrConfig = { username: '', token: '' };
    channelName = '';
    members = [];
    open = false;
    joinable = false;
    password = '';
    roomName = '';
    restMemberQueue = [];
    currentRestCnt = 0;
    currentRestMembers = [];
    isQkCoolTime = false;
    senderUserId = '';
    io.emit('refresh', updateInfo());
    connectContents.classList.remove("on");
    form.style.display = "block";
    form.style.height = "";
    btnLoginTwitch.disabled = false;
    btnRoom.disabled = false;
    btnRoom.innerText = t('btn.createRoom');
    btnRefresh.disabled = true;
    btnClose.disabled = true;
    btnClose.innerText = t('btn.closeAcceptance');
    btnShare.disabled = true;
    memberList.innerHTML = '';
    restMemberList.innerHTML = '';
    addLog(t('log.signedOut'));
});

btnLoginTwitch.onclick = function () {
    this.disabled = true;
    addLog(t('log.openingBrowser'));
    oauthState = crypto.randomBytes(32).toString('hex');
    const authUrl = 'https://id.twitch.tv/oauth2/authorize'
        + `?client_id=${encodeURIComponent(CLIENT_ID)}`
        + `&redirect_uri=${encodeURIComponent(`http://localhost:${port}/auth`)}`
        + '&response_type=token'
        + '&scope=chat:read+chat:edit+user:manage:whispers'
        + `&state=${oauthState}`;
    ipcRenderer.send('open-external', authUrl);
};

function handleLoginSuccess(accessToken) {
    addLog(t('log.fetchingUser'));
    fetch('https://api.twitch.tv/helix/users', {
        headers: {
            'Authorization': 'Bearer ' + accessToken,
            'Client-Id': CLIENT_ID
        }
    })
        .then(res => res.json())
        .then(data => {
            if (data && data.data && data.data.length > 0) {
                const userLogin = data.data[0].login.toLowerCase();
                senderUserId = data.data[0].id;
                arrConfig = { 'username': userLogin, 'token': accessToken };
                connectTwitch(userLogin, userLogin, `oauth:${accessToken}`);
            } else {
                throw new Error();
            }
        })
        .catch(() => {
            addLog(t('log.fetchUserError'));
            btnLoginTwitch.disabled = false;
            addLog(t('log.authFailed'));
        });
}

btnRoom.onclick = function () {
    var msg = "";
    this.disabled = true;

    if (info["open"]) {
        addLog(initData());
    } else {
        msg = roomCheck();
        if (msg == "") {
            roomName = fmRoom.value;
            password = fmPass.value;
            client.say(channelName, openMatch(roomName, password, cntPlayer.value, cntRest.value));
            addMember(channelName);
            addLog(t('log.roomOpened'));
            this.disabled = false;
            this.innerText = t('btn.deleteRoom');
            btnRefresh.disabled = false;
            btnClose.disabled = false;
            btnShare.disabled = false;
            btnClose.innerText = t('btn.closeAcceptance');
        } else {
            this.disabled = false;
            addLog(msg);
        }
    }
};

btnRefresh.onclick = function () {
    this.disabled = true;
    var msg = roomCheck();
    if (msg == "") {
        roomName = fmRoom.value;
        password = fmPass.value;
        minMember = parseInt(cntPlayer.value);
        maxMember = minMember + parseInt(cntRest.value);
        io.emit('refresh', updateInfo());
        addLog(t('log.updated'));
        this.disabled = false;
    } else {
        addLog(msg);
        this.disabled = false;
    }
};

btnClose.onclick = function () {
    this.disabled = true;
    if (info["joinable"]) {
        client.say(channelName, closeMatch());
        this.innerText = t('btn.reopenAcceptance');
    } else {
        client.say(channelName, restartMatch());
        this.innerText = t('btn.closeAcceptance');
    }
    this.disabled = false;
};


btnReset.onclick = function () {
    initRestMember();
    io.emit('refresh', updateInfo());
};

btnNext.onclick = function () {
    nextRestMember();
};

btnShare.onclick = function () {
    var tweetText = t('tweet.body', info.members.length, info.minMember, info.maxMember)
        + '\n\nhttps://www.twitch.tv/' + channelName;
    ipcRenderer.send('open-external', 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(tweetText)
        + '&hashtags=' + encodeURIComponent('ぷらべぼっと'));
};

btnHideRoom.onclick = function () {
    hideRoomInfo = !hideRoomInfo;
    new Store().set('hideRoomInfo', hideRoomInfo);
    this.classList.toggle('active', hideRoomInfo);
    this.innerText = t(hideRoomInfo ? 'btn.showRoomInfo' : 'btn.hideRoomInfo');
    applyRoomInfoMask(hideRoomInfo);
    io.emit('refresh', updateInfo());
};

fmAddMember.onkeypress = (e) => {
    const key = e.keyCode || e.charCode || 0;
    if (key == 13) {
        fncAddMember();
    }
};

btnAddMember.onclick = function () {
    fncAddMember();
};

function connectTwitch(botUserName, connectChannel, botOAuth) {
    channelName = connectChannel;

    client = new tmi.Client({
        options: { debug: true, messagesLogLevel: "info" },
        connection: {
            reconnect: true,
            secure: true
        },
        identity: {
            username: botUserName,
            password: botOAuth
        },
        channels: [channelName]
    });
    client.connect().catch(function (err) {
        splashScreen.style.display = "none";
        form.style.display = "block";
        console.error(err);
        if (err == 'Invalid NICK.') {
            addLog(t('log.invalidNick'));
        } else if (err == 'Improperly formatted auth') {
            addLog(t('log.badAuth'));
        } else if (err == 'Login authentication failed') {
            addLog(t('log.authFailed'));
        }
        btnLoginTwitch.disabled = false;
    }).then(function (token) {
        if (token !== undefined) {
            splashScreen.style.display = "none";
            form.style.display = "none";
            form.style.height = "0";
            addLog(t('log.connected', channelName));
            btnHideRoom.style.display = "block";
            btnHideRoom.classList.toggle('active', hideRoomInfo);
            btnHideRoom.innerText = t(hideRoomInfo ? 'btn.showRoomInfo' : 'btn.hideRoomInfo');
            btnShare.style.display = "block";
            connectContents.classList.add("on");
            ipcRenderer.send('sendData', arrConfig);
            ipcRenderer.send('logged-in');
        }
    });
    client.on('message', (channel, tags, message, self) => {
        const msg = message.toLowerCase();
        if (self) return;
        switch (msg) {
            case '!j':
            case '!join': {
                const wasAlreadyMember = members.includes(tags.username);
                if (members.length === minMember - 1) {
                    client.say(channel, addMember(tags.username));
                    checkStart();
                } else {
                    client.say(channel, addMember(tags.username));
                }
                if (hideRoomInfo && !wasAlreadyMember && members.includes(tags.username)) {
                    sendWhisper(tags.username, displayRoomWhisper());
                }
                break;
            }
            case '!l':
            case '!leave':
                client.say(channel, removeMember(tags.username));
                break;
            case '!h':
            case '!help':
                client.say(channel, responseHelp());
                break;
            case '!r':
            case '!room':
                if (hideRoomInfo && members.includes(tags.username)) {
                    sendWhisper(tags.username, displayRoomWhisper());
                    client.say(channel, t('chat.roomWhispered', tags.username));
                } else {
                    client.say(channel, hideRoomInfo ? t('chat.roomHiddenInfo') : displayRoom());
                }
                break;
            case '!close':
                if (tags.username === channelName || tags.mod) {
                    client.say(channel, closeMatch());
                    btnClose.innerText = t('btn.reopenAcceptance');
                }
                break;
            case '!restart':
                if (tags.username === channelName || tags.mod) {
                    client.say(channel, restartMatch());
                    btnClose.innerText = t('btn.closeAcceptance');
                }
                break;
            case '!clear':
                if (tags.username === channelName || tags.mod) {
                    client.say(channel, initData());
                }
                break;
            case '!qk':
                if (tags.username === channelName || tags.mod) {
                    if (members.length <= minMember) return;
                    if (!isQkCoolTime) {
                        isQkCoolTime = true;
                        nextRestMember();
                        client.say(channel, t('chat.rotated', tags.username));
                        setTimeout(() => {
                            isQkCoolTime = false;
                        }, 10000);
                    }
                }
                break;
        }
        if (tags.username === channelName || tags.mod) {
            if (!msg.indexOf('!add ')) {
                const target = normalizeUsername(message.split(' ')[1]);
                if (target) {
                    if (members.length === minMember - 1) {
                        client.say(channel, addMember(target));
                        checkStart();
                    } else {
                        client.say(channel, addMember(target));
                    }
                }
            }
            if (!msg.indexOf('!remove ')) {
                const target = normalizeUsername(message.split(' ')[1]);
                if (target) client.say(channel, removeMember(target));
            }
            if (!msg.indexOf('!open ')) {
                client.say(channel, openMatch(message.split(' ')[1], message.split(' ')[2], cntPlayer.value, cntRest.value));
            }
            if (!msg.indexOf('!room ')) {
                client.say(channel, setRoomName(message.split(' ')[1]));
            }
            if (!msg.indexOf('!pass ')) {
                client.say(channel, setPassword(message.split(' ')[1]));
            }
        }
    });
}

// Twitch login names: 1-25 chars of letters, digits and underscores. Accepts a leading @.
function normalizeUsername(name) {
    if (typeof name !== 'string') return null;
    const n = name.replace(/^@/, '').toLowerCase();
    return /^[a-z0-9_]{1,25}$/.test(n) ? n : null;
}

function addMember(user) {
    var message = '';
    if (members.find(element => element == user) === undefined && members.length < maxMember && joinable) {
        members.push(user);
        message = t('chat.joinAccepted', user);
        if (members.length < minMember) {
            message += t('chat.joinNeedMore', minMember - members.length);
        } else if (members.length >= minMember && members.length != maxMember) {
            message += t('chat.joinCanJoinMore', maxMember - members.length);
        }
        updateInfo();
        io.emit('add', user);
        setMemberList();
        connectLog.classList.remove("err");
    } else if (joinable === false) {
        connectLog.classList.add("err");
        message = t('chat.joinClosed');
    } else if (members.find(element => element == user) !== undefined) {
        connectLog.classList.add("err");
        message = t('chat.joinAlready', user);
    } else {
        connectLog.classList.add("err");
        message = t('chat.joinFull');
    }
    return message;
}

function removeMember(user) {
    var message = '';
    if (members.find(element => element == user) !== undefined) {
        members = members.filter(n => n != user);
        message = t('chat.leaveSuccess', user);
        setMemberList();
        removeUserRestQueue(user);
        io.emit('refresh', updateInfo());
    } else {
        message = t('chat.leaveNotFound', user);
    }
    return message;
}

function responseHelp() {
    if (joinable) {
        if (members.length === maxMember) {
            return t('chat.helpFull');
        }
        return t('chat.helpOpen');
    } else {
        return t('chat.helpClosed');
    }
}

function openMatch(rn, pa, min, rest) {
    var message = '';
    if (rn === undefined) return t('chat.openNoRoom');
    if (joinable) {
        message = t('chat.openAlready');
    } else {
        open = true;
        joinable = true;
        roomName = rn;
        members = [];
        minMember = parseInt(min);
        maxMember = minMember + parseInt(rest);
        if (pa === undefined || pa === "") {
            password = '';
            message = hideRoomInfo ? t('chat.openSuccessHidden') : t('chat.openSuccessNoPass', roomName);
        } else {
            password = pa;
            message = hideRoomInfo ? t('chat.openSuccessHidden') : t('chat.openSuccessWithPass', roomName, password);
        }
        setMemberList();
        io.emit('refresh', updateInfo());
        arrRoom = { 'roomname': roomName, 'roompass': password, 'playercnt': minMember, 'restcnt': parseInt(rest) };
        ipcRenderer.send('sendRoomInfo', arrRoom);
    }
    return message;
}

function closeMatch() {
    var message = '';
    if (!joinable) {
        message = t('chat.closeNotOpen');
    } else {
        joinable = false;
        message = t('chat.closeSuccess');
        io.emit('refresh', updateInfo());
    }
    return message;
}

function restartMatch() {
    var message = '';
    if (joinable) {
        message = t('chat.restartAlready');
    } else {
        joinable = true;
        message = hideRoomInfo ? t('chat.restartSuccessHidden') : t('chat.restartSuccess', roomName, password);
        io.emit('refresh', updateInfo());
    }
    return message;
}

function initData() {
    open = false;
    joinable = false;
    roomName = '';
    password = '';
    members.length = 0;
    io.emit('refresh', updateInfo());
    setMemberList();
    connectLog.classList.remove("err");
    btnRoom.disabled = false;
    btnRoom.innerText = t('btn.createRoom');
    btnRefresh.disabled = true;
    btnClose.disabled = true;
    btnShare.disabled = true;
    btnClose.innerText = t('btn.closeAcceptance');
    return t('chat.initSuccess');
}

function displayRoom() {
    var message = '';
    if (!open) {
        message = t('chat.roomNotOpen');
    } else {
        if (password == '') {
            message = t('chat.roomInfoNoPass', roomName);
        } else {
            message = t('chat.roomInfoWithPass', roomName, password);
        }
    }
    return message;
}

async function sendWhisper(toUsername, message) {
    if (!senderUserId || !arrConfig.token) {
        console.error('sendWhisper skipped: senderUserId=' + senderUserId + ' token=' + (arrConfig.token ? 'OK' : 'none'));
        return;
    }
    try {
        const userRes = await fetch(`https://api.twitch.tv/helix/users?login=${encodeURIComponent(toUsername)}`, {
            headers: {
                'Authorization': 'Bearer ' + arrConfig.token,
                'Client-Id': CLIENT_ID
            }
        });
        const userData = await userRes.json();
        if (!userData.data || userData.data.length === 0) return;
        const toUserId = userData.data[0].id;
        const whisperRes = await fetch(`https://api.twitch.tv/helix/whispers?from_user_id=${senderUserId}&to_user_id=${toUserId}`, {
            method: 'POST',
            headers: {
                'Authorization': 'Bearer ' + arrConfig.token,
                'Client-Id': CLIENT_ID,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ message })
        });
        if (!whisperRes.ok) {
            const err = await whisperRes.text();
            console.error('Whisper API error:', whisperRes.status, err);
        }
    } catch (err) {
        console.error('sendWhisper failed:', err);
    }
}

function displayRoomWhisper() {
    if (!open) return null;
    if (password == '') {
        return t('chat.whisperRoomInfoNoPass', roomName);
    } else {
        return t('chat.whisperRoomInfoWithPass', roomName, password);
    }
}

function setRoomName(rn) {
    var message = '';
    if (!open) {
        message = t('chat.renameNotOpen');
    } else {
        roomName = rn;
        message = hideRoomInfo ? t('chat.renameSuccessHidden') : t('chat.renameSuccess', roomName);
        io.emit('refresh', updateInfo());
    }
    return message;
}

function setPassword(pa) {
    var message = '';
    if (!open) {
        message = t('chat.passwordNotOpen');
    } else {
        password = pa === undefined ? 'なし' : pa;
        message = hideRoomInfo ? t('chat.passwordSuccessHidden') : t('chat.passwordSuccess', password);
        io.emit('refresh', updateInfo());
    }
    return message;
}

function nextRestMember() {
    setCurrentRestMemberCnt();
    restMemberList.innerText = "";
    currentRestMembers.length = 0;
    for (var i = 0; i < currentRestCnt; i++) {
        addRest();
    }
    io.emit('refresh', updateInfo());
}

function roomCheck() {
    if (fmRoom.value == "") {
        return t('validate.noRoomName');
    }
    if (cntPlayer.value == "") {
        return t('validate.noPlayerCount');
    }
    if (!Number.isInteger(parseFloat(cntPlayer.value)) || parseFloat(cntPlayer.value) <= 0) {
        return t('validate.invalidPlayerCount');
    }
    if (!Number.isInteger(parseFloat(cntRest.value)) || parseFloat(cntRest.value) < 0) {
        return t('validate.invalidRestSlots');
    }
    return "";
}

function setMemberList() {
    memberList.innerHTML = "";
    members.forEach((elem) => {
        var li = document.createElement('li');
        li.appendChild(document.createTextNode(elem));
        memberList.appendChild(li);
    });
    for (var i = 0; i < liMenberList.length; i++) {
        liMenberList[i].addEventListener('click', function () {
            client.say(channelName, removeMember(this.innerText));
        });
    }
}

function fncAddMember() {
    var addUserName = fmAddMember.value.trim();
    if (addUserName == "") {
        connectLog.classList.add("err");
        addLog(t('validate.noAddName'));
        return false;
    }
    var text = addMember(addUserName);
    if (members.includes(addUserName)) {
        client.say(channelName, text);
        checkStart();
    } else {
        addLog(text);
    }
    fmAddMember.value = "";
}

function setCurrentRestMemberCnt() {
    currentRestCnt = info["members"].length - parseInt(info["minMember"]);
    if (currentRestCnt < 0 || !Number.isInteger(currentRestCnt)) { currentRestCnt = 0; }
}

function initRestMember() {
    restMemberQueue.length = 0;
    currentRestMembers.length = 0;
    currentRestCnt = 0;
    restMemberList.innerText = "";
    setCurrentRestMemberCnt();
    if (currentRestCnt > 0) {
        for (var i = 0; i < currentRestCnt; i++) {
            addRest();
        }
    }
}

function addRest() {
    if (restMemberQueue.length == 0) { restMemberQueue = info["members"].slice(); }
    var restUser = restMemberQueue.shift();
    var li = document.createElement('li');
    li.appendChild(document.createTextNode(restUser));
    currentRestMembers.push(restUser);
    restMemberList.appendChild(li);
    restList[restList.length - 1].addEventListener('click', function () {
        removeRestMember(this.innerText);
        this.remove();
        addRest();
        io.emit('refresh', updateInfo());
    });
}

function removeUserRestQueue(user) {
    restMemberQueue.forEach((restUser, index) => {
        if (restUser == user) {
            restMemberQueue.splice(index, 1);
            return false;
        }
    });
}

function removeRestMember(user) {
    currentRestMembers.forEach((restUser, index) => {
        if (restUser == user) {
            currentRestMembers.splice(index, 1);
            return false;
        }
    });
}

function checkStart() {
    if (members.length == minMember) {
        var mentions = members.map(m => "@" + m).join(" ");
        client.say(channelName, t('chat.startReady', mentions));
    }
}

cron.schedule('*/15 * * * *', () => {
    if (tglHelp && info.joinable && client) {
        client.say(channelName, responseHelp());
    }
});
