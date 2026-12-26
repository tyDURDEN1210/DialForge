import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AppSettings } from '../src/shared/types';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'glass',
  hotkey: 'Alt+Q',
  outputMode: 'same_folder',
  subfolderName: 'Converted',
  whisperModel: 'onnx-community/whisper-tiny.en',
  contextMenuEnabled: false,
  showDropOrb: false,
  ffmpegPath: '',
};

let configPath = '';
let cached: AppSettings = { ...DEFAULT_SETTINGS };

export function initSettingsStore(userDataDir: string): AppSettings {
  mkdirSync(userDataDir, { recursive: true });
  configPath = path.join(userDataDir, 'settings.json');
  if (existsSync(configPath)) {
    try {
      const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
      cached = { ...DEFAULT_SETTINGS, ...parsed };
    } catch {
      cached = { ...DEFAULT_SETTINGS };
    }
  } else {
    saveSettings(cached);
  }
  return cached;
}

export function getSettings(): AppSettings {
  return cached;
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  cached = { ...cached, ...patch };
  saveSettings(cached);
  return cached;
}

function saveSettings(data: AppSettings): void {
  if (!configPath) return;
  try {
    mkdirSync(path.dirname(configPath), { recursive: true });
    writeFileSync(configPath, JSON.stringify(data, null, 2), 'utf8');
  } catch {
    // ignore write failure
  }
}
