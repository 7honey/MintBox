const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('path');

process.env.KAZETV_EMBEDDED_IN_ELECTRON = '1';

let mainWindow = null;
let embeddedServer = null;

ipcMain.handle('kazetv:select-download-dir', async (_event, defaultPath) => {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: '选择视频离线下载保存文件夹',
    defaultPath: defaultPath || app.getPath('downloads'),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return { canceled: true, path: '' };
  }
  return { canceled: false, path: result.filePaths[0] };
});

async function createDesktopWindow() {
  const userDataDir = path.join(app.getPath('userData'), 'kazetv-data');
  const serverModulePath = path.join(__dirname, '../dist/server.cjs');
  const { startKazeServer } = require(serverModulePath);

  // Try preferred port 3090 first so LAN friends can also connect to this desktop host;
  // if 3090 is already occupied, gracefully fall back to any free port (0).
  let started;
  try {
    started = await startKazeServer({
      port: 3090,
      host: '0.0.0.0',
      dataDir: userDataDir,
    });
  } catch {
    started = await startKazeServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: userDataDir,
    });
  }
  embeddedServer = started.server;

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 920,
    minHeight: 620,
    title: 'MintBox 薄荷剧场',
    backgroundColor: '#f4fbf7',
    icon: path.join(__dirname, '../public/icons/icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false, // Allows direct cross-origin HLS stream playback seamlessly in desktop mode!
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  await mainWindow.loadURL(`http://127.0.0.1:${started.port}`);
}

app.whenReady().then(createDesktopWindow);

app.on('window-all-closed', () => {
  if (embeddedServer) {
    try {
      embeddedServer.close();
    } catch {}
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createDesktopWindow();
  }
});
