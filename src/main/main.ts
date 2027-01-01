import { app, BrowserWindow, ipcMain, Menu, safeStorage, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { AppStore } from './store';
import { registerIpcHandlers, type IpcRuntime } from './ipc';

app.setName('Youyi');
if (process.env.YUYI_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.YUYI_USER_DATA));
}

let mainWindow: BrowserWindow | null = null;
let runtime: IpcRuntime | null = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function resolveExamplesDir(): string {
  if (process.env.YUYI_EXAMPLES_DIR) return path.resolve(process.env.YUYI_EXAMPLES_DIR);
  if (app.isPackaged) return path.join(process.resourcesPath, 'examples');
  return path.join(app.getAppPath(), 'examples');
}

function resolveIcon(): string | undefined {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, 'icon.ico')]
    : [path.join(app.getAppPath(), 'build', 'icon.ico'), path.join(app.getAppPath(), 'build', 'icon.png')];
  return candidates.find((p) => fs.existsSync(p));
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1200,
    minHeight: 760,
    frame: false,
    show: false,
    backgroundColor: '#080c11',
    title: '游译 · 游戏翻译工作台',
    icon: resolveIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });
  win.on('maximize', () => win.webContents.send('window:maximized', true));
  win.on('unmaximize', () => win.webContents.send('window:maximized', false));
  win.on('closed', () => {
    mainWindow = null;
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const dev = process.env.VITE_DEV_SERVER_URL;
    if (dev && url.startsWith(dev)) return;
    const current = win.webContents.getURL();
    if (url === current) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F12' && process.env.YUYI_DEVTOOLS === '1') {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
    if (input.key === 'F5' && process.env.YUYI_DEVTOOLS === '1') {
      win.webContents.reload();
      event.preventDefault();
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }
  return win;
}

function createSecretCodec() {
  return {
    encrypt(plain: string): string {
      if (!plain) return '';
      try {
        if (safeStorage.isEncryptionAvailable()) {
          return `enc:${safeStorage.encryptString(plain).toString('base64')}`;
        }
      } catch {
        // 回退到本地编码
      }
      return `b64:${Buffer.from(plain, 'utf8').toString('base64')}`;
    },
    decrypt(stored: string): string {
      if (!stored) return '';
      if (stored.startsWith('enc:')) {
        try {
          return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
        } catch {
          return '';
        }
      }
      if (stored.startsWith('b64:')) {
        try {
          return Buffer.from(stored.slice(4), 'base64').toString('utf8');
        } catch {
          return '';
        }
      }
      return stored;
    },
  };
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  if (process.platform === 'win32') app.setAppUserModelId('com.youyi.gametranslator');

  const dataDir = process.env.YUYI_DATA_DIR
    ? path.resolve(process.env.YUYI_DATA_DIR)
    : path.join(app.getPath('userData'), 'data');
  const examplesDir = resolveExamplesDir();
  const store = new AppStore({
    dataDir,
    examplesDir,
    version: app.getVersion(),
    secret: createSecretCodec(),
  });
  await store.init();

  mainWindow = createWindow();
  runtime = registerIpcHandlers(store, () => mainWindow);

  ipcMain.on('window:control', (event, action: string) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else if (action === 'close') win.close();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', () => {
  if (runtime) void runtime.stopAll();
});
