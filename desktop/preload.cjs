// desktop/preload.cjs — the only bridge between the Fast Stop site and the app.
const { contextBridge, ipcRenderer } = require('electron');

const version = ipcRenderer.sendSync('fast-stop:version');

contextBridge.exposeInMainWorld('fastStop', {
  isApp: true,
  version,
  setAuth: (auth) => ipcRenderer.invoke('fast-stop:set-auth', auth),
  clearAuth: () => ipcRenderer.invoke('fast-stop:clear-auth'),
  getSettings: () => ipcRenderer.invoke('fast-stop:get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('fast-stop:set-settings', patch),
  getStatus: () => ipcRenderer.invoke('fast-stop:get-status'),
  onStatus: (cb) => {
    const handler = (_e, status) => cb(status);
    ipcRenderer.on('fast-stop:status', handler);
    return () => ipcRenderer.removeListener('fast-stop:status', handler);
  },
  uploadPastSessions: () => ipcRenderer.invoke('fast-stop:upload-past'),
  pickFolder: () => ipcRenderer.invoke('fast-stop:pick-folder'),
});
