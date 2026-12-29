const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('KazeDesktop', {
  isElectron: true,
  selectDownloadDirectory: (defaultPath) =>
    ipcRenderer.invoke('kazetv:select-download-dir', defaultPath),
});
