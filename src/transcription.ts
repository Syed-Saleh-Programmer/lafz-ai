import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import path from 'path';
import { app } from 'electron';

export interface TranscriptionCallbacks {
    /** Fires frequently with in-progress "ghost" text (not yet finalized). */
    onPreview: (text: string) => void;
    /** Fires when a chunk is finalized and ready to be auto-typed. */
    onFinal: (text: string) => void;
}

export class TranscriptionService {
    private process: ChildProcessWithoutNullStreams | null = null;
    private callbacks: TranscriptionCallbacks;

    // Streaming line-buffer state
    private lineBuffer = '';

    // Deduplication state — tracks recent final segments to prevent re-typing
    private recentSegments: string[] = [];
    private readonly MAX_RECENT = 5;

    // Current in-progress transcription chunk
    private currentChunkLines: string[] = [];
    private isInsideChunk = false;

    constructor(callbacks: TranscriptionCallbacks) {
        this.callbacks = callbacks;
    }

    start() {
        if (this.process) return;

        // Reset state
        this.lineBuffer = '';
        this.recentSegments = [];
        this.currentChunkLines = [];
        this.isInsideChunk = false;

        const isDev = !app.isPackaged;
        const baseDir = isDev ? path.join(app.getAppPath(), 'resources') : path.join(process.resourcesPath, 'resources');

        const streamPath = path.join(baseDir, 'whisper-stream.exe');
        const modelPath = path.join(baseDir, 'ggml-tiny-q5_1.bin');

        console.log(`Attempting to spawn: ${streamPath}`);
        console.log(`Model path: ${modelPath}`);

        const args = [
            '-m', modelPath,
            '-t', '4',           // 4 threads for inference
            '--step', '0',       // VAD-based — only transcribe on speech activity
            '--length', '5000',  // 5s buffer — halved for lower latency
            '--keep', '200',     // 200ms overlap — just enough to prevent clipping, eliminates dupes
            '-kc',               // Keep context between chunks for continuity
        ];

        try {
            this.process = spawn(streamPath, args);

            // Stream stdout line-by-line for real-time parsing
            this.process.stdout.on('data', (data: Buffer) => {
                this.handleStdoutChunk(data.toString());
            });

            this.process.stderr.on('data', (data: Buffer) => {
                console.error(`[Whisper Err]: ${data}`);
            });

            this.process.on('error', (err) => {
                console.error('Failed to start subprocess.', err);
            });

            this.process.on('close', (code) => {
                console.log(`Whisper process exited with code ${code}`);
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

    // ───────────────────── Streaming line-buffer parser ─────────────────────

    private handleStdoutChunk(raw: string) {
        // Append to buffer and split on newlines; last element is incomplete
        this.lineBuffer += raw;
        const lines = this.lineBuffer.split('\n');
        this.lineBuffer = lines.pop() || ''; // keep incomplete tail

        for (const rawLine of lines) {
            // Use setImmediate to avoid blocking the main thread on bursts
            setImmediate(() => this.processLine(rawLine));
        }
    }

    private processLine(rawLine: string) {
        const line = rawLine.trim();
        if (!line) return;

        console.log(`[Whisper Raw]: ${line}`);

        // Detect chunk boundaries
        if (line.startsWith('### Transcription') && line.includes('START')) {
            this.isInsideChunk = true;
            this.currentChunkLines = [];
            return;
        }

        if (line.startsWith('### Transcription') && line.includes('END')) {
            this.isInsideChunk = false;
            this.finalizeChunk();
            return;
        }

        // Skip non-text markers
        if (line.startsWith('###')) return;
        if (line === '[Start speaking]') return;

        // Parse timestamp lines
        if (this.isInsideChunk) {
            const text = this.extractTextFromLine(line);
            if (text) {
                this.currentChunkLines.push(text);
                // Emit preview immediately for live ghost text
                const preview = this.currentChunkLines.join(' ');
                this.callbacks.onPreview(preview);
            }
        }
    }

    private extractTextFromLine(line: string): string | null {
        // Match: [00:00:00.000 --> 00:00:04.000]   Actual text here.
        const timestampMatch = line.match(
            /^\[\d{2}:\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}\.\d{3}\]\s*(.+)/
        );

        if (timestampMatch) {
            const text = timestampMatch[1].trim();
            // Skip bracket-enclosed noise tokens like [BLANK_AUDIO], [inhales], [silence], etc.
            if (text && !/^\[.*\]$/.test(text)) {
                return text;
            }
            return null;
        }

        // Plain text line (not a timestamp, not a bracket token)
        if (!line.startsWith('[')) {
            return line;
        }

        return null;
    }

    // ───────────────────── Dedup + finalization ─────────────────────

    private finalizeChunk() {
        const fullText = this.currentChunkLines.join(' ').trim();
        this.currentChunkLines = [];

        if (!fullText) return;

        // Deduplication: check if this text (or significant overlap) was already emitted
        const dedupedText = this.deduplicateText(fullText);
        if (!dedupedText) {
            console.log(`[Dedup] Skipped duplicate: "${fullText.substring(0, 50)}..."`);
            return;
        }

        // Track for future deduplication
        this.recentSegments.push(dedupedText);
        if (this.recentSegments.length > this.MAX_RECENT) {
            this.recentSegments.shift();
        }

        console.log(`[Final] "${dedupedText}"`);
        this.callbacks.onFinal(dedupedText);
    }

    private deduplicateText(newText: string): string | null {
        const normalized = newText.toLowerCase().trim();

        for (const recent of this.recentSegments) {
            const recentNorm = recent.toLowerCase().trim();

            // Exact duplicate
            if (normalized === recentNorm) return null;

            // New text is a substring of something we already typed
            if (recentNorm.includes(normalized)) return null;

            // New text starts with (contains) something we already typed —
            // extract only the new tail portion
            if (normalized.startsWith(recentNorm)) {
                const tail = newText.substring(recent.length).trim();
                if (tail.length > 0) return tail;
                return null;
            }

            // Significant overlap: if >70% of words match, skip
            const newWords = normalized.split(/\s+/);
            const recentWords = recentNorm.split(/\s+/);
            if (newWords.length > 0 && recentWords.length > 0) {
                const overlap = newWords.filter(w => recentWords.includes(w)).length;
                const overlapRatio = overlap / Math.max(newWords.length, recentWords.length);
                if (overlapRatio > 0.7) return null;
            }
        }

        return newText;
    }
}
