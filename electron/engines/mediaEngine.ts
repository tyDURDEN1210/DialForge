import path from 'node:path';
import type { AppSettings, FileItem } from '../../src/shared/types';
import {
  getBaseName,
  getOutputDir,
  makeUniquePath,
  probeDurationSeconds,
  resolveFfmpeg,
  runProcess,
  safeFileSize,
  sumSizes,
} from '../utils';
import type { EngineResult } from './imageEngine';

type ProgressFn = (stage: string, percent: number) => void;

function parseFfmpegTimeSeconds(stderrChunk: string): number | null {
  const m = stderrChunk.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return null;
  return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
}

async function runFfmpegWithProgress(
  ffmpeg: string,
  args: string[],
  durationSec: number,
  label: string,
  onProgress: ProgressFn,
  basePct = 0,
  spanPct = 100,
): Promise<void> {
  const res = await runProcess(ffmpeg, ['-y', ...args], {
    onStderr: (chunk) => {
      if (durationSec > 0) {
        const t = parseFfmpegTimeSeconds(chunk);
        if (t !== null) {
          const frac = Math.max(0, Math.min(1, t / durationSec));
          onProgress(label, Math.round(basePct + frac * spanPct));
        }
      }
    },
  });
  if (res.code !== 0) {
    throw new Error(`FFmpeg error: ${res.stderr.slice(-360)}`);
  }
}

function getFfmpegOrThrow(settings: AppSettings): string {
  const bin = resolveFfmpeg(settings.ffmpegPath);
  if (!bin) throw new Error('FFmpeg not found. Install FFmpeg or set its path in Settings.');
  return bin;
}

export async function convertAudio(
  files: FileItem[],
  format: string,
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const ffmpeg = getFfmpegOrThrow(settings);
  const fmt = format.toLowerCase();
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  const codecArgs: Record<string, string[]> = {
    mp3: ['-c:a', 'libmp3lame', '-b:a', '192k'],
    wav: ['-c:a', 'pcm_s16le'],
    flac: ['-c:a', 'flac'],
    m4a: ['-c:a', 'aac', '-b:a', '192k'],
    ogg: ['-c:a', 'libvorbis', '-q:a', '5'],
    opus: ['-c:a', 'libopus', '-b:a', '128k'],
  };

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const dur = await probeDurationSeconds(file.path, settings.ffmpegPath);
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, getBaseName(file.path), `.${fmt}`);
    onProgress(`Converting ${file.name} → ${fmt.toUpperCase()}`, Math.round((i / files.length) * 95));
    await runFfmpegWithProgress(
      ffmpeg,
      ['-i', file.path, '-vn', ...(codecArgs[fmt] || []), outPath],
      dur,
      `Converting ${file.name}`,
      onProgress,
      (i / files.length) * 95,
      95 / files.length,
    );
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Converted ${outputs.length} audio file(s) to ${fmt.toUpperCase()}`,
  };
}

export async function compressAudio(
  files: FileItem[],
  preset: '128k' | '64k_voice',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const ffmpeg = getFfmpegOrThrow(settings);
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const dur = await probeDurationSeconds(file.path, settings.ffmpegPath);
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(
      outDir,
      `${getBaseName(file.path)}_${preset === '64k_voice' ? 'voice' : '128k'}`,
      '.mp3',
    );
    const args =
      preset === '64k_voice'
        ? ['-i', file.path, '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '64k', outPath]
        : ['-i', file.path, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', outPath];

    await runFfmpegWithProgress(ffmpeg, args, dur, `Compressing ${file.name}`, onProgress, (i / files.length) * 95, 95 / files.length);
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Compressed ${outputs.length} audio file(s) (${preset === '64k_voice' ? '64 kbps voice' : '128 kbps'})`,
  };
}

