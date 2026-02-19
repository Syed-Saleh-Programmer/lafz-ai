/**
 * This file will automatically be loaded by vite and run in the "renderer" context.
 * To learn more about the differences between the "main" and the "renderer" context in
 * Electron, visit:
 *
 * https://electronjs.org/docs/tutorial/process-model
 *
 * By default, Node.js integration in this file is disabled. When enabling Node.js integration
 * in a renderer process, please be aware of potential security implications. You can read
 * more about security risks here:
 *
 * https://electronjs.org/docs/tutorial/security
 *
 * To enable Node.js integration in this file, open up `main.ts` and enable the `nodeIntegration`
 * flag:
 *
 * ```
 *  // Create the browser window.
 *  mainWindow = new BrowserWindow({
 *    width: 800,
 *    height: 600,
 *    webPreferences: {
 *      nodeIntegration: true
 *    }
 *  });
 * ```
 */

import './index.css';

interface ElectronAPI {
  onTranscriptionData: (callback: (text: string) => void) => void;
  onStatusUpdate: (callback: (status: string) => void) => void;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}

const appContainer = document.getElementById('app');
const textDisplay = document.getElementById('text-display');
const shortcutHint = document.getElementById('shortcut-hint');

// Initialize state
if (textDisplay) textDisplay.innerText = "Ready";

window.electronAPI.onStatusUpdate((status) => {
  console.log(`Status update: ${status}`);
  if (textDisplay && appContainer) {
    if (status === 'listening') {
      appContainer.classList.add('recording');
      textDisplay.innerText = "Listening...";
      if (shortcutHint) shortcutHint.textContent = "Alt+S";
    } else {
      appContainer.classList.remove('recording');
      textDisplay.innerText = "Ready";
      if (shortcutHint) shortcutHint.textContent = "Alt+S";
    }
  }
});

window.electronAPI.onTranscriptionData((text) => {
  console.log(`Transcription: ${text}`);
  if (textDisplay && text) {
    textDisplay.innerText = text;
  }
});

console.log('Renderer initialized');
