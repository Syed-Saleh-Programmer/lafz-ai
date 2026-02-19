# Lafz AI — Architecture

## 1) Overview

Lafz AI is a desktop **Electron + TypeScript** application that provides offline voice transcription and auto-types finalized text into the currently focused app.

At runtime, the app is composed of:

- **Main process** (`src/main.ts`) for app lifecycle, tray, global shortcuts, IPC wiring, and orchestration.
- **Preload bridge** (`src/preload.ts`) that safely exposes renderer APIs.
- **Renderer UI** (`index.html`, `src/renderer.ts`, `src/index.css`) for the floating transcription bar.
- **Transcription service** (`src/transcription.ts`) that spawns and parses `whisper-stream.exe` output.
- **Typing service** (`src/typing.ts`) that pastes finalized text via clipboard + `Ctrl+V`.

---

## 2) High-Level System Architecture

```mermaid
flowchart LR
    User((User Voice + Shortcuts)) -->|Alt+S / Alt+L / Alt+H| Main[Electron Main Process <br> src/main.ts]
    Main -->|spawn| Whisper[whisper-stream.exe <br> +ggml model]
    Whisper -->|stdout stream| Transcriber[TranscriptionService  <br> src/transcription.ts]
    Transcriber -->|preview/final callbacks| Main
    Main -->|IPC: transcription-preview/final <br> status-update| Renderer[Renderer UI <br> index.html + src/renderer.ts]
    Renderer -->|IPC: set-dialog-mode| Main
    Main -->|debounced queue| Typer[TypingService <br> src/typing.ts]
    Typer -->|Clipboard + SendKeys Ctrl+V| OS["Focused target app<br/>(Notepad / Browser / etc.)"]
    Main --> Tray[System Tray + Context Menu]
```

---

## 3) Process & Security Boundaries

```mermaid
flowchart TB
    subgraph E[Electron App]
      subgraph MP[Main Process]
        A[App lifecycle + shortcuts]
        B[TranscriptionService]
        C[TypingService]
      end

      subgraph RP[Renderer Process]
        D[Floating UI bar]
      end

      P[Preload contextBridge]
    end

    A <-->|IPC channels| P
    P <-->|exposed electronAPI| D
    B --> W[External child process <br> whisper-stream.exe]
```

Security model notes:

- Renderer does **not** directly access Node internals; APIs are exposed through `contextBridge`.
- Main process owns privileged operations (process spawn, tray, global shortcuts, typing automation).
- Voice inference runs locally through bundled resources (`resources/`), keeping transcription offline.

---

## 4) Core Components

## 4.1 Main Process (`src/main.ts`)

Responsibilities:

- Creates frameless always-on-top floating window.
- Starts hidden and keeps app alive in tray (`window-all-closed` does not quit).
- Registers global shortcuts:
  - `Alt+S` → start/stop transcription
  - `Alt+L` → show/hide bar
  - `Alt+H` → quit app
- Orchestrates text flow from transcription callbacks to renderer IPC + typing queue.
- Handles dialog resize mode via `ipcMain.on('set-dialog-mode', ...)`.

Key design points:

- Uses a **typing queue** to prevent overlapping paste operations.
- Uses a **600ms debounce buffer** for finalized chunks before typing.
- Cleans up resources on quit: shortcuts, transcription process, tray.

## 4.2 Transcription Service (`src/transcription.ts`)

Responsibilities:

- Spawns `whisper-stream.exe` with model path + runtime flags.
- Parses streaming stdout with a line-buffer strategy.
- Distinguishes chunk boundaries (`### Transcription START/END`).
- Emits:
  - **Preview text** (live ghost text)
  - **Final text** (deduplicated stable output)

Deduplication behavior:

- Rejects exact duplicates and strong-overlap segments.
- Attempts tail extraction when new text starts with previously emitted text.
- Keeps a rolling cache of recent final segments.

## 4.3 Typing Service (`src/typing.ts`)

Responsibilities:

- Receives finalized text from main-process queue.
- Writes text to clipboard.
- Triggers `Ctrl+V` using PowerShell + `System.Windows.Forms.SendKeys`.

Current mode implemented: **Clipboard paste mode** (fast and robust for longer text).

## 4.4 Preload Bridge (`src/preload.ts`)

Exposed renderer API surface:

- `onTranscriptionPreview(callback)`
- `onTranscriptionFinal(callback)`
- `onStatusUpdate(callback)`
- `setDialogMode(open)`

This is the contract between UI and privileged main-process features.

## 4.5 Renderer UI (`src/renderer.ts`, `index.html`, `src/index.css`)

Responsibilities:

- Displays app state (`Ready`, `Listening...`, preview text, final flash text).
- Applies visual state classes (`recording`, `preview`, `final`).
- Shows waveform animation while recording.
- Hosts shortcuts dialog and sends dialog open/close state back to main.

---

## 5) Runtime Event Flow

```mermaid
sequenceDiagram
    participant U as User
    participant M as Main Process
    participant T as TranscriptionService
    participant W as whisper-stream.exe
    participant R as Renderer
    participant Y as TypingService
    participant O as Focused App

    U->>M: Press Alt+S
    M->>T: start()
    T->>W: spawn whisper process
    W-->>T: streaming lines
    T-->>M: onPreview(text)
    M-->>R: IPC transcription-preview
    T-->>M: onFinal(text)
    M-->>R: IPC transcription-final
    M->>M: debounce + queueTyping
    M->>Y: type(finalText)
    Y->>O: Clipboard + Ctrl+V

    U->>M: Press Alt+S again
    M->>T: stop()
    M-->>R: IPC status-update(idle)
```

---

## 6) Build, Packaging, and Delivery

Tooling stack:

- **Electron Forge** for dev, packaging, and makers.
- **Vite plugin for Electron Forge** with separate targets:
  - `src/main.ts` (main)
  - `src/preload.ts` (preload)
  - renderer bundle (`main_window`)
- **Packager config** includes:
  - `asar: true`
  - bundled `resources/` as extra resource
  - app icon wiring for Windows packaging

Distribution targets configured in `forge.config.ts`:

- Squirrel (Windows)
- ZIP (macOS)
- RPM + DEB (Linux)

---

## 7) State Model (Operational)

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Listening: Alt+S (start)
    Listening --> Typing: final chunk debounced
    Typing --> Listening: queue drains
    Listening --> Idle: Alt+S (stop)
    Idle --> Hidden: Alt+L / tray hide
    Hidden --> Idle: Alt+L / tray show
    Idle --> Exiting: Alt+H / Quit
    Listening --> Exiting: Alt+H / Quit
```

---

## 8) Important Implementation Notes

- The app is effectively **tray-first**: closing the bar hides it instead of terminating the process.
- Text typing is intentionally serialized to avoid clipboard race conditions.
- Transcription parsing is optimized for streaming stability (line buffering + asynchronous line processing).
- Resource paths are environment-aware (`app.isPackaged`) for dev vs packaged runtime.

---

## 9) Folder-to-Responsibility Map

- `lafz-ai/src/main.ts` → desktop orchestration and lifecycle
- `lafz-ai/src/transcription.ts` → Whisper process management + parsing
- `lafz-ai/src/typing.ts` → OS text injection
- `lafz-ai/src/preload.ts` → secure IPC bridge surface
- `lafz-ai/src/renderer.ts` → UI behavior + state rendering
- `lafz-ai/src/index.css` → visual style and animation system
- `lafz-ai/forge.config.ts` → packaging and build topology
