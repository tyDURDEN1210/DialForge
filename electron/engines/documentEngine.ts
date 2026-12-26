import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { PDFDocument } from 'pdf-lib';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import mammoth from 'mammoth';
import TurndownService from 'turndown';
import { marked } from 'marked';
import * as XLSX from 'xlsx';
import sharp from 'sharp';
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
import { ocrImages } from './imageEngine';

type ProgressFn = (stage: string, percent: number) => void;

async function loadPdfjs() {
  return import('pdfjs-dist/legacy/build/pdf.mjs');
}

async function extractTextPagesFromPdf(pdfPath: string): Promise<string[]> {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(readFileSync(pdfPath));
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const lines = (tc.items as Array<{ str?: string; hasEOL?: boolean }>)
      .map((it) => `${it.str || ''}${it.hasEOL ? '\n' : ' '}`)
      .join('')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    pages.push(lines);
  }
  return pages;
}

export async function mergePdfs(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const out = await PDFDocument.create();
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Merging ${i + 1}/${files.length}: ${file.name}`, Math.round((i / files.length) * 90));
    const bytes = readFileSync(file.path);
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const copied = await out.copyPages(src, src.getPageIndices());
    copied.forEach((p) => out.addPage(p));
  }

  const outDir = getOutputDir(files[0].path, settings);
  const outPath = makeUniquePath(outDir, `${getBaseName(files[0].path)}_merged`, '.pdf');
  const saved = await out.save({ useObjectStreams: true });
  writeFileSync(outPath, saved);

  return {
    outputPaths: [outPath],
    inputTotalBytes,
    outputTotalBytes: saved.length,
    detail: `Merged ${files.length} PDFs (${out.getPageCount()} pages)`,
  };
}

export async function splitPdf(
  file: FileItem,
  mode: 'all' | 'halves',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const src = await PDFDocument.load(readFileSync(file.path), { ignoreEncryption: true });
  const totalPages = src.getPageCount();
  const outDir = getOutputDir(file.path, settings);
  const targetFolder = path.join(outDir, `${getBaseName(file.path)}_pages`);
  mkdirSync(targetFolder, { recursive: true });

  const outputs: string[] = [];

  if (mode === 'halves' && totalPages >= 2) {
    const mid = Math.ceil(totalPages / 2);
    const ranges = [
      { label: 'part1', start: 0, end: mid },
      { label: 'part2', start: mid, end: totalPages },
    ];
    for (let i = 0; i < ranges.length; i++) {
      onProgress(`Writing ${ranges[i].label}...`, Math.round(((i + 1) / 2) * 90));
      const doc = await PDFDocument.create();
      const idx = Array.from({ length: ranges[i].end - ranges[i].start }, (_, k) => ranges[i].start + k);
      const copied = await doc.copyPages(src, idx);
      copied.forEach((p) => doc.addPage(p));
      const p = makeUniquePath(targetFolder, `${getBaseName(file.path)}_${ranges[i].label}`, '.pdf');
      writeFileSync(p, await doc.save({ useObjectStreams: true }));
      outputs.push(p);
    }
  } else {
    for (let i = 0; i < totalPages; i++) {
      onProgress(`Splitting page ${i + 1}/${totalPages}`, Math.round((i / totalPages) * 95));
      const doc = await PDFDocument.create();
      const [copied] = await doc.copyPages(src, [i]);
      doc.addPage(copied);
      const p = makeUniquePath(targetFolder, `${getBaseName(file.path)}_p${String(i + 1).padStart(3, '0')}`, '.pdf');
      writeFileSync(p, await doc.save({ useObjectStreams: true }));
      outputs.push(p);
    }
  }

  return {
    outputPaths: outputs,
    inputTotalBytes: safeFileSize(file.path),
    outputTotalBytes: sumSizes(outputs),
    detail: `Split into ${outputs.length} PDF file(s) in ${path.basename(targetFolder)}/`,
  };
}

export async function compressPdf(
  files: FileItem[],
  preset: 'screen' | 'ebook' | 'print',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Compressing ${file.name} (${preset})...`, Math.round((i / files.length) * 90));
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_${preset}`, '.pdf');
    const origBytes = readFileSync(file.path);

    const doc = await PDFDocument.load(origBytes, { ignoreEncryption: true });
    const recompressed = await doc.save({ useObjectStreams: true, addDefaultPage: false });

    if (recompressed.length < origBytes.length) {
      writeFileSync(outPath, recompressed);
    } else {
      copyFileSync(file.path, outPath);
    }
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Optimized ${outputs.length} PDF(s) (${preset})`,
  };
}

