import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import type { AppSettings, FileItem } from '../../src/shared/types';
import {
  getBaseName,
  getOutputDir,
  makeUniquePath,
  resolveFfmpeg,
  resolveMagick,
  resolveRealEsrgan,
  runProcess,
  safeFileSize,
  sumSizes,
} from '../utils';

export interface EngineResult {
  outputPaths: string[];
  inputTotalBytes: number;
  outputTotalBytes: number;
  detail: string;
  textPreview?: string;
}

type ProgressFn = (stage: string, percent: number) => void;

async function readImageToBufferWithFallback(inputPath: string): Promise<Buffer> {
  try {
    return await sharp(inputPath).toBuffer();
  } catch {
    const magick = resolveMagick();
    if (!magick) throw new Error(`Cannot decode ${path.basename(inputPath)} (install ImageMagick for HEIC/exotic formats)`);
    const tmp = path.join(os.tmpdir(), `df_img_${Date.now()}_${Math.random().toString(36).slice(2)}.png`);
    const res = await runProcess(magick, [inputPath, tmp]);
    if (res.code !== 0) throw new Error(`ImageMagick decode failed: ${res.stderr}`);
    const buf = readFileSync(tmp);
    rmSync(tmp, { force: true });
    return buf;
  }
}

export async function convertImages(
  files: FileItem[],
  format: string,
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const target = format.toLowerCase();
  if (target === 'pdf' && files.length > 1) {
    return mergeImagesToPdf(files, settings, onProgress);
  }

  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Converting ${file.name} → ${target.toUpperCase()}`, Math.round((i / files.length) * 95));
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, getBaseName(file.path), `.${target}`);

    if (target === 'pdf') {
      const merged = await mergeImagesToPdf([file], settings, () => {});
      outputs.push(...merged.outputPaths);
      continue;
    }

    if (target === 'ico') {
      const magick = resolveMagick();
      if (magick) {
        const res = await runProcess(magick, [
          file.path,
          '-define',
          'icon:auto-resize=256,128,64,48,32,16',
          outPath,
        ]);
        if (res.code !== 0) throw new Error(`ICO conversion failed: ${res.stderr}`);
        outputs.push(outPath);
        continue;
      }
      // Fallback: resize to 256x256 PNG wrapped into simple ICO header
      const pngBuf = await sharp(await readImageToBufferWithFallback(file.path))
        .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
      const header = Buffer.alloc(22);
      header.writeUInt16LE(0, 0);
      header.writeUInt16LE(1, 2);
      header.writeUInt16LE(1, 4);
      header.writeUInt8(0, 6); // 256px
      header.writeUInt8(0, 7);
      header.writeUInt8(0, 8);
      header.writeUInt8(0, 9);
      header.writeUInt16LE(1, 10);
      header.writeUInt16LE(32, 12);
      header.writeUInt32LE(pngBuf.length, 14);
      header.writeUInt32LE(22, 18);
      writeFileSync(outPath, Buffer.concat([header, pngBuf]));
      outputs.push(outPath);
      continue;
    }

    const buf = await readImageToBufferWithFallback(file.path);
    const pipe = sharp(buf).rotate();
    if (target === 'jpg' || target === 'jpeg') {
      await pipe.flatten({ background: '#ffffff' }).jpeg({ quality: 92, mozjpeg: true }).toFile(outPath);
    } else if (target === 'png') {
      await pipe.png({ compressionLevel: 9 }).toFile(outPath);
    } else if (target === 'webp') {
      await pipe.webp({ quality: 88, effort: 4 }).toFile(outPath);
    } else if (target === 'avif') {
      await pipe.avif({ quality: 75, effort: 4 }).toFile(outPath);
    } else {
      await pipe.toFile(outPath);
    }
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Converted ${outputs.length} image(s) to ${target.toUpperCase()}`,
  };
}

