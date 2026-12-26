import { execFileSync } from 'node:child_process';
import { app } from 'electron';

const REG_KEY = 'HKCU\\Software\\Classes\\*\\shell\\DialForge';
const REG_CMD_KEY = `${REG_KEY}\\command`;

function getLaunchCommand(): string {
  if (app.isPackaged) {
    return `"${process.execPath}" "%1"`;
  }
  const appPath = app.getAppPath();
  return `"${process.execPath}" "${appPath}" "%1"`;
}

export function registerContextMenu(): { ok: boolean; error?: string } {
  try {
    execFileSync('reg.exe', ['add', REG_KEY, '/ve', '/d', 'Convert with DialForge', '/f'], {
      windowsHide: true,
    });
    execFileSync('reg.exe', ['add', REG_KEY, '/v', 'Icon', '/d', `${process.execPath},0`, '/f'], {
      windowsHide: true,
    });
    execFileSync('reg.exe', ['add', REG_CMD_KEY, '/ve', '/d', getLaunchCommand(), '/f'], {
      windowsHide: true,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function unregisterContextMenu(): { ok: boolean; error?: string } {
  try {
    execFileSync('reg.exe', ['delete', REG_KEY, '/f'], { windowsHide: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