export async function normalizeAudio(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const ffmpeg = getFfmpegOrThrow(settings);
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const dur = await probeDurationSeconds(file.path, settings.ffmpegPath);
    const outDir = getOutputDir(file.path, settings);
    const outExt = ['mp3', 'wav', 'flac', 'm4a', 'ogg'].includes(file.ext) ? `.${file.ext}` : '.mp3';
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_norm`, outExt);
    await runFfmpegWithProgress(
      ffmpeg,
      ['-i', file.path, '-vn', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', outPath],
      dur,
      `Normalizing ${file.name}`,
      onProgress,
      (i / files.length) * 95,
      95 / files.length,
    );
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Normalized loudness on ${outputs.length} track(s)`,
  };
}

export async function trimSilenceAudio(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const ffmpeg = getFfmpegOrThrow(settings);
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  const filter =
    'silenceremove=start_periods=1:start_silence=0.15:start_threshold=-42dB:detection=peak,areverse,silenceremove=start_periods=1:start_silence=0.15:start_threshold=-42dB:detection=peak,areverse';

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const dur = await probeDurationSeconds(file.path, settings.ffmpegPath);
    const outDir = getOutputDir(file.path, settings);
    const outExt = ['mp3', 'wav', 'flac', 'm4a', 'ogg'].includes(file.ext) ? `.${file.ext}` : '.wav';
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_trimmed`, outExt);
    await runFfmpegWithProgress(
      ffmpeg,
      ['-i', file.path, '-vn', '-af', filter, outPath],
      dur,
      `Trimming silence from ${file.name}`,
      onProgress,
      (i / files.length) * 95,
      95 / files.length,
    );
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Trimmed leading/trailing silence from ${outputs.length} track(s)`,
  };
}

export async function mergeAudio(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const ffmpeg = getFfmpegOrThrow(settings);
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  const outDir = getOutputDir(files[0].path, settings);
  const outPath = makeUniquePath(outDir, `${getBaseName(files[0].path)}_merged`, '.mp3');

  const inputArgs: string[] = [];
  const filterParts: string[] = [];
  files.forEach((f, idx) => {
    inputArgs.push('-i', f.path);
    filterParts.push(`[${idx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a${idx}]`);
  });
  const concatInputs = files.map((_, i) => `[a${i}]`).join('');
  const filter = `${filterParts.join(';')};${concatInputs}concat=n=${files.length}:v=0:a=1[outa]`;

  onProgress(`Merging ${files.length} audio tracks...`, 35);
  await runFfmpegWithProgress(
    ffmpeg,
    [...inputArgs, '-filter_complex', filter, '-map', '[outa]', '-c:a', 'libmp3lame', '-b:a', '192k', outPath],
    0,
    'Merging audio...',
    onProgress,
  );

  return {
    outputPaths: [outPath],
    inputTotalBytes,
    outputTotalBytes: safeFileSize(outPath),
    detail: `Merged ${files.length} tracks into ${path.basename(outPath)}`,
  };
}