async function renderPdfPagesNativeWindows(pdfPath: string, outDir: string, dpiScale = 2): Promise<string[]> {
  mkdirSync(outDir, { recursive: true });
  const psScript = `
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.DataWriter, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType=WindowsRuntime]

function Await($WinRtTask, $ResultType) {
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
function AwaitAction($WinRtAction) {
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
  $netTask = $asTask.Invoke($null, @($WinRtAction))
  $netTask.Wait(-1) | Out-Null
}

$pdfPath = $args[0]
$outDir = $args[1]
$scale = [double]$args[2]

$rawBytes = [System.IO.File]::ReadAllBytes($pdfPath)
$inStream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
$writer = New-Object Windows.Storage.Streams.DataWriter($inStream.GetOutputStreamAt(0))
$writer.WriteBytes($rawBytes)
$null = Await ($writer.StoreAsync()) ([uint32])
$null = Await ($writer.FlushAsync()) ([bool])
$writer.DetachStream() | Out-Null
$inStream.Seek(0)

$pdfDoc = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromStreamAsync($inStream)) ([Windows.Data.Pdf.PdfDocument])
$count = $pdfDoc.PageCount

for ($i = 0; $i -lt $count; $i++) {
  $page = $pdfDoc.GetPage($i)
  $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  $opts.DestinationWidth = [uint32]([Math]::Max(1, [Math]::Round($page.Size.Width * $scale)))
  $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  AwaitAction ($page.RenderToStreamAsync($stream, $opts))
  $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
  $size = [uint32]$stream.Size
  $null = Await ($reader.LoadAsync($size)) ([uint32])
  $bytes = New-Object byte[] $size
  $reader.ReadBytes($bytes)
  $outFile = Join-Path $outDir ("page_{0:D3}.png" -f ($i + 1))
  [System.IO.File]::WriteAllBytes($outFile, $bytes)
  $reader.Dispose()
  $stream.Dispose()
  $page.Dispose()
}
$inStream.Dispose()
Write-Output ("OK:" + $count)
`;
  const scriptPath = path.join(os.tmpdir(), `df_pdfrender_${Date.now()}.ps1`);
  writeFileSync(scriptPath, psScript, 'utf8');
  try {
    const res = await runProcess('powershell.exe', [
      '-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, pdfPath, outDir, String(dpiScale),
    ]);
    if (res.code !== 0) {
      throw new Error(res.stderr || res.stdout || 'Windows PDF render failed');
    }
    const { readdirSync } = require('node:fs');
    return (readdirSync(outDir) as string[])
      .filter((n) => n.endsWith('.png'))
      .sort()
      .map((n) => path.join(outDir, n));
  } finally {
    rmSync(scriptPath, { force: true });
  }
}

