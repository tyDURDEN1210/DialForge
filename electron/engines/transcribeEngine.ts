import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AppSettings, FileItem, WhisperModelId } from '../../src/shared/types';
import {
  getBaseName,
  getModelsDir,
  getOutputDir,
  makeUniquePath,
  resolveFfmpeg,
  sumSizes,
} from '../utils';
import type { EngineResult } from './imageEngine';

type ProgressFn = (stage: string, percent: number) => void;

interface AsrChunk {
  text: string;
  timestamp: [number, number | null];
}

interface AsrOutput {
  text?: string;
  chunks?: AsrChunk[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pipelineCache = new Map<string, any>();

function formatSrtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatMdTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function decodeToFloat32Pcm(ffmpegBin: string, inputPath: string): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      ffmpegBin,
      ['-i', inputPath, '-vn', '-ar', '16000', '-ac', '1', '-f', 'f32le', 'pipe:1'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const chunks: Buffer[] = [];
    let errText = '';
    child.stdout.on('data', (d: Buffer) => chunks.push(d));
    child.stderr.on('data', (d: Buffer) => {
      errText += d.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Audio decode failed: ${errText.slice(-300)}`));
        return;
      }
      const raw = Buffer.concat(chunks);
      const byteLen = raw.length - (raw.length % 4);
      const out = new Float32Array(byteLen / 4);
      for (let i = 0; i < out.length; i++) {
        out[i] = raw.readFloatLE(i * 4);
      }
      resolve(out);
    });
  });
}

export async function getWhisperPipeline(
  modelId: WhisperModelId,
  onProgress?: (stage: string, percent: number) => void,
) {
  if (pipelineCache.has(modelId)) return pipelineCache.get(modelId);
  const transformers = await import('@huggingface/transformers');
  transformers.env.cacheDir = getModelsDir();
  transformers.env.allowLocalModels = true;
  transformers.env.allowRemoteModels = true;

  onProgress?.(`Loading ${modelId.split('/').pop()} (first run downloads model)...`, 12);
  const pipe = await transformers.pipeline('automatic-speech-recognition', modelId, {
    dtype: 'q8',
    progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
      if (typeof info?.progress === 'number') {
        const pct = Math.max(5, Math.min(55, 5 + info.progress * 0.5));
        onProgress?.(`Downloading ${info.file || 'model'}... ${Math.round(info.progress)}%`, Math.round(pct));
      }
    },
  });
  pipelineCache.set(modelId, pipe);
  return pipe;
}

export async function transcribeMediaFiles(
  files: FileItem[],
  format: 'txt' | 'srt' | 'md',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const ffmpeg = resolveFfmpeg(settings.ffmpegPath);
  if (!ffmpeg) throw new Error('FFmpeg is required to decode audio/video for transcription.');

  const modelId = settings.whisperModel || 'onnx-community/whisper-tiny.en';
  const asr = await getWhisperPipeline(modelId, onProgress);

  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  let preview = '';

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Decoding ${file.name} to 16 kHz audio...`, 58 + Math.round((i / files.length) * 15));
    const pcm = await decodeToFloat32Pcm(ffmpeg, file.path);

    if (pcm.length < 1600) {
      throw new Error(`${file.name} contains no decodable audio samples.`);
    }

    onProgress(`Transcribing ${file.name} offline...`, 72 + Math.round((i / files.length) * 20));
    const result: AsrOutput = await asr(pcm, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
    });

    const fullText = (result.text || '').trim();
    const chunks: AsrChunk[] = Array.isArray(result.chunks) && result.chunks.length > 0
      ? result.chunks
      : [{ text: fullText, timestamp: [0, Math.max(1, pcm.length / 16000)] }];

    const outDir = getOutputDir(file.path, settings);
    let content = '';
    let outPath = '';

    if (format === 'srt') {
      outPath = makeUniquePath(outDir, getBaseName(file.path), '.srt');
      content = chunks
        .map((ch, idx) => {
          const start = ch.timestamp?.[0] ?? idx * 4;
          const end = ch.timestamp?.[1] ?? start + 4;
          return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${(ch.text || '').trim()}`;
        })
        .join('\n\n')
        .trim() + '\n';
    } else if (format === 'md') {
      outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_transcript`, '.md');
      const durSec = Math.round(pcm.length / 16000);
      const header = `# Transcript — ${file.name}\n\n- **Model:** \`${modelId}\`\n- **Duration:** ${formatMdTime(durSec)}\n\n---\n\n`;
      const body = chunks
        .map((ch) => {
          const t = formatMdTime(ch.timestamp?.[0] ?? 0);
          return `**[${t}]** ${(ch.text || '').trim()}`;
        })
        .join('\n\n');
      content = `${header}${body}\n`;
    } else {
      outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_transcript`, '.txt');
      content = fullText || '(No speech detected)';
    }

    writeFileSync(outPath, content, 'utf8');
    outputs.push(outPath);
    if (!preview) preview = fullText || content.slice(0, 280);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Transcribed ${outputs.length} file(s) → .${format.toUpperCase()} (${path.basename(outputs[0])})`,
    textPreview: preview,
  };
}