export async function convertVideo(
  files: FileItem[],
  format: string,
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const ffmpeg = getFfmpegOrThrow(settings);
  const fmt = format.toLowerCase();
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  const codecMap: Record<string, string[]> = {
    mp4: ['-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart'],
    mov: ['-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k'],
    mkv: ['-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-c:a', 'aac', '-b:a', '128k'],
    webm: ['-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-deadline', 'good', '-cpu-used', '4', '-c:a', 'libopus', '-b:a', '128k'],
  };

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const dur = await probeDurationSeconds(file.path, settings.ffmpegPath);
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, getBaseName(file.path), `.${fmt}`);
    await runFfmpegWithProgress(
      ffmpeg,
      ['-i', file.path, ...(codecMap[fmt] || codecMap.mp4), outPath],
      dur,
      `Converting ${file.name} → ${fmt.toUpperCase()}`,
      onProgress,
      (i / files.length) * 95,
      95 / files.length,
    );
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Converted ${outputs.length} video(s) to ${fmt.toUpperCase()}`,
  };
}

export async function compressVideo(
  files: FileItem[],
  preset: '10mb' | 'balanced' | 'hq',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const ffmpeg = getFfmpegOrThrow(settings);
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const dur = await probeDurationSeconds(file.path, settings.ffmpegPath);
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_${preset}`, '.mp4');

    let args: string[];
    if (preset === '10mb' && dur > 0) {
      const targetVideoKbps = Math.max(180, Math.floor((9.1 * 8192) / dur - 96));
      args = [
        '-i', file.path,
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-b:v', `${targetVideoKbps}k`,
        '-maxrate', `${Math.round(targetVideoKbps * 1.25)}k`,
        '-bufsize', `${targetVideoKbps * 2}k`,
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '96k',
        '-movflags', '+faststart',
        outPath,
      ];
    } else {
      const crf = preset === 'hq' ? '18' : preset === '10mb' ? '30' : '25';
      args = [
        '-i', file.path,
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', crf,
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', preset === 'hq' ? '160k' : '112k',
        '-movflags', '+faststart',
        outPath,
      ];
    }

    await runFfmpegWithProgress(
      ffmpeg,
      args,
      dur,
      `Compressing ${file.name} (${preset})`,
      onProgress,
      (i / files.length) * 95,
      95 / files.length,
    );
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Compressed ${outputs.length} video(s) (${preset})`,
  };
}

export async function extractAudioFromVideo(
  files: FileItem[],
  format: string,
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  return convertAudio(files, format, settings, onProgress);
}

export async function videoToGif(
  files: FileItem[],
  preset: 'smooth' | 'small',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const ffmpeg = getFfmpegOrThrow(settings);
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  const fps = preset === 'smooth' ? 15 : 10;
  const width = preset === 'smooth' ? 480 : 360;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const dur = await probeDurationSeconds(file.path, settings.ffmpegPath);
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_${preset}`, '.gif');
    const filter = `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer`;

    await runFfmpegWithProgress(
      ffmpeg,
      ['-i', file.path, '-vf', filter, '-loop', '0', outPath],
      dur,
      `Rendering GIF from ${file.name}`,
      onProgress,
      (i / files.length) * 95,
      95 / files.length,
    );
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Created ${outputs.length} palette-optimized GIF(s)`,
  };
}

export async function muteVideo(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const ffmpeg = getFfmpegOrThrow(settings);
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_muted`, `.${file.ext || 'mp4'}`);
    onProgress(`Muting ${file.name}...`, Math.round((i / files.length) * 95));
    await runFfmpegWithProgress(ffmpeg, ['-i', file.path, '-c:v', 'copy', '-an', outPath], 0, `Muting ${file.name}`, onProgress);
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Removed audio track from ${outputs.length} video(s)`,
  };
}

export async function mergeVideos(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const ffmpeg = getFfmpegOrThrow(settings);
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  const outDir = getOutputDir(files[0].path, settings);
  const outPath = makeUniquePath(outDir, `${getBaseName(files[0].path)}_merged`, '.mp4');

  const inputArgs: string[] = [];
  const normParts: string[] = [];
  const concatPairs: string[] = [];
  files.forEach((f, idx) => {
    inputArgs.push('-i', f.path);
    normParts.push(`[${idx}:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p[v${idx}]`);
    concatPairs.push(`[v${idx}]`);
  });

  // Video-only concat fallback works even if clips lack audio tracks
  const filter = `${normParts.join(';')};${concatPairs.join('')}concat=n=${files.length}:v=1:a=0[outv]`;
  onProgress(`Merging ${files.length} videos...`, 35);
  await runFfmpegWithProgress(
    ffmpeg,
    [...inputArgs, '-filter_complex', filter, '-map', '[outv]', '-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-movflags', '+faststart', outPath],
    0,
    'Merging videos...',
    onProgress,
  );

  return {
    outputPaths: [outPath],
    inputTotalBytes,
    outputTotalBytes: safeFileSize(outPath),
    detail: `Merged ${files.length} video clips`,
  };
}
