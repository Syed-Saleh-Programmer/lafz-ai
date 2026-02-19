import { app, BrowserWindow, globalShortcut, screen } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

import { TranscriptionService } from './transcription';
import { TypingService } from './typing';

let transcriptionService: TranscriptionService | null = null;
const typingService = new TypingService();
let typingBuffer = "";
let typingTimeout: NodeJS.Timeout | null = null;

const createWindow = () => {
  const { width: screenWidth } = screen.getPrimaryDisplay().workAreaSize;
  const winWidth = 440;  // 400px bar + padding for shadow
  const winHeight = 120;

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    minHeight: winHeight,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    hasShadow: false,
    show: false,  // Start hidden
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  // Center horizontally, position 100px above bottom of screen
  const { height: screenHeight } = screen.getPrimaryDisplay().workAreaSize;
  const centeredX = Math.round((screenWidth - winWidth) / 2);
  const bottomY = screenHeight - winHeight - 100;
  mainWindow.setPosition(centeredX, bottomY);

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  return mainWindow;
};

app.on('ready', () => {
  const mainWindow = createWindow();
  console.log('[Lafz AI] App started in background. Shortcuts:');
  console.log('  Alt+L = show/hide UI bar');
  console.log('  Alt+S = toggle recording');
  console.log('  Alt+H = quit app');

  transcriptionService = new TranscriptionService((text) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('transcription-data', text);
    }

    // Auto-Type Logic: Debounce/Silence detection
    if (typingTimeout) clearTimeout(typingTimeout);
    typingBuffer = text;

    typingTimeout = setTimeout(() => {
      if (typingBuffer && typingBuffer.trim().length > 0) {
        console.log("Auto-typing...", typingBuffer);
        typingService.type(typingBuffer);

        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('transcription-data', '');
        }
        typingBuffer = "";
      }
    }, 1500);
  });

  // Alt+L: Show/Hide UI bar
  globalShortcut.register('Alt+L', () => {
    console.log('Alt+L pressed');
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
    }
  });

  // Alt+S: Toggle recording
  globalShortcut.register('Alt+S', () => {
    console.log('Alt+S pressed');
    if (transcriptionService) {
      if (transcriptionService.isRunning()) {
        transcriptionService.stop();
        mainWindow.webContents.send('status-update', 'idle');
      } else {
        if (!mainWindow.isVisible()) mainWindow.show();
        transcriptionService.start();
        mainWindow.webContents.send('status-update', 'listening');
      }
    }
  });

  // Alt+H: Quit app
  globalShortcut.register('Alt+H', () => {
    console.log('Alt+H pressed — quitting');
    app.quit();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (transcriptionService && transcriptionService.isRunning()) {
    transcriptionService.stop();
  }
});
