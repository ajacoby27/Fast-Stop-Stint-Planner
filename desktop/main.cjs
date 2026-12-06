// desktop/main.cjs — Fast Stop desktop app: one window on the Fast Stop site,
// a tray icon, and a background uploader (utilityProcess) for iRacing laps.
const { app, BrowserWindow, Tray, Menu, ipcMain, shell, dialog, utilityProcess } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const icons = require('./lib/icon.cjs');

const DEFAULT_URL = 'https://fast-stop-racing1.vercel.app';
const urlArg = process.argv.find((a) => a.startsWith('--url='));
const SITE_URL = urlArg ? urlArg.slice('--url='.length) : DEFAULT_URL;
const SITE_ORIGIN = new URL(SITE_URL).origin;
const START_HIDDEN = process.argv.includes('--hidden');
const SMOKE = process.argv.includes('--smoke');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let settingsLib = null;
let settings = null;
let win = null;
let tray = null;
let child = null;
let liveChild = null;
let liveRestarts = 0;
let quitting = false;
let lastAuth = null;
let lastStatus = { state: 'signed-out', teamName: null, lastUploadAt: null, queued: 0, message: null };

const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
const statePath = () => path.join(app.getPath('userData'), 'uploader-state.json');
const logPath = () => path.join(app.getPath('userData'), 'uploader.log');
function appendLog(message) {
  try {
    fs.appendFileSync(logPath(), new Date().toISOString() + ' ' + message + '\n');
  } catch {
    // logging must never throw
  }
}
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

function loadSettings() {
  try {
    return settingsLib.mergeSettings(settingsLib.DEFAULT_SETTINGS, JSON.parse(fs.readFileSync(settingsPath(), 'utf8')));
  } catch {
    return settingsLib.mergeSettings(settingsLib.DEFAULT_SETTINGS, null);
  }
}

function effectiveSettings() {
  return { ...settings, telemetryDir: settingsLib.resolveTelemetryDir(settings, app.getPath('home'), isDir, app.getPath('documents')) };
}

function liveSettings() {
  return { enabled: settings.enabled, teamId: settings.teamId, shareLive: settings.shareLive };
}

function sendToChild(msg) {
  if (child) child.postMessage(msg);
  if (liveChild && (msg.type === 'auth' || msg.type === 'clear-auth')) liveChild.postMessage(msg);
  if (liveChild && msg.type === 'settings') liveChild.postMessage({ type: 'settings', settings: liveSettings() });
}

let restarts = 0;
let gotStatusSinceStart = false;

function openExternalSafe(url) {
  try {
    const proto = new URL(url).protocol;
    if (proto === 'https:' || proto === 'http:' || proto === 'mailto:') shell.openExternal(url);
  } catch {
    // unparseable URL: do nothing
  }
}

function startUploader() {
  gotStatusSinceStart = false;
  child = utilityProcess.fork(path.join(__dirname, 'uploader', 'child.mjs'), [statePath()], { serviceName: 'Fast Stop uploader' });
  child.on('message', (m) => {
    if (m && m.type === 'status') {
      if (!gotStatusSinceStart) {
        gotStatusSinceStart = true;
        restarts = 0;
      }
      lastStatus = m.status;
      if (win && !win.isDestroyed()) win.webContents.send('fast-stop:status', lastStatus);
    }
  });
  child.on('exit', (code) => {
    child = null;
    if (quitting) return;
    appendLog('uploader process exited unexpectedly (code ' + code + ')');
    const delay = Math.min(5000 * 2 ** restarts, 5 * 60 * 1000);
    restarts += 1;
    lastStatus = { ...lastStatus, state: 'error', message: 'Uploader stopped — restarting' };
    if (win && !win.isDestroyed()) win.webContents.send('fast-stop:status', lastStatus);
    setTimeout(() => {
      if (quitting) return;
      startUploader();
    }, delay);
  });
  sendToChild({ type: 'settings', settings: effectiveSettings() });
  if (lastAuth) sendToChild({ type: 'auth', auth: lastAuth });
}

function startLive() {
  liveChild = utilityProcess.fork(path.join(__dirname, 'live', 'child.mjs'), [], { serviceName: 'Fast Stop live fuel' });
  const me = liveChild;
  const startedAt = Date.now();
  me.on('message', (m) => {
    if (m && m.type === 'log' && typeof m.line === 'string') {
      if (/connected to iRacing|channel joined/.test(m.line)) liveRestarts = 0;
      appendLog(m.line);
    }
  });
  me.on('exit', (code) => {
    if (liveChild === me) liveChild = null;
    if (Date.now() - startedAt > 60000) liveRestarts = 0;
    if (quitting) return;
    appendLog('[live] process exited unexpectedly (code ' + code + ')');
    const delay = Math.min(5000 * 2 ** liveRestarts, 5 * 60 * 1000);
    liveRestarts += 1;
    setTimeout(() => {
      if (!quitting && !liveChild) startLive();
    }, delay);
  });
  me.postMessage({ type: 'settings', settings: liveSettings() });
  if (lastAuth) me.postMessage({ type: 'auth', auth: lastAuth });
}

