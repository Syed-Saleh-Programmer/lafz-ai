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

// Typing queue — ensures clipboard operations don't overlap
let typingQueue: string[] = [];
let isTyping = false;
let typingBuffer = '';
let typingTimeout: NodeJS.Timeout | null = null;

async function processTypingQueue() {
  if (isTyping || typingQueue.length === 0) return;
  isTyping = true;

  while (typingQueue.length > 0) {
    const text = typingQueue.shift()!;
    console.log('Auto-typing...', text);
    await typingService.type(text);
  }

  isTyping = false;
}

function queueTyping(text: string) {
  typingQueue.push(text);
  processTypingQueue();
}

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

  // Center horizontally, dock to top of screen
  const centeredX = Math.round((screenWidth - winWidth) / 2);
  const topY = 20;
  mainWindow.setPosition(centeredX, topY);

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

  transcriptionService = new TranscriptionService({
    // Preview channel — live ghost text, fires frequently
    onPreview: (text) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('transcription-preview', text);
      }
    },

    // Final channel — confirmed text, triggers auto-type
    onFinal: (text) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('transcription-final', text);
      }

      // Debounced typing: accumulate text, type after a short pause
      if (typingTimeout) clearTimeout(typingTimeout);

      // Append to buffer (multiple finals can arrive rapidly)
      if (typingBuffer) {
        typingBuffer += ' ' + text;
      } else {
        typingBuffer = text;
      }

      typingTimeout = setTimeout(() => {
        if (typingBuffer && typingBuffer.trim().length > 0) {
          queueTyping(typingBuffer.trim());

          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('transcription-preview', '');
          }
          typingBuffer = '';
        }
      }, 600); // 600ms debounce — fast enough to feel responsive, enough for natural pauses
    },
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
