import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import type { ModelStatus, WhisperModelId } from '../src/shared/types';
import { getEnginesDir, getModelsDir, resolveFfmpeg, resolveMagick, resolveRealEsrgan, runProcess } from './utils';

const REALESRGAN_URL =
  'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesrgan-ncnn-vulkan-20220424-windows.zip';

const WHISPER_META: Array<{ id: WhisperModelId; label: string; sizeLabel: string }> = [
  { id: 'onnx-community/whisper-tiny.en', label: 'Tiny English', sizeLabel: '~40 MB' },
  { id: 'onnx-community/whisper-tiny', label: 'Tiny Multi', sizeLabel: '~45 MB' },
  { id: 'onnx-community/whisper-base', label: 'Base', sizeLabel: '~85 MB' },
  { id: 'onnx-community/whisper-small', label: 'Small', sizeLabel: '~250 MB' },
];

function isWhisperInstalled(modelId: WhisperModelId): boolean {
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
  redirectsLeft = 5,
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
        if (total > 0) onProgress(Math.min(95, (received / total) * 95));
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

export async function downloadRealEsrgan(
  onProgress: (percent: number, stage: string) => void,
): Promise<{ ok: boolean; error?: string }> {
  const destDir = path.join(getEnginesDir(), 'realesrgan');
  const tmpZip = path.join(getEnginesDir(), 'realesrgan-win.zip');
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