function fromSite(event) {
  try {
    return new URL(event.senderFrame.url).origin === SITE_ORIGIN;
  } catch {
    return false;
  }
}

function guarded(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromSite(event)) throw new Error('Not allowed');
    return fn(...args);
  });
}

function isAuth(a) {
  return (
    a && typeof a === 'object' &&
    typeof a.accessToken === 'string' && typeof a.userId === 'string' &&
    typeof a.supabaseUrl === 'string' && typeof a.supabaseKey === 'string' &&
    (a.driverName === null || typeof a.driverName === 'string')
  );
}

ipcMain.on('fast-stop:version', (event) => {
  event.returnValue = fromSite(event) ? app.getVersion() : null;
});
guarded('fast-stop:set-auth', (auth) => {
  if (!isAuth(auth)) throw new Error('Bad auth payload');
  lastAuth = { accessToken: auth.accessToken, userId: auth.userId, driverName: auth.driverName, supabaseUrl: auth.supabaseUrl, supabaseKey: auth.supabaseKey };
  sendToChild({ type: 'auth', auth: lastAuth });
});
guarded('fast-stop:clear-auth', () => {
  lastAuth = null;
  sendToChild({ type: 'clear-auth' });
});
guarded('fast-stop:get-settings', () => effectiveSettings());
guarded('fast-stop:set-settings', (patch) => {
  settings = settingsLib.mergeSettings(settings, patch);
  try {
    const tmp = settingsPath() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2));
    fs.renameSync(tmp, settingsPath());
  } catch (e) {
    appendLog('could not save settings: ' + ((e && e.message) || e));
  }
  sendToChild({ type: 'settings', settings: effectiveSettings() });
  return effectiveSettings();
});
guarded('fast-stop:get-status', () => lastStatus);
guarded('fast-stop:upload-past', () => sendToChild({ type: 'upload-past' }));
guarded('fast-stop:pick-folder', async () => {
  const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'], defaultPath: effectiveSettings().telemetryDir });
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 850,
    show: false,
    title: 'Fast Stop',
    icon: icons.appIcon(),
    autoHideMenuBar: true,
    backgroundColor: '#0a0a0a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });
  const guardNav = (e, url) => {
    let origin = null;
    try {
      origin = new URL(url).origin;
    } catch {
      origin = null;
    }
    if (origin !== SITE_ORIGIN) {
      e.preventDefault();
      openExternalSafe(url);
    }
  };
  win.webContents.on('will-navigate', guardNav);
  win.webContents.on('will-redirect', guardNav);
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  win.once('ready-to-show', () => {
    if (!START_HIDDEN && !SMOKE) win.show();
  });
  if (SMOKE) {
    win.webContents.once('did-finish-load', () => {
      console.log('SMOKE OK ' + win.webContents.getURL());
      quitting = true;
      app.quit();
    });
    win.webContents.once('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
      if (code === -3 || isMainFrame === false) return;
      console.error('SMOKE FAIL ' + code + ' ' + desc);
      app.exit(1);
    });
  }
  win.loadURL(SITE_URL);
}

function buildTray() {
  tray = new Tray(icons.trayIcon());
  tray.setToolTip('Fast Stop');
  const refresh = () =>
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open Fast Stop', click: showWindow },
        {
          label: 'Start with Windows',
          type: 'checkbox',
          checked: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
          click: (item) => {
            app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] });
            refresh();
          },
        },
        { label: 'Open log folder', click: () => shell.openPath(app.getPath('userData')) },
        { type: 'separator' },
        {
          label: 'Quit',
          click: () => {
            quitting = true;
            app.quit();
          },
        },
      ]),
    );
  refresh();
  tray.on('click', showWindow);
}

app.on('second-instance', showWindow);
app.on('session-end', () => {
  quitting = true;
});
app.on('before-quit', () => {
  quitting = true;
  if (child) child.kill();
  if (liveChild) liveChild.kill();
});

app.whenReady().then(async () => {
  settingsLib = await import('./lib/settings.js');
  settings = loadSettings();
  createWindow();
  if (!SMOKE) {
    buildTray();
    startUploader();
    startLive();
  }
});