export async function pdfToImages(
  files: FileItem[],
  format: 'png' | 'jpg' | 'long',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Rendering ${file.name} pages...`, Math.round((i / files.length) * 85));
    const outDir = getOutputDir(file.path, settings);

    if (format === 'long') {
      const tmpDir = path.join(os.tmpdir(), `df_pdflong_${Date.now()}_${i}`);
      mkdirSync(tmpDir, { recursive: true });
      try {
        const rendered = await renderPdfPagesNativeWindows(file.path, tmpDir, 1.8);
        const metas = await Promise.all(rendered.map((p) => sharp(p).metadata()));
        const maxW = Math.max(...metas.map((m) => m.width || 800));
        let top = 0;
        const comps: Array<{ input: string; top: number; left: number }> = [];
        for (let k = 0; k < rendered.length; k++) {
          comps.push({ input: rendered[k], top, left: 0 });
          top += metas[k].height || 1000;
        }
        const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_long`, '.png');
        await sharp({
          create: { width: maxW, height: Math.max(1, top), channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
        })
          .composite(comps)
          .png({ compressionLevel: 8 })
          .toFile(outPath);
        outputs.push(outPath);
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }
    } else {
      const targetFolder = path.join(outDir, `${getBaseName(file.path)}_images`);
      mkdirSync(targetFolder, { recursive: true });
      const renderedPngs = await renderPdfPagesNativeWindows(file.path, targetFolder, 2.0);
      if (format === 'jpg') {
        for (const pngPath of renderedPngs) {
          const jpgPath = pngPath.replace(/\.png$/i, '.jpg');
          await sharp(pngPath).flatten({ background: '#ffffff' }).jpeg({ quality: 88, mozjpeg: true }).toFile(jpgPath);
          rmSync(pngPath, { force: true });
          outputs.push(jpgPath);
        }
      } else {
        outputs.push(...renderedPngs);
      }
    }
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Rendered ${outputs.length} image(s) from ${files.length} PDF(s)`,
  };
}

export async function pdfExtractText(
  files: FileItem[],
  format: 'txt' | 'md',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  let preview = '';

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Extracting text from ${file.name}...`, Math.round((i / files.length) * 90));
    const pages = await extractTextPagesFromPdf(file.path);
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_text`, `.${format}`);
    const content =
      format === 'md'
        ? `# ${file.name}\n\n` + pages.map((p, idx) => `## Page ${idx + 1}\n\n${p}`).join('\n\n---\n\n')
        : pages.map((p, idx) => `--- Page ${idx + 1} ---\n${p}`).join('\n\n');
    writeFileSync(outPath, content, 'utf8');
    outputs.push(outPath);
    if (!preview) preview = content.slice(0, 320);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Extracted text from ${outputs.length} PDF(s) → .${format.toUpperCase()}`,
    textPreview: preview,
  };
}

export async function pdfToDocx(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Converting ${file.name} → DOCX...`, Math.round((i / files.length) * 90));
    const pages = await extractTextPagesFromPdf(file.path);
    const paragraphs: Paragraph[] = [];
    for (let p = 0; p < pages.length; p++) {
      const blocks = pages[p].split(/\n\n+/);
      for (const b of blocks) {
        paragraphs.push(new Paragraph({ children: [new TextRun(b.trim())] }));
      }
      if (p < pages.length - 1) {
        paragraphs.push(new Paragraph({ children: [new TextRun('')] }));
      }
    }
    const doc = new Document({ sections: [{ children: paragraphs }] });
    const buf = await Packer.toBuffer(doc);
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, getBaseName(file.path), '.docx');
    writeFileSync(outPath, buf);
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Converted ${outputs.length} PDF(s) to editable .DOCX`,
  };
}

export async function ocrPdf(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  let preview = '';

  for (const file of files) {
    const rendered = await pdfToImages([file], 'png', { ...settings, outputMode: 'converted_subfolder', subfolderName: '_df_tmp_ocr' }, onProgress);
    const imgItems: FileItem[] = rendered.outputPaths.map((p) => ({
      path: p,
      name: path.basename(p),
      ext: 'png',
      size: safeFileSize(p),
      category: 'image',
    }));
    const ocrRes = await ocrImages(imgItems, settings, onProgress);
    const combinedText = ocrRes.outputPaths.map((p, idx) => `--- Page ${idx + 1} ---\n${readFileSync(p, 'utf8')}`).join('\n\n');
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, `${getBaseName(file.path)}_ocr`, '.txt');
    writeFileSync(outPath, combinedText, 'utf8');
    outputs.push(outPath);
    if (!preview) preview = combinedText.slice(0, 320);

    // Cleanup temp page images and individual txt files
    for (const p of ocrRes.outputPaths) rmSync(p, { force: true });
    for (const p of rendered.outputPaths) rmSync(p, { force: true });
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `OCR complete for ${outputs.length} PDF(s)`,
    textPreview: preview,
  };
}

async function fileToHtml(file: FileItem): Promise<string> {
  if (file.ext === 'docx') {
    const res = await mammoth.convertToHtml({ path: file.path });
    return res.value;
  }
  if (file.ext === 'md' || file.ext === 'markdown') {
    return String(await marked.parse(readFileSync(file.path, 'utf8')));
  }
  if (file.ext === 'html' || file.ext === 'htm') {
    return readFileSync(file.path, 'utf8');
  }
  if (file.ext === 'csv' || file.ext === 'xlsx' || file.ext === 'xls' || file.ext === 'tsv') {
    const wb = XLSX.readFile(file.path);
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_html(ws);
  }
  if (file.ext === 'json') {
    const txt = readFileSync(file.path, 'utf8');
    return `<pre>${txt.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`;
  }
  const txt = readFileSync(file.path, 'utf8');
  return `<pre style="white-space:pre-wrap;font-family:Segoe UI,sans-serif">${txt.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`;
}

export async function renderHtmlToPdf(html: string, outPath: string): Promise<void> {
  const fullHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
    body { font-family: "Segoe UI", Arial, sans-serif; color: #18181b; padding: 36px 44px; line-height: 1.55; font-size: 13px; }
    h1,h2,h3 { color: #0f172a; margin-top: 1.2em; }
    table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 11.5px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #f1f5f9; }
    pre, code { background: #f4f4f5; padding: 2px 5px; border-radius: 4px; font-family: Consolas, monospace; }
  </style></head><body>${html}</body></html>`;

  // Dynamically load Electron when running inside the desktop app
  const electron = await import('electron');
  const win = new electron.BrowserWindow({
    show: false,
    width: 900,
    height: 1100,
    webPreferences: { sandbox: true },
  });
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(fullHtml)}`);
    const pdfBuf = await win.webContents.printToPDF({ printBackground: true });
    writeFileSync(outPath, pdfBuf);
  } finally {
    win.destroy();
  }
}

export async function docsToPdf(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Rendering ${file.name} → PDF...`, Math.round((i / files.length) * 90));
    const html = await fileToHtml(file);
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, getBaseName(file.path), '.pdf');
    await renderHtmlToPdf(html, outPath);
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Exported ${outputs.length} document(s) to PDF`,
  };
}

export async function convertDocuments(
  files: FileItem[],
  format: 'md' | 'txt' | 'html' | 'docx',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const td = new TurndownService();
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Converting ${file.name} → ${format.toUpperCase()}...`, Math.round((i / files.length) * 90));
    const html = await fileToHtml(file);
    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, getBaseName(file.path), `.${format}`);

    if (format === 'html') {
      writeFileSync(outPath, `<!doctype html><html><head><meta charset="utf-8"><title>${file.name}</title></head><body>${html}</body></html>`, 'utf8');
    } else if (format === 'md') {
      writeFileSync(outPath, td.turndown(html), 'utf8');
    } else if (format === 'txt') {
      const plain = html.replace(/<[^>]+>/g, ' ').replace(/\s{2,}/g, ' ').trim();
      writeFileSync(outPath, plain, 'utf8');
    } else {
      const plain = td.turndown(html);
      const paragraphs = plain.split(/\n+/).map((line) => new Paragraph({ children: [new TextRun(line)] }));
      const doc = new Document({ sections: [{ children: paragraphs }] });
      writeFileSync(outPath, await Packer.toBuffer(doc));
    }
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Converted ${outputs.length} document(s) to .${format.toUpperCase()}`,
  };
}

export async function convertDataFiles(
  files: FileItem[],
  format: 'csv' | 'json' | 'xlsx' | 'html',
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const outputs: string[] = [];
  const inputTotalBytes = sumSizes(files.map((f) => f.path));

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress(`Converting ${file.name} → ${format.toUpperCase()}...`, Math.round((i / files.length) * 90));
    let rows: Record<string, unknown>[] = [];
    if (file.ext === 'json') {
      const parsed = JSON.parse(readFileSync(file.path, 'utf8'));
      rows = Array.isArray(parsed) ? parsed : [parsed];
    } else {
      const wb = XLSX.readFile(file.path);
      const ws = wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json(ws);
    }

    const outDir = getOutputDir(file.path, settings);
    const outPath = makeUniquePath(outDir, getBaseName(file.path), `.${format}`);
    const wsOut = XLSX.utils.json_to_sheet(rows);

    if (format === 'json') {
      writeFileSync(outPath, JSON.stringify(rows, null, 2), 'utf8');
    } else if (format === 'csv') {
      writeFileSync(outPath, XLSX.utils.sheet_to_csv(wsOut), 'utf8');
    } else if (format === 'html') {
      writeFileSync(outPath, `<!doctype html><html><meta charset="utf-8"><body>${XLSX.utils.sheet_to_html(wsOut)}</body></html>`, 'utf8');
    } else {
      const wbOut = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wbOut, wsOut, 'Sheet1');
      XLSX.writeFile(wbOut, outPath);
    }
    outputs.push(outPath);
  }

  return {
    outputPaths: outputs,
    inputTotalBytes,
    outputTotalBytes: sumSizes(outputs),
    detail: `Converted ${outputs.length} data file(s) to ${format.toUpperCase()}`,
  };
}

export async function mergeTables(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  const combined: Record<string, unknown>[] = [];

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    onProgress(`Reading ${f.name}...`, Math.round((i / files.length) * 80));
    if (f.ext === 'json') {
      const parsed = JSON.parse(readFileSync(f.path, 'utf8'));
      combined.push(...(Array.isArray(parsed) ? parsed : [parsed]));
    } else {
      const wb = XLSX.readFile(f.path);
      combined.push(...XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]]));
    }
  }

  const outDir = getOutputDir(files[0].path, settings);
  const outPath = makeUniquePath(outDir, `${getBaseName(files[0].path)}_merged`, '.xlsx');
  const wbOut = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbOut, XLSX.utils.json_to_sheet(combined), 'Merged');
  XLSX.writeFile(wbOut, outPath);

  return {
    outputPaths: [outPath],
    inputTotalBytes,
    outputTotalBytes: safeFileSize(outPath),
    detail: `Merged ${files.length} tables (${combined.length} rows)`,
  };
}

export async function combineMixedToPdf(
  files: FileItem[],
  settings: AppSettings,
  onProgress: ProgressFn,
): Promise<EngineResult> {
  const outPdf = await PDFDocument.create();
  const inputTotalBytes = sumSizes(files.map((f) => f.path));
  const tmpFiles: string[] = [];

  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      onProgress(`Adding ${i + 1}/${files.length}: ${f.name}`, Math.round((i / files.length) * 90));

      if (f.category === 'pdf') {
        const src = await PDFDocument.load(readFileSync(f.path), { ignoreEncryption: true });
        const copied = await outPdf.copyPages(src, src.getPageIndices());
        copied.forEach((p) => outPdf.addPage(p));
      } else if (f.category === 'image') {
        const pngBuf = await sharp(f.path).rotate().png().toBuffer();
        const img = await outPdf.embedPng(pngBuf);
        const page = outPdf.addPage([img.width, img.height]);
        page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
      } else {
        const html = await fileToHtml(f);
        const tmpPdf = path.join(os.tmpdir(), `df_mix_${Date.now()}_${i}.pdf`);
        tmpFiles.push(tmpPdf);
        await renderHtmlToPdf(html, tmpPdf);
        const src = await PDFDocument.load(readFileSync(tmpPdf));
        const copied = await outPdf.copyPages(src, src.getPageIndices());
        copied.forEach((p) => outPdf.addPage(p));
      }
    }
  } finally {
    for (const p of tmpFiles) rmSync(p, { force: true });
  }

  const outDir = getOutputDir(files[0].path, settings);
  const outPath = makeUniquePath(outDir, 'Combined_Bundle', '.pdf');
  const bytes = await outPdf.save({ useObjectStreams: true });
  writeFileSync(outPath, bytes);

  return {
    outputPaths: [outPath],
    inputTotalBytes,
    outputTotalBytes: bytes.length,
    detail: `Combined ${files.length} files into 1 PDF (${outPdf.getPageCount()} pages)`,
  };
}
