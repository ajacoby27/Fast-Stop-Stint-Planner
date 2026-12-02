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
let quitting = false;
let lastAuth = null;
let lastStatus = { state: 'signed-out', teamName: null, lastUploadAt: null, queued: 0, message: null };

const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
const statePath = () => path.join(app.getPath('userData'), 'uploader-state.json');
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
  return { ...settings, telemetryDir: settingsLib.resolveTelemetryDir(settings, app.getPath('home'), isDir) };
}

function sendToChild(msg) {
  if (child) child.postMessage(msg);
}

function startUploader() {
  child = utilityProcess.fork(path.join(__dirname, 'uploader', 'child.mjs'), [statePath()], { serviceName: 'Fast Stop uploader' });
  child.on('message', (m) => {
    if (m && m.type === 'status') {
      lastStatus = m.status;
      if (win && !win.isDestroyed()) win.webContents.send('fast-stop:status', lastStatus);
    }
  });
  child.on('exit', () => {
    child = null;
    if (!quitting) setTimeout(startUploader, 5000);
  });
  sendToChild({ type: 'settings', settings: effectiveSettings() });
  if (lastAuth) sendToChild({ type: 'auth', auth: lastAuth });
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
  event.returnValue = app.getVersion();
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
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2));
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
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    let origin = null;
    try {
      origin = new URL(url).origin;
    } catch {
      origin = null;
    }
    if (origin !== SITE_ORIGIN) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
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
    win.webContents.once('did-fail-load', (_e, code, desc) => {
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
          checked: app.getLoginItemSettings().openAtLogin,
          click: (item) => {
            app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] });
            refresh();
          },
        },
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
app.on('before-quit', () => {
  quitting = true;
  if (child) child.kill();
});

app.whenReady().then(async () => {
  settingsLib = await import('./lib/settings.js');
  settings = loadSettings();
  createWindow();
  if (!SMOKE) {
    buildTray();
    startUploader();
  }
});
