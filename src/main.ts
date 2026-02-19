import { app, BrowserWindow, globalShortcut, screen, Tray, Menu, nativeImage, ipcMain } from 'electron';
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
let tray: Tray | null = null;
let mainWindow: BrowserWindow | null = null;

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

// ───────────────────── Tray icon ─────────────────────

function getTrayIconPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'resources', 'lafz.ico');
  }
  return path.join(__dirname, '../../resources/lafz.ico');
}

// ───────────────────── Tray setup ─────────────────────

function createTray() {
  const icon = nativeImage.createFromPath(getTrayIconPath());
  tray = new Tray(icon);
  tray.setToolTip('Lafz AI — Voice Transcription');

  updateTrayMenu();

  // Double-click tray icon to show/hide UI
  tray.on('double-click', () => {
    toggleWindow();
  });
}

function updateTrayMenu() {
  if (!tray) return;

  const isRecording = transcriptionService?.isRunning() ?? false;

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Lafz AI',
      enabled: false,
    },
    { type: 'separator' },
    {
      label: mainWindow?.isVisible() ? 'Hide Bar' : 'Show Bar',
      click: () => toggleWindow(),
      accelerator: 'Alt+L',
    },
    {
      label: isRecording ? 'Stop Recording' : 'Start Recording',
      click: () => toggleRecording(),
      accelerator: 'Alt+S',
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        app.quit();
      },
      accelerator: 'Alt+H',
    },
  ]);

  tray.setContextMenu(contextMenu);
}

// ───────────────────── Window + recording controls ─────────────────────

function toggleWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.show();
  }
  updateTrayMenu();
}

function toggleRecording() {
  if (!transcriptionService || !mainWindow || mainWindow.isDestroyed()) return;

  if (transcriptionService.isRunning()) {
    transcriptionService.stop();
    mainWindow.webContents.send('status-update', 'idle');
    tray?.setToolTip('Lafz AI — Idle');
  } else {
    if (!mainWindow.isVisible()) mainWindow.show();
    transcriptionService.start();
    mainWindow.webContents.send('status-update', 'listening');
    tray?.setToolTip('Lafz AI — Recording...');
  }
  updateTrayMenu();
}

const createWindow = () => {
  const { width: screenWidth } = screen.getPrimaryDisplay().workAreaSize;
  const winWidth = 440;  // 400px bar + padding for shadow
  const winHeight = 120;

  const win = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    minHeight: winHeight,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    hasShadow: false,
    show: false,  // Start hidden
    skipTaskbar: true, // Don't show in taskbar — tray only
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  // Center horizontally, dock to top of screen
  const centeredX = Math.round((screenWidth - winWidth) / 2);
  const topY = 20;
  win.setPosition(centeredX, topY);

  // Prevent window close from killing the app — hide to tray instead
  win.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      win.hide();
      updateTrayMenu();
    }
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    win.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  return win;
};

// ───────────────────── App lifecycle ─────────────────────

// Extend app type to track quitting state
declare module 'electron' {
  interface App {
    isQuitting: boolean;
  }
}

app.isQuitting = false;

app.on('ready', () => {
  mainWindow = createWindow();

  // Create system tray
  createTray();

  console.log('[Lafz AI] App started in background (system tray). Shortcuts:');
  console.log('  Alt+L = show/hide UI bar');
  console.log('  Alt+S = toggle recording');
  console.log('  Alt+H = quit app');

  // Handle dialog mode resize
  ipcMain.on('set-dialog-mode', (_event, open: boolean) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const { width: screenWidth } = screen.getPrimaryDisplay().workAreaSize;
    const winWidth = 440;

    if (open) {
      mainWindow.setMinimumSize(winWidth, 340);
      mainWindow.setSize(winWidth, 340, true);
    } else {
      mainWindow.setSize(winWidth, 120, true);
      mainWindow.setMinimumSize(winWidth, 120);
    }

    // Re-center horizontally, keep at top
    const centeredX = Math.round((screenWidth - winWidth) / 2);
    mainWindow.setPosition(centeredX, 20);
  });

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
      }, 600); // 600ms debounce
    },
  });

  // Alt+L: Show/Hide UI bar
  globalShortcut.register('Alt+L', () => {
    console.log('Alt+L pressed');
    toggleWindow();
  });

  // Alt+S: Toggle recording
  globalShortcut.register('Alt+S', () => {
    console.log('Alt+S pressed');
    toggleRecording();
  });

  // Alt+H: Quit app
  globalShortcut.register('Alt+H', () => {
    console.log('Alt+H pressed — quitting');
    app.isQuitting = true;
    app.quit();
  });
});

// Don't quit when all windows are closed — keep running in tray
app.on('window-all-closed', () => {
  // Do nothing — app stays alive in system tray
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    mainWindow = createWindow();
  }
});

app.on('before-quit', () => {
  app.isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (transcriptionService && transcriptionService.isRunning()) {
    transcriptionService.stop();
  }
  if (tray) {
    tray.destroy();
    tray = null;
  }
});
