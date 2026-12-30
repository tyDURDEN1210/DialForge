import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import type { ModelStatus, WhisperModelId } from '../src/shared/types';
import { getEnginesDir, getModelsDir, resolveFfmpeg, resolveMagick, resolveRealEsrgan, runProcess } from './utils';

const REALESRGAN_URL =
  'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesrgan-ncnn-vulkan-20220424-windows.zip';

const FFMPEG_URLS = [
  'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
  'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
];

const WHISPER_META: Array<{ id: WhisperModelId; label: string; sizeLabel: string }> = [
  { id: 'onnx-community/whisper-tiny.en', label: 'Tiny English', sizeLabel: '~40 MB' },
  { id: 'onnx-community/whisper-tiny', label: 'Tiny Multi', sizeLabel: '~45 MB' },
  { id: 'onnx-community/whisper-base', label: 'Base', sizeLabel: '~85 MB' },
  { id: 'onnx-community/whisper-small', label: 'Small', sizeLabel: '~250 MB' },
];

export function isWhisperInstalled(modelId: WhisperModelId): boolean {
  const dir = path.join(getModelsDir(), modelId.replace('/', path.sep));
  if (existsSync(dir)) {
    try {
      return readdirSync(dir).length > 0;
    } catch {
      return false;
    }
  }
  const cacheSub = path.join(getModelsDir(), 'models--' + modelId.replace('/', '--'));
  return existsSync(cacheSub);
}

export function getModelStatus(activeWhisper: WhisperModelId, customFfmpegPath?: string): ModelStatus {
  const esrganPath = resolveRealEsrgan();
  const ffmpegPath = resolveFfmpeg(customFfmpegPath);
  const magickPath = resolveMagick();

  return {
    whisperModels: WHISPER_META.map((m) => ({
      ...m,
      installed: isWhisperInstalled(m.id),
      active: m.id === activeWhisper,
    })),
    realEsrgan: {
      installed: Boolean(esrganPath),
      path: esrganPath || '',
      version: esrganPath ? 'v0.2.5.0' : '',
    },
    ffmpeg: {
      available: Boolean(ffmpegPath),
      path: ffmpegPath || '',
    },
    magick: {
      available: Boolean(magickPath),
      path: magickPath || '',
    },
  };
}

