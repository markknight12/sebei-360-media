'use strict';

const { app, BrowserWindow, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const desktopPort = Number(process.env.SEBEI360_DESKTOP_PORT || 4310);
const appDirectory = app.isPackaged ? path.join(process.resourcesPath, 'app.asar') : __dirname;
const userDataDirectory = app.getPath('userData');
const serverPath = path.join(appDirectory, 'server.js');
let mainWindow;
let splashWindow;

const hasSingleInstance = app.requestSingleInstanceLock();
if (!hasSingleInstance) {
  app.quit();
}

function logDesktopError(message, error) {
  const details = `${new Date().toISOString()} ${message}: ${error?.stack || error}\n`;
  fs.appendFileSync(path.join(userDataDirectory, 'desktop.log'), details);
  console.error(details.trim());
}

function waitForServer(attempt = 0) {
  if (attempt >= 40) throw new Error('SEBEI 360 MEDIA server did not start in time.');
  return fetch(`http://127.0.0.1:${desktopPort}/api/health`)
    .then(response => {
      if (!response.ok) throw new Error(`Server returned HTTP ${response.status}.`);
      return response;
    })
    .catch(() => new Promise(resolve => setTimeout(resolve, 250)).then(() => waitForServer(attempt + 1)));
}

function startServer() {
  fs.mkdirSync(userDataDirectory, { recursive: true });
  process.env.NODE_ENV = 'desktop';
  process.env.HOST = '127.0.0.1';
  process.env.PORT = String(desktopPort);
  process.env.CONNECT_DB_PATH = path.join(userDataDirectory, 'connect.sqlite');
  process.env.CLOUD_FILES_PATH = path.join(userDataDirectory, 'cloud-files');
  process.env.SEBEI360_ANDROID_DOWNLOAD = app.isPackaged
    ? path.join(process.resourcesPath, 'downloads', 'SEBEI-360-MEDIA.apk')
    : path.join(appDirectory, 'downloads', 'SEBEI-360-MEDIA.apk');
  process.env.SEBEI360_WINDOWS_DOWNLOAD = app.isPackaged
    ? path.join(userDataDirectory, 'downloads', 'SEBEI-360-MEDIA-Setup.exe')
    : path.join(appDirectory, 'downloads', 'SEBEI-360-MEDIA-Setup.exe');
  process.env.NEWS_REFRESH_DISABLED = process.env.NEWS_REFRESH_DISABLED || '0';
  require(serverPath);
}

async function createWindow() {
  await waitForServer();
  splashWindow = new BrowserWindow({
    width: 520,
    height: 440,
    frame: false,
    resizable: false,
    transparent: false,
    show: true,
    alwaysOnTop: true,
    backgroundColor: '#07172f',
    icon: path.join(appDirectory, 'icons', 'icon-512.png')
  });
  splashWindow.loadFile(path.join(appDirectory, 'splash.html'));
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 620,
    title: 'SEBEI 360 MEDIA',
    show: false,
    backgroundColor: '#07172f',
    autoHideMenuBar: true,
    icon: path.join(appDirectory, 'icons', 'icon-512.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.loadURL(`http://127.0.0.1:${desktopPort}/`);
  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
    mainWindow.show();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.session.on('will-download', (event, item) => {
    const downloadDirectory = app.getPath('downloads');
    fs.mkdirSync(downloadDirectory, { recursive: true });
    const originalName = path.basename(item.getFilename());
    const extension = path.extname(originalName);
    const stem = path.basename(originalName, extension);
    let destination = path.join(downloadDirectory, originalName);
    for (let suffix = 1; fs.existsSync(destination); suffix += 1) {
      destination = path.join(downloadDirectory, `${stem} (${suffix})${extension}`);
    }
    item.setSavePath(destination);
    item.once('done', (_downloadEvent, state) => {
      if (state === 'completed') shell.showItemInFolder(destination);
      else if (state === 'interrupted') logDesktopError(`Download interrupted: ${originalName}`, new Error(item.getURL()));
    });
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(() => {
  if (!hasSingleInstance) return;
  try {
    startServer();
  } catch (error) {
    logDesktopError('Desktop backend failed to start', error);
    app.quit();
    return;
  }
  createWindow().catch(error => {
    logDesktopError('SEBEI 360 MEDIA desktop window failed', error);
    app.quit();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

app.on('activate', () => {
  if (mainWindow) {
    mainWindow.show();
  } else if (app.isReady()) {
    createWindow().catch(error => logDesktopError('Desktop window could not be restored', error));
  }
});