export async function compressImages(
  files: FileItem[],
  preset: 'light' | 'balanced' | 'tiny',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const qualMap = {
    light: { jpg: 86, webp: 82, avif: 70, pngQ: 88, pngColors: 256 },
    balanced: { jpg: 70, webp: 66, avif: 52, pngQ: 72, pngColors: 192 },
    tiny: { jpg: 48, webp: 44, avif: 36, pngQ: 50, pngColors: 96 },
  };
  const q = qualMap[preset] || qualMap.balanced;
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Compressing ${file.name} (${preset})`, Math.round((i / files.length) * 95));
    const outDir = getOutputDir(file.path, settings);
    const ext = file.ext === 'jpeg' ? 'jpg' : file.ext;
    const targetExt = ['jpg', 'png', 'webp', 'avif'].includes(ext) ? ext : 'jpg';
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_compressed`, `.${targetExt}`);

    const origSize = safeFileSize(file.path);
    const buf = await readImageToBufferWithFallback(file.path);
    const base = sharp(buf).rotate();

    let outBuf: Buffer;
    if (targetExt === 'jpg') {
      outBuf = await base.flatten({ background: '#ffffff' }).jpeg({ quality: q.jpg, mozjpeg: true }).toBuffer();
    } else if (targetExt === 'png') {
      outBuf = await base
        .png({ compressionLevel: 9, palette: true, quality: q.pngQ, colours: q.pngColors, effort: 8 })
        .toBuffer();
    } else if (targetExt === 'webp') {
      outBuf = await base.webp({ quality: q.webp, effort: 5 }).toBuffer();
    } else {
      outBuf = await base.avif({ quality: q.avif, effort: 5 }).toBuffer();
    }

    // Never output a larger file if already ultra-optimized and same format
    if (outBuf.length >= origSize && targetExt === ext) {
      copyFileSync(file.path, outPath);
    } else {
      writeFileSync(outPath, outBuf);
    }
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Compressed ${outputs.length} image(s) (${preset})`,
  };
}

export async function upscaleImages(
  files: FileItem[],
  mode: '2x_ai' | '4x_ai' | '2x_crisp',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const scale = mode === '4x_ai' ? 4 : 2;
  const esrgan = mode === '2x_crisp' ? null : resolveRealEsrgan();
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  let usedFallback = false;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const suffix = mode === '2x_crisp' ? '2x_crisp' : `${scale}x`;
    onProgress(`Upscaling ${file.name} (${suffix})`, Math.round((i / files.length) * 90));
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_${suffix}`, '.png');

    if (esrgan) {
      const res = await runProcess(esrgan, [
        '-i',
        file.path,
        '-o',
        outPath,
        '-s',
        String(scale),
        '-n',
        'realesrgan-x4plus',
      ]);
      if (res.code === 0 && safeFileSize(outPath) > 0) {
        outputs.push(outPath);
        continue;
      }
    }

    if (mode !== '2x_crisp') usedFallback = true;
    const buf = await readImageToBufferWithFallback(file.path);
    const meta = await sharp(buf).metadata();
    const w = Math.max(1, (meta.width || 100) * scale);
    const h = Math.max(1, (meta.height || 100) * scale);

    if (mode === '2x_crisp') {
      await sharp(buf).rotate().resize(w, h, { kernel: sharp.kernel.nearest }).png({ compressionLevel: 9 }).toFile(outPath);
    } else {
      await sharp(buf)
        .rotate()
        .resize(w, h, { kernel: sharp.kernel.lanczos3 })
        .sharpen({ sigma: scale === 4 ? 1.35 : 1.0, m1: 0.8, m2: 1.8 })
        .png({ compressionLevel: 8 })
        .toFile(outPath);
    }
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: usedFallback
      ? `Upscaled ${outputs.length} image(s) ${scale}× (Lanczos+Sharpen — install Real-ESRGAN in Settings for GPU AI)`
      : `AI Upscaled ${outputs.length} image(s) ${scale}×${esrgan ? ' via Real-ESRGAN' : ' (Crisp Pixel)'}`,
  };
}

export async function resizeImages(
  files: FileItem[],
  preset: '50pct' | '1080p' | 'square',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Resizing ${file.name} (${preset})`, Math.round((i / files.length) * 95));
    const outDir = getOutputDir(file.path, settings);
    const ext = ['png', 'jpg', 'jpeg', 'webp', 'avif'].includes(file.ext) ? file.ext : 'png';
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_${preset}`, `.${ext}`);
    const buf = await readImageToBufferWithFallback(file.path);
    const meta = await sharp(buf).metadata();
    const origW = meta.width || 800;
    const origH = meta.height || 800;

    let pipe = sharp(buf).rotate();
    if (preset === '50pct') {
      pipe = pipe.resize(Math.max(1, Math.round(origW * 0.5)), Math.max(1, Math.round(origH * 0.5)));
    } else if (preset === '1080p') {
      pipe = pipe.resize(1920, 1080, { fit: 'inside', withoutEnlargement: true });
    } else {
      const side = Math.min(origW, origH, 1080);
      pipe = pipe.resize(side, side, { fit: 'cover', position: 'centre' });
    }
    await pipe.toFile(outPath);
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Resized ${outputs.length} image(s) (${preset})`,
  };
}

export async function stripExifImages(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Stripping EXIF from ${file.name}`, Math.round((i / files.length) * 95));
    const outDir = getOutputDir(file.path, settings);
    const ext = file.ext === 'jpeg' ? 'jpg' : file.ext;
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_clean`, `.${ext || 'png'}`);
    const buf = await readImageToBufferWithFallback(file.path);
    // Sharp strips EXIF/IPTC/XMP by default when withMetadata() is NOT called
    await sharp(buf).rotate().toFile(outPath);
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Stripped EXIF, GPS & metadata from ${outputs.length} image(s)`,
  };
}