function downloadFileWithRedirects(
  url: string,
  destPath: string,
  onProgress: (percent: number) => void,
  redirectsLeft = 6,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'DialForge/1.0' } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
        res.resume();
        downloadFileWithRedirects(res.headers.location, destPath, onProgress, redirectsLeft - 1)
          .then(resolve)
          .catch(reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} while downloading ${url}`));
        return;
      }
      const total = parseInt(res.headers['content-length'] || '0', 10);
      let received = 0;
      const file = createWriteStream(destPath);
      res.on('data', (chunk: Buffer) => {
        received += chunk.length;
        if (total > 0) onProgress(Math.min(94, (received / total) * 94));
      });
      res.pipe(file);
      file.on('finish', () => {
        file.close();
        resolve();
      });
      file.on('error', reject);
    });
    req.on('error', reject);
  });
}

export async function downloadFfmpeg(
  onProgress: (percent: number, stage: string) => void,
): Promise<{ ok: boolean; error?: string }> {
  const enginesDir = getEnginesDir(true);
  const destDir = path.join(enginesDir, 'ffmpeg');
  const tmpZip = path.join(enginesDir, 'ffmpeg-win.zip');

  try {
    mkdirSync(destDir, { recursive: true });
    let lastErr: unknown = null;

    for (let i = 0; i < FFMPEG_URLS.length; i++) {
      const url = FFMPEG_URLS[i];
      try {
        rmSync(tmpZip, { force: true });
        onProgress(3, i === 0 ? 'Downloading FFmpeg (Audio/Video)...' : 'Trying mirror for FFmpeg...');
        await downloadFileWithRedirects(url, tmpZip, (p) => {
          onProgress(p, `Downloading FFmpeg... ${Math.round(p)}%`);
        });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
      }
    }

    if (lastErr) throw lastErr;

    onProgress(95, 'Extracting FFmpeg...');
    const tar = await runProcess('tar.exe', ['-xf', tmpZip, '-C', destDir]);
    if (tar.code !== 0) {
      throw new Error(`FFmpeg extraction failed: ${tar.stderr || tar.stdout}`);
    }
    rmSync(tmpZip, { force: true });

    const resolved = resolveFfmpeg();
    if (!resolved) {
      throw new Error('FFmpeg extracted, but ffmpeg.exe was not found.');
    }

    onProgress(100, 'FFmpeg installed!');
    return { ok: true };
  } catch (err) {
    rmSync(tmpZip, { force: true });
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function downloadRealEsrgan(
  onProgress: (percent: number, stage: string) => void,
): Promise<{ ok: boolean; error?: string }> {
  const destDir = path.join(getEnginesDir(true), 'realesrgan');
  const tmpZip = path.join(getEnginesDir(true), 'realesrgan-win.zip');
  try {
    mkdirSync(destDir, { recursive: true });
    onProgress(5, 'Downloading Real-ESRGAN (Vulkan AI)...');
    await downloadFileWithRedirects(REALESRGAN_URL, tmpZip, (p) => {
      onProgress(p, `Downloading Real-ESRGAN... ${Math.round(p)}%`);
    });
    onProgress(96, 'Extracting Real-ESRGAN...');
    const tar = await runProcess('tar.exe', ['-xf', tmpZip, '-C', destDir]);
    if (tar.code !== 0) {
      throw new Error(`Extraction failed: ${tar.stderr || tar.stdout}`);
    }
    rmSync(tmpZip, { force: true });
    onProgress(100, 'Real-ESRGAN installed!');
    return { ok: true };
  } catch (err) {
    rmSync(tmpZip, { force: true });
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function downloadAllMissingEngines(
  activeWhisper: WhisperModelId,
  customFfmpegPath: string | undefined,
  installWhisper: (modelId: WhisperModelId, onStep: (stage: string, percent: number) => void) => Promise<void>,
  onProgress: (percent: number, stage: string) => void,
): Promise<{ ok: boolean; installed: string[]; errors: string[] }> {
  const tasks: Array<{ name: string; run: (stepCb: (pct: number, stage: string) => void) => Promise<{ ok: boolean; error?: string }> }> = [];

  if (!resolveFfmpeg(customFfmpegPath)) {
    tasks.push({ name: 'FFmpeg', run: (cb) => downloadFfmpeg(cb) });
  }
  if (!isWhisperInstalled(activeWhisper)) {
    tasks.push({
      name: 'Whisper AI',
      run: async (cb) => {
        try {
          await installWhisper(activeWhisper, (stage, pct) => cb(pct, stage));
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
      },
    });
  }
  if (!resolveRealEsrgan()) {
    tasks.push({ name: 'Real-ESRGAN', run: (cb) => downloadRealEsrgan(cb) });
  }

  if (tasks.length === 0) {
    onProgress(100, 'All offline engines are already installed!');
    return { ok: true, installed: [], errors: [] };
  }

  const installed: string[] = [];
  const errors: string[] = [];

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    const prefix = `[${i + 1}/${tasks.length}]`;
    const basePct = (i / tasks.length) * 100;
    const span = 100 / tasks.length;

    const res = await task.run((pct, stage) => {
      const overall = Math.min(99, Math.round(basePct + (Math.max(0, Math.min(100, pct)) / 100) * span));
      onProgress(overall, `${prefix} ${stage}`);
    });

    if (res.ok) installed.push(task.name);
    else errors.push(`${task.name}: ${res.error || 'Failed'}`);
  }

  onProgress(100, errors.length === 0 ? `Installed: ${installed.join(', ')}` : `Finished with ${errors.length} issue(s)`);
  return { ok: errors.length === 0, installed, errors };
}
