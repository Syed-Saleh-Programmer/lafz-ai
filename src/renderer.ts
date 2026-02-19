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
  setDialogMode: (open: boolean) => void;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}

const appContainer = document.getElementById('app');
const textDisplay = document.getElementById('text-display');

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
    } else {
      appContainer.classList.remove('recording');
      textDisplay.innerText = "Ready";
      hasPreview = false;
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

// ───────── Shortcuts dialog ─────────

const menuBtn = document.getElementById('menu-btn');
const overlay = document.getElementById('shortcuts-overlay');
const closeBtn = document.getElementById('close-dialog-btn');

function openDialog() {
  if (!overlay) return;
  window.electronAPI.setDialogMode(true);
  overlay.classList.remove('hidden');
}

function closeDialog() {
  if (!overlay) return;
  overlay.classList.add('hidden');
  window.electronAPI.setDialogMode(false);
}

menuBtn?.addEventListener('click', openDialog);
closeBtn?.addEventListener('click', closeDialog);

// Close dialog when clicking outside the dialog card
overlay?.addEventListener('click', (e) => {
  if (e.target === overlay) closeDialog();
});

// Close dialog on Escape key
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !overlay?.classList.contains('hidden')) {
    closeDialog();
  }
});

console.log('Renderer initialized');
