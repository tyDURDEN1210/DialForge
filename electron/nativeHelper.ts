import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

export interface SelectionSnapshot {
  files: string[];
  anchorX: number;
  anchorY: number;
  hasAnchor: boolean;
  source: 'explorer' | 'desktop' | 'none';
}

const KEY_TO_VK: Record<string, number> = {
  ctrl: 0x11,
  control: 0x11,
  alt: 0x12,
  option: 0x12,
  shift: 0x10,
  win: 0x5b,
  meta: 0x5b,
  super: 0x5b,
  space: 0x20,
  ' ': 0x20,
  tab: 0x09,
  enter: 0x0d,
  escape: 0x1b,
  esc: 0x1b,
  backspace: 0x08,
  insert: 0x2d,
  ins: 0x2d,
  delete: 0x2e,
  del: 0x2e,
  home: 0x24,
  end: 0x23,
  pageup: 0x21,
  pgup: 0x21,
  pagedown: 0x22,
  pgdn: 0x22,
  up: 0x26,
  arrowup: 0x26,
  down: 0x28,
  arrowdown: 0x28,
  left: 0x25,
  arrowleft: 0x25,
  right: 0x27,
  arrowright: 0x27,
  capslock: 0x14,
  '`': 0xc0,
  backquote: 0xc0,
  '~': 0xc0,
  '-': 0xbd,
  minus: 0xbd,
  '=': 0xbb,
  equal: 0xbb,
  '[': 0xdb,
  bracketleft: 0xdb,
  ']': 0xdd,
  bracketright: 0xdd,
  ';': 0xba,
  semicolon: 0xba,
  "'": 0xde,
  quote: 0xde,
  ',': 0xbc,
  comma: 0xbc,
  '.': 0xbe,
  period: 0xbe,
  '/': 0xbf,
  slash: 0xbf,
  '\\': 0xdc,
  backslash: 0xdc,
};

for (let i = 0; i < 26; i++) {
  KEY_TO_VK[String.fromCharCode(97 + i)] = 0x41 + i;
}
for (let i = 0; i < 10; i++) {
  KEY_TO_VK[String(i)] = 0x30 + i;
}
for (let i = 1; i <= 12; i++) {
  KEY_TO_VK[`f${i}`] = 0x6f + i;
}

export function parseHotkeyToVKs(hotkey: string): number[] {
  const parts = hotkey
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const vks: number[] = [];
  for (const part of parts) {
    const vk = KEY_TO_VK[part];
    if (typeof vk === 'number' && !vks.includes(vk)) {
      vks.push(vk);
    }
  }
  return vks;
}

function emptySnapshot(): SelectionSnapshot {
  return { files: [], anchorX: 0, anchorY: 0, hasAnchor: false, source: 'none' };
}

function parseSnapshot(json: string): SelectionSnapshot {
  try {
    const p = JSON.parse(json) as Partial<SelectionSnapshot>;
    return {
      files: Array.isArray(p.files) ? p.files.filter((x) => typeof x === 'string') : [],
      anchorX: typeof p.anchorX === 'number' ? p.anchorX : 0,
      anchorY: typeof p.anchorY === 'number' ? p.anchorY : 0,
      hasAnchor: Boolean(p.hasAnchor),
      source: p.source === 'explorer' || p.source === 'desktop' ? p.source : 'none',
    };
  } catch {
    return emptySnapshot();
  }
}

export class NativeHelper extends EventEmitter {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private ready = false;
  private disposed = false;
  private currentHotkey = 'Alt+Q';
  private paused = false;
  private restartAttempts = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  private pendingQuery: { resolve: (snap: SelectionSnapshot) => void; timer: NodeJS.Timeout } | null = null;

  private getHelperPath(): string {
    const unpacked = path.join(__dirname.replace('app.asar', 'app.asar.unpacked'), 'DialForgeHelper.exe');
    if (existsSync(unpacked)) return unpacked;
    return path.join(__dirname, 'DialForgeHelper.exe');
  }

  start(hotkey: string): boolean {
    this.currentHotkey = hotkey;
    this.disposed = false;
    return this.spawnProcess();
  }

