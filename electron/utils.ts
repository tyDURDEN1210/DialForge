import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import type { AppSettings, FileItem } from '../src/shared/types';
import { buildFileItem } from '../src/shared/dialResolver';

export function getAppDataRoot(): string {
  const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const root = path.join(base, 'DialForge');
  mkdirSync(root, { recursive: true });
  return root;
}

export function getModelsDir(): string {
  const dir = path.join(getAppDataRoot(), 'models');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function findExecutableOnPath(exeName: string): string | null {
  try {
    const out = execFileSync('where.exe', [exeName], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const first = out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find((s) => s && existsSync(s));
    return first || null;
  } catch {
    return null;
  }
}

function findFileRecursive(rootDir: string, targetName: string, maxDepth = 3): string | null {
  if (!existsSync(rootDir) || maxDepth < 0) return null;
  const lower = targetName.toLowerCase();
  try {
    const entries = readdirSync(rootDir, { withFileTypes: true });
    for (const e of entries) {
      if (e.isFile() && e.name.toLowerCase() === lower) {
        return path.join(rootDir, e.name);
      }
    }
    if (maxDepth > 0) {
      for (const e of entries) {
        if (e.isDirectory()) {
          const found = findFileRecursive(path.join(rootDir, e.name), targetName, maxDepth - 1);
          if (found) return found;
        }
      }
    }
  } catch {
    // ignore inaccessible dirs
  }
  return null;
}

export function resolveFfmpeg(customPath?: string): string | null {
  if (customPath && existsSync(customPath)) return customPath;

  // Check managed app-data FFmpeg first (zero pre-install required)
  try {
    const managedRoot = path.join(getEnginesDir(false), 'ffmpeg');
    const direct = path.join(managedRoot, 'bin', 'ffmpeg.exe');
    if (existsSync(direct)) return direct;
    const found = findFileRecursive(managedRoot, 'ffmpeg.exe', 3);
    if (found) return found;
  } catch {
    // ignore
  }

  const onPath = findExecutableOnPath('ffmpeg');
  if (onPath) return onPath;

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const wingetPkgRoot = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
  if (existsSync(wingetPkgRoot)) {
    try {
      for (const entry of readdirSync(wingetPkgRoot)) {
        if (/ffmpeg/i.test(entry)) {
          const pkgDir = path.join(wingetPkgRoot, entry);
          for (const sub of readdirSync(pkgDir)) {
            const candidate = path.join(pkgDir, sub, 'bin', 'ffmpeg.exe');
            if (existsSync(candidate)) return candidate;
          }
        }
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export function resolveFfprobe(customFfmpegPath?: string): string | null {
  const ffmpeg = resolveFfmpeg(customFfmpegPath);
  if (ffmpeg) {
    const sibling = path.join(path.dirname(ffmpeg), 'ffprobe.exe');
    if (existsSync(sibling)) return sibling;
  }
  return findExecutableOnPath('ffprobe');
}

export function resolveMagick(): string | null {
  const onPath = findExecutableOnPath('magick');
  if (onPath) return onPath;
  const candidates = [
    'C:\\Program Files\\ImageMagick-7.1.2-Q16-HDRI\\magick.exe',
    'C:\\Program Files\\ImageMagick-7.1.1-Q16-HDRI\\magick.exe',
    'C:\\Program Files\\ImageMagick-7.1.0-Q16-HDRI\\magick.exe',
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

export function getEnginesDir(create = true): string {
  const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const dir = path.join(base, 'DialForge', 'engines');
  if (create) mkdirSync(dir, { recursive: true });
  return dir;
}

export function resolveRealEsrgan(): string | null {
  try {
    const candidate = path.join(getEnginesDir(false), 'realesrgan', 'realesrgan-ncnn-vulkan.exe');
    if (existsSync(candidate)) return candidate;
  } catch {
    // ignore
  }
  return findExecutableOnPath('realesrgan-ncnn-vulkan');
}

export function getOutputDir(inputPath: string, settings: Pick<AppSettings, 'outputMode' | 'subfolderName'>): string {
  const baseDir = path.dirname(inputPath);
  if (settings.outputMode === 'converted_subfolder') {
    const sub = path.join(baseDir, settings.subfolderName || 'Converted');
    mkdirSync(sub, { recursive: true });
    return sub;
  }
  mkdirSync(baseDir, { recursive: true });
  return baseDir;
}

export function makeUniquePath(dir: string, baseName: string, extWithDot: string): string {
  const cleanExt = extWithDot ? (extWithDot.startsWith('.') ? extWithDot : `.${extWithDot}`) : '';
  const safeBase = baseName.replace(/[<>:"/\\|?*]/g, '_').trim() || 'output';
  let candidate = path.join(dir, `${safeBase}${cleanExt}`);
  let counter = 2;
  while (existsSync(candidate)) {
    candidate = path.join(dir, `${safeBase} (${counter})${cleanExt}`);
    counter++;
  }
  return candidate;
}

export function getBaseName(filePath: string): string {
  const parsed = path.parse(filePath);
  return parsed.name;
}

export function safeFileSize(filePath: string): number {
  try {
    return statSync(filePath).size;
  } catch {
    return 0;
  }
}

export function sumSizes(paths: string[]): number {
  return paths.reduce((acc, p) => acc + safeFileSize(p), 0);
}

export function inspectFilePaths(paths: string[]): FileItem[] {
  const items: FileItem[] = [];
  for (const p of paths) {
    try {
      if (!p || !existsSync(p)) continue;
      const st = statSync(p);
      if (st.isDirectory()) continue;
      items.push(buildFileItem(p, st.size));
    } catch {
      // skip inaccessible
    }
  }
  return items;
}

export function runProcess(
  bin: string,
  args: string[],
  options?: { onStderr?: (chunk: string) => void; cwd?: string },
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: options?.cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      const s = d.toString();
      stderr += s;
      options?.onStderr?.(s);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

export async function probeDurationSeconds(filePath: string, customFfmpegPath?: string): Promise<number> {
  const ffprobe = resolveFfprobe(customFfmpegPath);
  if (!ffprobe) return 0;
  const res = await runProcess(ffprobe, [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    filePath,
  ]);
  const val = parseFloat(res.stdout.trim());
  return Number.isFinite(val) && val > 0 ? val : 0;
}
