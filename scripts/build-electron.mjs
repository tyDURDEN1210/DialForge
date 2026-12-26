import esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

const isVerify = process.argv.includes('--verify');
const outDir = path.resolve('dist-electron');
mkdirSync(outDir, { recursive: true });

const externalDeps = [
  'electron',
  'sharp',
  'onnxruntime-node',
  '@huggingface/transformers',
  'tesseract.js',
  'pdfjs-dist',
  'pdfjs-dist/legacy/build/pdf.mjs',
  'adm-zip',
  'archiver',
  'mammoth',
  'turndown',
  'xlsx',
  'docx',
  'pdf-lib',
  'marked',
];

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  sourcemap: true,
  logLevel: 'info',
};

await esbuild.build({
  ...common,
  entryPoints: ['electron/main.ts'],
  outfile: 'dist-electron/main.cjs',
  external: externalDeps,
});

await esbuild.build({
  ...common,
  entryPoints: ['electron/preload.ts'],
  outfile: 'dist-electron/preload.cjs',
  external: ['electron'],
});

if (isVerify) {
  await esbuild.build({
    ...common,
    entryPoints: ['electron/jobRunner.ts'],
    outfile: 'dist-electron/jobRunner.cjs',
    external: externalDeps,
  });
}

// Compile native Win32 hotkey + Explorer/Desktop selection helper
const cscPath = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const wpfDir = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\WPF';
const helperSrc = path.resolve('native/DialForgeHelper.cs');
const helperOut = path.resolve('dist-electron/DialForgeHelper.exe');

if (existsSync(cscPath) && existsSync(helperSrc)) {
  const needsCompile =
    !existsSync(helperOut) || statSync(helperSrc).mtimeMs > statSync(helperOut).mtimeMs;
  if (needsCompile) {
    execFileSync(
      cscPath,
      [
        '/nologo',
        '/optimize+',
        '/target:exe',
        `/out:${helperOut}`,
        `/lib:${wpfDir}`,
        '/r:UIAutomationClient.dll',
        '/r:UIAutomationTypes.dll',
        '/r:WindowsBase.dll',
        '/r:System.Windows.Forms.dll',
        '/r:Microsoft.CSharp.dll',
        helperSrc,
      ],
      { stdio: 'inherit' },
    );
    console.log('Compiled native DialForgeHelper.exe successfully.');
  } else {
    console.log('DialForgeHelper.exe is up to date.');
  }
} else {
  console.warn('WARNING: csc.exe or DialForgeHelper.cs not found; skipped native helper build.');
}

console.log('Built Electron bundles successfully.');
