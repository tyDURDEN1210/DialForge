import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const require = createRequire(import.meta.url);
const { runDialAction } = require('../dist-electron/jobRunner.cjs');

const tmpRoot = path.join(os.tmpdir(), `dialforge-verify-${Date.now()}`);
mkdirSync(tmpRoot, { recursive: true });

const settings = {
  theme: 'glass',
  hotkey: 'Alt+Q',
  outputMode: 'same_folder',
  subfolderName: 'Converted',
  whisperModel: 'onnx-community/whisper-tiny.en',
  contextMenuEnabled: false,
  showDropOrb: false,
  ffmpegPath: '',
};

function makeItem(filePath, category) {
  const name = path.basename(filePath);
  const ext = path.extname(filePath).replace('.', '').toLowerCase();
  const size = statSync(filePath).size;
  return { path: filePath, name, ext, size, category };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

const results = [];
async function test(name, fn) {
  try {
    const info = await fn();
    console.log(`PASS  ${name}${info ? `  (${info})` : ''}`);
    results.push({ name, ok: true });
  } catch (err) {
    console.error(`FAIL  ${name}: ${err.message}`);
    results.push({ name, ok: false, err: err.message });
  }
}

async function run() {
  console.log(`Fixture dir: ${tmpRoot}\n`);

  // 1. Create noisy 640x480 PNG fixture so compression & upscale are meaningful
  const pngPath = path.join(tmpRoot, 'sample.png');
  const rawPixels = Buffer.alloc(640 * 480 * 3);
  for (let y = 0; y < 480; y++) {
    for (let x = 0; x < 640; x++) {
      const i = (y * 640 + x) * 3;
      rawPixels[i] = (x * 2 + Math.floor(Math.random() * 40)) % 256;
      rawPixels[i + 1] = (y * 2 + Math.floor(Math.random() * 40)) % 256;
      rawPixels[i + 2] = ((x + y) + Math.floor(Math.random() * 40)) % 256;
    }
  }
  await sharp(rawPixels, { raw: { width: 640, height: 480, channels: 3 } }).png({ compressionLevel: 0 }).toFile(pngPath);

  const png2Path = path.join(tmpRoot, 'sample2.png');
  await sharp({ create: { width: 320, height: 240, channels: 3, background: { r: 24, g: 130, b: 220 } } }).png().toFile(png2Path);

  const imgItem = makeItem(pngPath, 'image');
  const imgItem2 = makeItem(png2Path, 'image');

  await test('Image convert PNG -> WEBP', async () => {
    const r = await runDialAction({ actionId: 'image.convert', files: [imgItem], params: { format: 'webp' } }, settings, () => {});
    assert(existsSync(r.outputPaths[0]) && r.outputPaths[0].endsWith('.webp'), 'webp output missing');
    return `${r.inputTotalBytes}B -> ${r.outputTotalBytes}B`;
  });

  await test('Image convert PNG -> JPG', async () => {
    const r = await runDialAction({ actionId: 'image.convert', files: [imgItem], params: { format: 'jpg' } }, settings, () => {});
    assert(existsSync(r.outputPaths[0]) && r.outputPaths[0].endsWith('.jpg'), 'jpg output missing');
    return `${r.outputTotalBytes}B`;
  });

  await test('Image convert PNG -> ICO', async () => {
    const r = await runDialAction({ actionId: 'image.convert', files: [imgItem2], params: { format: 'ico' } }, settings, () => {});
    assert(existsSync(r.outputPaths[0]) && r.outputPaths[0].endsWith('.ico'), 'ico output missing');
    return `${r.outputTotalBytes}B`;
  });

  await test('Image compress PNG (balanced) shrinks size', async () => {
    const r = await runDialAction({ actionId: 'image.compress', files: [imgItem], params: { preset: 'balanced' } }, settings, () => {});
    assert(r.outputTotalBytes < r.inputTotalBytes, `expected smaller: ${r.outputTotalBytes} >= ${r.inputTotalBytes}`);
    return `${r.inputTotalBytes}B -> ${r.outputTotalBytes}B`;
  });

  await test('Image upscale 2x doubles dimensions', async () => {
    const r = await runDialAction({ actionId: 'image.upscale', files: [imgItem2], params: { mode: '2x_ai' } }, settings, () => {});
    const meta = await sharp(r.outputPaths[0]).metadata();
    assert(meta.width === 640 && meta.height === 480, `got ${meta.width}x${meta.height}`);
    return `${meta.width}x${meta.height} (${r.detail})`;
  });

  await test('Image resize 50%', async () => {
    const r = await runDialAction({ actionId: 'image.resize', files: [imgItem2], params: { preset: '50pct' } }, settings, () => {});
    const meta = await sharp(r.outputPaths[0]).metadata();
    assert(meta.width === 160 && meta.height === 120, `got ${meta.width}x${meta.height}`);
    return `${meta.width}x${meta.height}`;
  });

  await test('Image strip EXIF', async () => {
    const r = await runDialAction({ actionId: 'image.stripExif', files: [imgItem2] }, settings, () => {});
    assert(existsSync(r.outputPaths[0]), 'cleaned image missing');
    return path.basename(r.outputPaths[0]);
  });

  await test('Multi-image merge to PDF', async () => {
    const r = await runDialAction({ actionId: 'image.mergeToPdf', files: [imgItem, imgItem2] }, settings, () => {});
    const doc = await PDFDocument.load(readFileSync(r.outputPaths[0]));
    assert(doc.getPageCount() === 2, `expected 2 pages, got ${doc.getPageCount()}`);
    return `${doc.getPageCount()} pages`;
  });

  await test('Multi-image vertical long strip', async () => {
    const r = await runDialAction({ actionId: 'image.combine', files: [imgItem2, imgItem2], params: { mode: 'strip' } }, settings, () => {});
    const meta = await sharp(r.outputPaths[0]).metadata();
    assert(meta.height === 480, `expected 480h, got ${meta.height}`);
    return `${meta.width}x${meta.height}`;
  });

  await test('Multi-image animated GIF', async () => {
    const r = await runDialAction({ actionId: 'image.combine', files: [imgItem2, imgItem], params: { mode: 'gif' } }, settings, () => {});
    assert(existsSync(r.outputPaths[0]) && r.outputPaths[0].endsWith('.gif'), 'gif missing');
    return `${r.outputTotalBytes}B`;
  });

  // 2. Audio & Video fixtures via FFmpeg
  const wavPath = path.join(tmpRoot, 'tone.wav');
  const mp4Path = path.join(tmpRoot, 'clip.mp4');
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', wavPath], { stdio: 'ignore' });
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-shortest', '-pix_fmt', 'yuv420p', mp4Path], { stdio: 'ignore' });
  const wavItem = makeItem(wavPath, 'audio');
  const mp4Item = makeItem(mp4Path, 'video');

  await test('Audio convert WAV -> MP3', async () => {
    const r = await runDialAction({ actionId: 'audio.convert', files: [wavItem], params: { format: 'mp3' } }, settings, () => {});
    assert(existsSync(r.outputPaths[0]) && r.outputTotalBytes > 1000, 'mp3 too small');
    return `${r.outputTotalBytes}B`;
  });

  await test('Audio compress 64k voice', async () => {
    const r = await runDialAction({ actionId: 'audio.compress', files: [wavItem], params: { preset: '64k_voice' } }, settings, () => {});
    assert(r.outputTotalBytes < r.inputTotalBytes, 'compressed audio should be smaller');
    return `${r.inputTotalBytes}B -> ${r.outputTotalBytes}B`;
  });

  await test('Audio normalize', async () => {
    const r = await runDialAction({ actionId: 'audio.normalize', files: [wavItem] }, settings, () => {});
    assert(existsSync(r.outputPaths[0]), 'normalized missing');
    return `${r.outputTotalBytes}B`;
  });

  await test('Audio merge 2 tracks', async () => {
    const r = await runDialAction({ actionId: 'audio.merge', files: [wavItem, wavItem] }, settings, () => {});
    assert(existsSync(r.outputPaths[0]) && r.outputTotalBytes > 2000, 'merged audio missing');
    return `${r.outputTotalBytes}B`;
  });

  await test('Video compress balanced', async () => {
    const r = await runDialAction({ actionId: 'video.compress', files: [mp4Item], params: { preset: 'balanced' } }, settings, () => {});
    assert(existsSync(r.outputPaths[0]), 'compressed mp4 missing');
    return `${r.outputTotalBytes}B`;
  });

  await test('Video extract audio MP3', async () => {
    const r = await runDialAction({ actionId: 'video.extractAudio', files: [mp4Item], params: { format: 'mp3' } }, settings, () => {});
    assert(existsSync(r.outputPaths[0]) && r.outputPaths[0].endsWith('.mp3'), 'extracted mp3 missing');
    return `${r.outputTotalBytes}B`;
  });

  await test('Video to GIF', async () => {
    const r = await runDialAction({ actionId: 'video.toGif', files: [mp4Item], params: { preset: 'small' } }, settings, () => {});
    assert(existsSync(r.outputPaths[0]) && r.outputPaths[0].endsWith('.gif'), 'video gif missing');
    return `${r.outputTotalBytes}B`;
  });

  await test('Video mute', async () => {
    const r = await runDialAction({ actionId: 'video.mute', files: [mp4Item] }, settings, () => {});
    assert(existsSync(r.outputPaths[0]), 'muted video missing');
    return `${r.outputTotalBytes}B`;
  });

  // 3. PDF fixture
  const pdfPath = path.join(tmpRoot, 'doc.pdf');
  const pDoc = await PDFDocument.create();
  const font = await pDoc.embedFont(StandardFonts.Helvetica);
  const pg1 = pDoc.addPage([400, 300]);
  pg1.drawText('Hello DialForge Page 1', { x: 40, y: 200, size: 20, font });
  const pg2 = pDoc.addPage([400, 300]);
  pg2.drawText('DialForge Second Page Content', { x: 40, y: 200, size: 18, font });
  writeFileSync(pdfPath, await pDoc.save());
  const pdfItem = makeItem(pdfPath, 'pdf');

  await test('PDF split every page', async () => {
    const r = await runDialAction({ actionId: 'pdf.split', files: [pdfItem], params: { mode: 'all' } }, settings, () => {});
    assert(r.outputPaths.length === 2, `expected 2 split pdfs, got ${r.outputPaths.length}`);
    return `${r.outputPaths.length} files`;
  });

  await test('PDF merge', async () => {
    const r = await runDialAction({ actionId: 'pdf.merge', files: [pdfItem, pdfItem] }, settings, () => {});
    const merged = await PDFDocument.load(readFileSync(r.outputPaths[0]));
    assert(merged.getPageCount() === 4, `expected 4 pages, got ${merged.getPageCount()}`);
    return `${merged.getPageCount()} pages`;
  });

  await test('PDF extract text (TXT)', async () => {
    const r = await runDialAction({ actionId: 'pdf.extractText', files: [pdfItem], params: { format: 'txt' } }, settings, () => {});
    const txt = readFileSync(r.outputPaths[0], 'utf8');
    assert(txt.includes('DialForge'), `text missing keyword: ${txt}`);
    return `${txt.length} chars`;
  });

  await test('PDF to DOCX', async () => {
    const r = await runDialAction({ actionId: 'pdf.toDocx', files: [pdfItem] }, settings, () => {});
    assert(existsSync(r.outputPaths[0]) && r.outputPaths[0].endsWith('.docx') && r.outputTotalBytes > 1000, 'docx missing');
    return `${r.outputTotalBytes}B`;
  });

  await test('PDF to PNG images', async () => {
    const r = await runDialAction({ actionId: 'pdf.toImages', files: [pdfItem], params: { format: 'png' } }, settings, () => {});
    assert(r.outputPaths.length === 2, `expected 2 rendered pngs, got ${r.outputPaths.length}`);
    return `${r.outputPaths.length} images`;
  });

  // 4. Data & Document fixtures
  const csvPath = path.join(tmpRoot, 'people.csv');
  writeFileSync(csvPath, 'name,role\nAlice,Engineer\nBob,Designer\n', 'utf8');
  const csvItem = makeItem(csvPath, 'data');

  await test('Data convert CSV -> JSON', async () => {
    const r = await runDialAction({ actionId: 'data.convert', files: [csvItem], params: { format: 'json' } }, settings, () => {});
    const parsed = JSON.parse(readFileSync(r.outputPaths[0], 'utf8'));
    assert(parsed.length === 2 && parsed[0].name === 'Alice', 'json content mismatch');
    return `${parsed.length} rows`;
  });

  await test('Data convert CSV -> XLSX', async () => {
    const r = await runDialAction({ actionId: 'data.convert', files: [csvItem], params: { format: 'xlsx' } }, settings, () => {});
    assert(existsSync(r.outputPaths[0]) && r.outputTotalBytes > 1000, 'xlsx missing');
    return `${r.outputTotalBytes}B`;
  });

  const mdPath = path.join(tmpRoot, 'readme.md');
  writeFileSync(mdPath, '# DialForge\n\nFast **universal** converter.\n', 'utf8');
  const mdItem = makeItem(mdPath, 'document');

  await test('Document convert MD -> HTML', async () => {
    const r = await runDialAction({ actionId: 'doc.convert', files: [mdItem], params: { format: 'html' } }, settings, () => {});
    const html = readFileSync(r.outputPaths[0], 'utf8');
    assert(html.includes('<strong>universal</strong>'), 'html missing strong tag');
    return `${html.length} chars`;
  });

  await test('Document convert MD -> DOCX', async () => {
    const r = await runDialAction({ actionId: 'doc.convert', files: [mdItem], params: { format: 'docx' } }, settings, () => {});
    assert(existsSync(r.outputPaths[0]) && r.outputTotalBytes > 1000, 'md docx missing');
    return `${r.outputTotalBytes}B`;
  });

  // 5. Archive create / peek / extract
  let createdZip = '';
  await test('Archive create ZIP', async () => {
    const r = await runDialAction({ actionId: 'archive.create', files: [mdItem, csvItem], params: { format: 'zip' } }, settings, () => {});
    createdZip = r.outputPaths[0];
    assert(existsSync(createdZip) && r.outputTotalBytes > 100, 'zip missing');
    return `${r.outputTotalBytes}B`;
  });

  await test('Archive peek & extract ZIP', async () => {
    const zItem = makeItem(createdZip, 'archive');
    const pk = await runDialAction({ actionId: 'archive.peek', files: [zItem] }, settings, () => {});
    assert(readFileSync(pk.outputPaths[0], 'utf8').includes('readme.md'), 'peek missing file');
    const ex = await runDialAction({ actionId: 'archive.extract', files: [zItem], params: { mode: 'folder' } }, settings, () => {});
    assert(existsSync(path.join(ex.outputPaths[0], 'readme.md')), 'extracted file missing');
    return ex.detail;
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
  rmSync(tmpRoot, { recursive: true, force: true });
  if (failed.length > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  rmSync(tmpRoot, { recursive: true, force: true });
  process.exit(1);
});