export async function ocrImages(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const { createWorker } = await import('tesseract.js');
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  let preview = '';

  onProgress('Initializing offline OCR engine...', 15);
  const worker = await createWorker('eng');
  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      onProgress(`Reading text from ${file.name}...`, 20 + Math.round((i / files.length) * 75));
      const { data } = await worker.recognize(file.path);
      const text = (data.text || '').trim();
      const outDir = getOutputDir(file.path, settings);
      const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_ocr`, '.txt');
      writeFileSync(outPath, text, 'utf8');
      outputs.push(outPath);
      if (!preview) preview = text;
    }
  } finally {
    await worker.terminate();
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Extracted text from ${outputs.length} image(s)`,
    textPreview: preview,
  };
}

export async function mergeImagesToPdf(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const pdf = await PDFDocument.create();
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Adding page ${i + 1}/${files.length}: ${file.name}`, Math.round((i / files.length) * 90));
    const raw = await readImageToBufferWithFallback(file.path);
    const pngBuf = await sharp(raw).rotate().png().toBuffer();
    const img = await pdf.embedPng(pngBuf);
    const page = pdf.addPage([img.width, img.height]);
    page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  }

  const outDir = getOutputDir(files[0].path, settings);
  const baseName = files.length === 1 ? getBaseName(files[0].path) : `${getBaseName(files[0].path)}_merged`;
  const outPath = makeUniquePath(outDir, baseName, '.pdf');
  const pdfBytes = await pdf.save();
  writeFileSync(outPath, pdfBytes);

  return {
    outputPaths: [outPath],
    inputTotalBytes,
    outputTotalBytes: pdfBytes.length,
    detail: `Created ${files.length}-page PDF`,
  };
}

export async function combineImages(
  files: FileItem[],
  mode: 'gif' | 'strip',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  const outDir = getOutputDir(files[0].path, settings);

  if (mode === 'strip') {
    onProgress('Stitching vertical long image...', 40);
    const buffers: Array<{ buf: Buffer; w: number; h: number }> = [];
    let maxW = 0;
    for (const f of files) {
      const raw = await readImageToBufferWithFallback(f.path);
      const norm = await sharp(raw).rotate().png().toBuffer();
      const meta = await sharp(norm).metadata();
      const w = meta.width || 800;
      const h = meta.height || 600;
      maxW = Math.max(maxW, w);
      buffers.push({ buf: norm, w, h });
    }
    const resized: Array<{ input: Buffer; top: number; left: number }> = [];
    let cursorY = 0;
    for (const item of buffers) {
      const scaleH = Math.max(1, Math.round(item.h * (maxW / item.w)));
      const b = await sharp(item.buf).resize(maxW, scaleH).toBuffer();
      resized.push({ input: b, top: cursorY, left: 0 });
      cursorY += scaleH;
    }
    const outPath = makeUniquePath(outDir, `${getBaseName(files[0].path)}_strip`, '.png');
    await sharp({
      create: { width: maxW, height: Math.max(1, cursorY), channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
    })
      .composite(resized)
      .png({ compressionLevel: 8 })
      .toFile(outPath);

    return {
      outputPaths: [outPath],
      inputTotalBytes,
      outputTotalBytes: safeFileSize(outPath),
      detail: `Stitched ${files.length} images vertically`,
    };
  }

  // Animated GIF via ImageMagick or FFmpeg fallback
  onProgress('Building animated GIF...', 45);
  const outPath = makeUniquePath(outDir, `${getBaseName(files[0].path)}_anim`, '.gif');
  const magick = resolveMagick();
  if (magick) {
    const res = await runProcess(magick, ['-delay', '65', '-loop', '0', ...files.map((f) => f.path), outPath]);
    if (res.code === 0) {
      return {
        outputPaths: [outPath],
        inputTotalBytes,
        outputTotalBytes: safeFileSize(outPath),
        detail: `Created animated GIF from ${files.length} images`,
      };
    }
  }

  const ffmpeg = resolveFfmpeg(settings.ffmpegPath);
  if (!ffmpeg) throw new Error('Install ImageMagick or FFmpeg to create animated GIFs.');
  // Normalize frames into temp folder
  const tmpDir = path.join(os.tmpdir(), `df_gif_${Date.now()}`);
  const { mkdirSync } = require('node:fs');
  mkdirSync(tmpDir, { recursive: true });
  try {
    for (let i = 0; i < files.length; i++) {
      const raw = await readImageToBufferWithFallback(files[i].path);
      const frame = path.join(tmpDir, `frame_${String(i).padStart(3, '0')}.png`);
      await sharp(raw).rotate().resize(640, 640, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 1 } }).png().toFile(frame);
    }
    const res = await runProcess(ffmpeg, [
      '-y',
      '-framerate',
      '1.5',
      '-i',
      path.join(tmpDir, 'frame_%03d.png'),
      outPath,
    ]);
    if (res.code !== 0) throw new Error(`FFmpeg GIF failed: ${res.stderr}`);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  return {
    outputPaths: [outPath],
    inputTotalBytes,
    outputTotalBytes: safeFileSize(outPath),
    detail: `Created animated GIF from ${files.length} images`,
  };
}