  private spawnProcess(): boolean {
    if (this.proc || this.disposed) return Boolean(this.proc);
    const exePath = this.getHelperPath();
    if (!existsSync(exePath)) {
      console.error('DialForgeHelper.exe not found at:', exePath);
      this.emit('status', { hotkey: this.currentHotkey, registered: false });
      return false;
    }

    try {
      const proc = spawn(exePath, [], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.proc = proc;
      this.ready = false;

      const rl = readline.createInterface({ input: proc.stdout });
      this.rl = rl;

      rl.on('line', (raw) => {
        const line = raw.trim();
        if (!line) return;

        if (line === 'READY') {
          this.ready = true;
          this.restartAttempts = 0;
          this.applyHotkeyToProc();
          if (this.paused) this.send('PAUSE');
          this.emit('status', { hotkey: this.currentHotkey, registered: true });
          return;
        }
        if (line.startsWith('HOTKEY_DOWN:')) {
          const snap = parseSnapshot(line.slice('HOTKEY_DOWN:'.length));
          this.emit('hotkey-down', snap);
          return;
        }
        if (line === 'HOTKEY_UP') {
          this.emit('hotkey-up');
          return;
        }
        if (line.startsWith('QUERY_RESULT:')) {
          const snap = parseSnapshot(line.slice('QUERY_RESULT:'.length));
          if (this.pendingQuery) {
            clearTimeout(this.pendingQuery.timer);
            const r = this.pendingQuery.resolve;
            this.pendingQuery = null;
            r(snap);
          }
        }
      });

      proc.on('exit', () => {
        this.cleanupProc();
        if (!this.disposed && this.restartAttempts < 5) {
          this.restartAttempts++;
          const delay = Math.min(5000, 600 * this.restartAttempts);
          this.restartTimer = setTimeout(() => this.spawnProcess(), delay);
        }
      });

      proc.on('error', () => {
        this.cleanupProc();
        this.emit('status', { hotkey: this.currentHotkey, registered: false });
      });

      return true;
    } catch {
      this.cleanupProc();
      this.emit('status', { hotkey: this.currentHotkey, registered: false });
      return false;
    }
  }

  private send(cmd: string): void {
    if (!this.proc || !this.proc.stdin.writable) return;
    try {
      this.proc.stdin.write(`${cmd}\n`);
    } catch {
      // ignore
    }
  }

  private applyHotkeyToProc(): boolean {
    const vks = parseHotkeyToVKs(this.currentHotkey);
    if (vks.length === 0) {
      this.emit('status', { hotkey: this.currentHotkey, registered: false });
      return false;
    }
    this.send(`SET_HOTKEY:${vks.join(',')}`);
    this.emit('status', { hotkey: this.currentHotkey, registered: true });
    return true;
  }

  setHotkey(hotkey: string): boolean {
    const vks = parseHotkeyToVKs(hotkey);
    if (vks.length === 0) {
      this.emit('status', { hotkey, registered: false });
      return false;
    }
    this.currentHotkey = hotkey;
    if (this.ready) {
      return this.applyHotkeyToProc();
    }
    return true;
  }

  pause(): void {
    this.paused = true;
    if (this.ready) this.send('PAUSE');
  }

  resume(): void {
    this.paused = false;
    if (this.ready) this.send('RESUME');
  }

  queryNow(timeoutMs = 1500): Promise<SelectionSnapshot> {
    if (!this.ready || this.pendingQuery) {
      return Promise.resolve(emptySnapshot());
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingQuery) {
          this.pendingQuery = null;
          resolve(emptySnapshot());
        }
      }, timeoutMs);
      this.pendingQuery = { resolve, timer };
      this.send('QUERY_NOW');
    });
  }

  private cleanupProc(): void {
    if (this.pendingQuery) {
      clearTimeout(this.pendingQuery.timer);
      const r = this.pendingQuery.resolve;
      this.pendingQuery = null;
      r(emptySnapshot());
    }
    this.rl?.close();
    this.rl = null;
    this.proc = null;
    this.ready = false;
  }

  dispose(): void {
    this.disposed = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.proc) {
      try {
        this.send('EXIT');
        setTimeout(() => {
          try {
            this.proc?.kill();
          } catch {
            // ignore
          }
        }, 250);
      } catch {
        // ignore
      }
    }
    this.cleanupProc();
  }
}
