import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
    onTranscriptionData: (callback: (text: string) => void) => ipcRenderer.on('transcription-data', (_event, value) => callback(value)),
    onStatusUpdate: (callback: (status: string) => void) => ipcRenderer.on('status-update', (_event, value) => callback(value)),
});
