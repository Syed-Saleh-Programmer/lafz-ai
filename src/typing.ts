import { exec } from 'child_process';
import { clipboard } from 'electron';
import { promisify } from 'util';

const execAsync = promisify(exec);

export class TypingService {
    async type(text: string) {
        if (!text) return;

        try {
            // Mode B: Clipboard + Ctrl+V
            // This is generally faster and more reliable than character-by-character injection via PowerShell
            clipboard.writeText(text);

            // Use PowerShell to send Ctrl+V
            // ^v represents Ctrl+v in SendKeys syntax
            // We use SendWait to ensure it completes
            const cmd = `powershell -Command "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^{v}')"`;
            await execAsync(cmd);
            console.log(`[TypingService] Pasted: "${text}"`);
        } catch (e) {
            console.error("[TypingService] Failed to type:", e);
        }
    }
}
