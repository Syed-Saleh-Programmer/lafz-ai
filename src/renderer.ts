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
 */

import './index.css';

interface ElectronAPI {
  onTranscriptionPreview: (callback: (text: string) => void) => void;
  onTranscriptionFinal: (callback: (text: string) => void) => void;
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

// Track whether we have active preview text
let hasPreview = false;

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
      hasPreview = false;
      if (shortcutHint) shortcutHint.textContent = "Alt+S";
    }
  }
});

// Preview channel — live ghost text, updates frequently as words are detected
window.electronAPI.onTranscriptionPreview((text) => {
  if (textDisplay) {
    if (text) {
      textDisplay.innerText = text;
      textDisplay.classList.add('preview');
      textDisplay.classList.remove('final');
      hasPreview = true;
    } else if (!hasPreview) {
      // Empty preview and no active text — show listening state
      textDisplay.innerText = "Listening...";
      textDisplay.classList.remove('preview', 'final');
    } else {
      // Preview cleared after a final was sent — reset
      textDisplay.innerText = "Listening...";
      textDisplay.classList.remove('preview', 'final');
      hasPreview = false;
    }
  }
});

// Final channel — confirmed text, briefly flash then clear
window.electronAPI.onTranscriptionFinal((text) => {
  if (textDisplay && text) {
    textDisplay.innerText = text;
    textDisplay.classList.remove('preview');
    textDisplay.classList.add('final');
    hasPreview = false;

    // Brief flash, then return to listening
    setTimeout(() => {
      if (textDisplay) {
        textDisplay.classList.remove('final');
        textDisplay.innerText = "Listening...";
      }
    }, 800);
  }
});

console.log('Renderer initialized');
