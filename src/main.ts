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

  // Open the DevTools.
  // mainWindow.webContents.openDevTools({ mode: 'detach' }); 

  return mainWindow;
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.on('ready', () => {
  const mainWindow = createWindow();

  transcriptionService = new TranscriptionService((text) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('transcription-data', text);
    }

    // Auto-Type Logic: Debounce/Silence detection
    // If silence for 1.5s, commit text
    if (typingTimeout) clearTimeout(typingTimeout);

    typingBuffer = text;

    typingTimeout = setTimeout(() => {
      if (typingBuffer && typingBuffer.trim().length > 0) {
        console.log("Auto-typing...", typingBuffer);
        typingService.type(typingBuffer);

        // Clear UI
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('transcription-data', '');
        }
        typingBuffer = "";
      }
    }, 1500); // 1.5s silence threshold
  });

  // FR-8: Start/Stop (Toggle)
  globalShortcut.register('Alt+S', () => {
    console.log('Alt+S pressed');
    if (transcriptionService) {
      if (transcriptionService.isRunning()) {
        transcriptionService.stop();
        mainWindow.webContents.send('status-update', 'idle');
      } else {
        transcriptionService.start();
        mainWindow.webContents.send('status-update', 'listening');
      }
    }
  });

  // FR-9: Show/Hide
  globalShortcut.register('Alt+H', () => {
    console.log('Alt+H pressed');
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
    }
  });
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
