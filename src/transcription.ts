import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import path from 'path';
import { app } from 'electron';

export class TranscriptionService {
    private process: ChildProcessWithoutNullStreams | null = null;
    private onTextCallback: (text: string) => void;

    constructor(onTextCallback: (text: string) => void) {
        this.onTextCallback = onTextCallback;
    }

    start() {
        if (this.process) return;

        // Path resolution:
        // packaged: process.resourcesPath/bin/...
        // dev: project_root/resources/...
        const isDev = !app.isPackaged;
        const baseDir = isDev ? path.join(app.getAppPath(), 'resources') : process.resourcesPath;

        const streamPath = path.join(baseDir, 'whisper-stream.exe');
        const modelPath = path.join(baseDir, 'ggml-tiny-q5_1.bin');

        console.log(`Attempting to spawn: ${streamPath}`);
        console.log(`Model path: ${modelPath}`);

        // Arguments for whisper.cpp stream example:
        const args = [
            '-m', modelPath,
            '-t', '4',           // 4 threads
            '--step', '0',       // VAD-based (only transcribe on speech)
            '--length', '10000', // 10s buffer for long uninterrupted speech
            '--keep', '1000',    // 1s overlap so no audio is missed
            '-kc',               // Keep context between chunks for continuity
        ];

        try {
            this.process = spawn(streamPath, args);

            this.process.stdout.on('data', (data) => {
                const output = data.toString();
                console.log(`[Whisper Raw]: ${output}`);
                const cleaned = this.extractText(output);
                if (cleaned) {
                    this.onTextCallback(cleaned);
                }
            });

            this.process.stderr.on('data', (data) => {
                console.error(`[Whisper Err]: ${data}`);
            });

            this.process.on('error', (err) => {
                console.error('Failed to start subprocess.', err);
            });

            this.process.on('close', (code) => {
                console.log(`Whisper processed exited with code ${code}`);
                this.process = null;
            });

        } catch (e) {
            console.error("Error launching transcription process:", e);
        }
    }

    stop() {
        if (this.process) {
            console.log('Stopping transcription...');
            this.process.kill();
            this.process = null;
        }
    }

    isRunning() {
        return this.process !== null;
    }

    private extractText(raw: string): string {
        const lines = raw.split('\n');
        const textParts: string[] = [];

        for (const line of lines) {
            const trimmed = line.trim();

            // Skip empty lines
            if (!trimmed) continue;

            // Skip metadata markers
            if (trimmed.startsWith('###')) continue;
            if (trimmed === '[Start speaking]') continue;
            if (trimmed === '[BLANK_AUDIO]') continue;

            // Extract text from timestamp lines: [00:00:00.000 --> 00:00:04.000]   Actual text here.
            const timestampMatch = trimmed.match(/^\[\d{2}:\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}\.\d{3}\]\s*(.+)/);
            if (timestampMatch) {
                const text = timestampMatch[1].trim();
                // Skip bracket-enclosed noise tokens like [BLANK_AUDIO], [inhales], [Bell], [silence], etc.
                if (text && !/^\[.*\]$/.test(text)) {
                    textParts.push(text);
                }
                continue;
            }

            // If no pattern matched, include the line as-is (could be plain text output)
            if (!trimmed.startsWith('[')) {
                textParts.push(trimmed);
            }
        }

        return textParts.join(' ').trim();
    }
}
