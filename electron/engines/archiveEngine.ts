import { createWriteStream, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import AdmZip from 'adm-zip';
import archiver from 'archiver';
import type { AppSettings, FileItem } from '../../src/shared/types';
import {
  getBaseName,
  getOutputDir,
  makeUniquePath,
  runProcess,
  safeFileSize,
  sumSizes,
} from '../utils';
import type { EngineResult } from './imageEngine';

type ProgressFn = (stage: string, percent: number) => void;

export async function createArchive(
  files: FileItem[],
  format: string,
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const fmt = format.toLowerCase();
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  const outDir = getOutputDir(files[0].path, settings);
  const baseName = files.length === 1 ? getBaseName(files[0].path) : `${getBaseName(files[0].path)}_bundle`;
  const ext = fmt === 'tar.gz' || fmt === 'tgz' ? '.tar.gz' : '.zip';
  const outPath = makeUniquePath(outDir, baseName, ext);

  onProgress(`Packing ${files.length} file(s) into ${ext.toUpperCase()}...`, 40);

  if (ext === '.tar.gz') {
    const res = await runProcess('tar.exe', ['-czf', outPath, '-C', path.dirname(files[0].path), ...files.map((f) => path.basename(f.path))]);
    if (res.code !== 0) throw new Error(`tar.gz creation failed: ${res.stderr}`);
  } else {
    await new Promise<void>((resolve, reject) => {
      const output = createWriteStream(outPath);
      const archive = archiver('zip', { zlib: { level: 9 } });
      output.on('close', () => resolve());
      archive.on('error', reject);
      archive.pipe(output);
      for (const f of files) {
        archive.file(f.path, { name: f.name });
      }
      archive.finalize();
    });
  }

  return {
    outputPaths: [outPath],
    inputTotalBytes,
    outputTotalBytes: safeFileSize(outPath),
    detail: `Created ${path.basename(outPath)} (${files.length} items)`,
  };
}

export async function extractArchive(
  files: FileItem[],
  mode: 'here' | 'folder',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Extracting ${file.name}...`, Math.round((i / files.length) * 90));
    const baseDir = getOutputDir(file.path, settings);
    const destDir = mode === 'folder' ? makeUniquePath(baseDir, getBaseName(file.path), '') : baseDir;
    mkdirSync(destDir, { recursive: true });

    if (file.ext === 'zip') {
      const zip = new AdmZip(file.path);
      zip.extractAllTo(destDir, true);
      outputs.push(destDir);
    } else {
      const res = await runProcess('tar.exe', ['-xf', file.path, '-C', destDir]);
      if (res.code !== 0) throw new Error(`Extraction failed: ${res.stderr || res.stdout}`);
      outputs.push(destDir);
    }
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: 0,
    detail: `Extracted ${files.length} archive(s)`,
  };
}

export async function repackArchive(
  file: FileItem,
  targetFormat: string,
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const tmpDir = path.join(os.tmpdir(), `df_repack_${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });
  try {
    onProgress(`Unpacking ${file.name}...`, 25);
    if (file.ext === 'zip') {
      new AdmZip(file.path).extractAllTo(tmpDir, true);
    } else {
      const res = await runProcess('tar.exe', ['-xf', file.path, '-C', tmpDir]);
      if (res.code !== 0) throw new Error(`Unpack failed: ${res.stderr}`);
    }

    const outDir = getOutputDir(file.path, settings);
    const ext = targetFormat === 'tar.gz' ? '.tar.gz' : '.zip';
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_repacked`, ext);
    onProgress(`Repacking as ${ext.toUpperCase()}...`, 70);

    if (ext === '.tar.gz') {
      const res = await runProcess('tar.exe', ['-czf', outPath, '-C', tmpDir, '.']);
      if (res.code !== 0) throw new Error(`Repack failed: ${res.stderr}`);
    } else {
      await new Promise<void>((resolve, reject) => {
        const output = createWriteStream(outPath);
        const archive = archiver('zip', { zlib: { level: 9 } });
        output.on('close', () => resolve());
        archive.on('error', reject);
        archive.pipe(output);
        archive.directory(tmpDir, false);
        archive.finalize();
      });
    }

    return {
      outputPaths: [outPath],
      inputTotalBytes: safeFileSize(file.path),
      outputTotalBytes: safeFileSize(outPath),
      detail: `Repacked as ${path.basename(outPath)}`,
    };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function peekArchive(
  file: FileItem,
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  onProgress(`Listing contents of ${file.name}...`, 50);
  let entries: string[] = [];
  if (file.ext === 'zip') {
    entries = new AdmZip(file.path).getEntries().map((e) => `${e.isDirectory ? '[DIR] ' : ''}${e.entryName}`);
  } else {
    const res = await runProcess('tar.exe', ['-tf', file.path]);
    if (res.code !== 0) throw new Error(`Cannot read archive: ${res.stderr}`);
    entries = res.stdout.split(/\r?\n/).filter(Boolean);
  }
  const text = entries.join('\n');
  const outDir = getOutputDir(file.path, settings);
  const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_contents`, '.txt');
  writeFileSync(outPath, text, 'utf8');

  return {
    outputPaths: [outPath],
    inputTotalBytes: safeFileSize(file.path),
    outputTotalBytes: safeFileSize(outPath),
    detail: `Found ${entries.length} items inside ${file.name}`,
    textPreview: entries.slice(0, 12).join('\n'),
  };
}
