import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const readerPath = fileURLToPath(new URL('../../scripts/read-windows-credential.ps1', import.meta.url));

export interface WindowsCredential {
  userName: string;
  secret: string;
}

export async function readWindowsCredential(target: string): Promise<WindowsCredential> {
  if (process.platform !== 'win32') throw new Error('Windows Credential Manager 仅支持 Windows');
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', readerPath, '-Target', target], { windowsHide: true });
    const parsed = JSON.parse(stdout) as WindowsCredential;
    if (!parsed.secret) throw new Error('empty credential');
    return parsed;
  } catch {
    throw new Error(`无法读取 Windows Credential Manager 凭据: ${target}`);
  }
}
