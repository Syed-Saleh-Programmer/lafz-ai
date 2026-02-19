import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
    onTranscriptionPreview: (callback: (text: string) => void) =>
        ipcRenderer.on('transcription-preview', (_event, value) => callback(value)),
    onTranscriptionFinal: (callback: (text: string) => void) =>
        ipcRenderer.on('transcription-final', (_event, value) => callback(value)),
    onStatusUpdate: (callback: (status: string) => void) =>
        ipcRenderer.on('status-update', (_event, value) => callback(value)),
    setDialogMode: (open: boolean) =>
        ipcRenderer.send('set-dialog-mode', open),
});
