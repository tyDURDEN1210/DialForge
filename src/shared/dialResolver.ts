import type { DialOption, FileCategory, FileItem, ResolvedDial } from './types';

export const IMAGE_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'webp', 'avif', 'heic', 'heif', 'bmp', 'tif', 'tiff', 'svg', 'ico', 'gif', 'jfif',
]);
export const AUDIO_EXTS = new Set([
  'mp3', 'wav', 'flac', 'm4a', 'ogg', 'aac', 'opus', 'wma', 'aiff', 'amr', 'webm',
]);
export const VIDEO_EXTS = new Set([
  'mp4', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'flv', 'm4v', 'mpg', 'mpeg', '3gp',
]);
export const PDF_EXTS = new Set(['pdf']);
export const DOC_EXTS = new Set([
  'docx', 'doc', 'pptx', 'ppt', 'md', 'markdown', 'html', 'htm', 'txt', 'rtf', 'epub', 'odt',
]);
export const DATA_EXTS = new Set(['csv', 'json', 'xlsx', 'xls', 'tsv']);
export const ARCHIVE_EXTS = new Set(['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz']);

export function classifyExtension(extRaw: string): FileCategory {
  const ext = extRaw.replace(/^\./, '').toLowerCase();
  if (PDF_EXTS.has(ext)) return 'pdf';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (DOC_EXTS.has(ext)) return 'document';
  if (DATA_EXTS.has(ext)) return 'data';
  if (ARCHIVE_EXTS.has(ext)) return 'archive';
  return 'other';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function buildFileItem(filePath: string, size = 0): FileItem {
  const normalized = filePath.replace(/\\/g, '/');
  const name = normalized.split('/').pop() || filePath;
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx > 0 ? name.slice(dotIdx + 1).toLowerCase() : '';
  return {
    path: filePath,
    name,
    ext,
    size,
    category: classifyExtension(ext),
  };
}

function getCommonCategory(files: FileItem[]): FileCategory | 'mixed' {
  if (files.length === 0) return 'other';
  const first = files[0].category;
  for (let i = 1; i < files.length; i++) {
    if (files[i].category !== first) return 'mixed';
  }
  return first;
}

const SINGLE_IMAGE_OPTIONS: DialOption[] = [
  {
    id: 'img-convert',
    label: 'Convert',
    icon: 'convert',
    accent: 'image',
    hint: 'Change image format',
    subOptions: [
      { id: 'to-png', label: 'PNG', hint: 'Lossless', actionId: 'image.convert', params: { format: 'png' } },
      { id: 'to-jpg', label: 'JPG', hint: 'Universal', actionId: 'image.convert', params: { format: 'jpg' } },
      { id: 'to-webp', label: 'WEBP', hint: 'Web small', actionId: 'image.convert', params: { format: 'webp' } },
      { id: 'to-avif', label: 'AVIF', hint: 'Next-gen', actionId: 'image.convert', params: { format: 'avif' } },
      { id: 'to-ico', label: 'ICO', hint: 'App icon', actionId: 'image.convert', params: { format: 'ico' } },
      { id: 'to-pdf', label: 'PDF', hint: 'Single page', actionId: 'image.convert', params: { format: 'pdf' } },
    ],
  },
  {
    id: 'img-compress',
    label: 'Compress',
    icon: 'compress',
    accent: 'image',
    hint: 'Shrink file size',
    subOptions: [
      { id: 'cmp-light', label: 'Light', hint: '90% qual', actionId: 'image.compress', params: { preset: 'light' } },
      { id: 'cmp-bal', label: 'Balanced', hint: '75% qual', actionId: 'image.compress', params: { preset: 'balanced' } },
      { id: 'cmp-tiny', label: 'Tiny', hint: '55% qual', actionId: 'image.compress', params: { preset: 'tiny' } },
    ],
  },
  {
    id: 'img-upscale',
    label: 'Upscale',
    icon: 'upscale',
    accent: 'image',
    hint: 'Enlarge & sharpen',
    subOptions: [
      { id: 'up-2x-ai', label: '2× AI', hint: 'Super-res', actionId: 'image.upscale', params: { mode: '2x_ai' } },
      { id: 'up-4x-ai', label: '4× AI', hint: 'Ultra-res', actionId: 'image.upscale', params: { mode: '4x_ai' } },
      { id: 'up-2x-crisp', label: '2× Crisp', hint: 'Pixel / UI', actionId: 'image.upscale', params: { mode: '2x_crisp' } },
    ],
  },
  {
    id: 'img-resize',
    label: 'Resize',
    icon: 'resize',
    accent: 'image',
    hint: 'Quick dimensions',
    subOptions: [
      { id: 'rs-50', label: '50%', hint: 'Half size', actionId: 'image.resize', params: { preset: '50pct' } },
      { id: 'rs-1080', label: '1080p', hint: 'Max 1920px', actionId: 'image.resize', params: { preset: '1080p' } },
      { id: 'rs-sq', label: 'Square', hint: '1:1 crop', actionId: 'image.resize', params: { preset: 'square' } },
    ],
  },
  {
    id: 'img-strip',
    label: 'Strip EXIF',
    icon: 'shield',
    accent: 'image',
    hint: 'Remove GPS & metadata',
    actionId: 'image.stripExif',
  },
  {
    id: 'img-ocr',
    label: 'OCR → TXT',
    icon: 'ocr',
    accent: 'image',
    hint: 'Extract text offline',
    actionId: 'image.ocr',
  },
];

const MULTI_IMAGE_OPTIONS: DialOption[] = [
  {
    id: 'mimg-pdf',
    label: 'To PDF',
    icon: 'merge',
    accent: 'image',
    hint: 'Merge in order',
    actionId: 'image.mergeToPdf',
    requiresReorder: true,
  },
  {
    id: 'mimg-compress',
    label: 'Compress',
    icon: 'compress',
    accent: 'image',
    hint: 'Batch shrink',
    subOptions: [
      { id: 'mcmp-light', label: 'Light', hint: '90% qual', actionId: 'image.compress', params: { preset: 'light' } },
      { id: 'mcmp-bal', label: 'Balanced', hint: '75% qual', actionId: 'image.compress', params: { preset: 'balanced' } },
      { id: 'mcmp-tiny', label: 'Tiny', hint: '55% qual', actionId: 'image.compress', params: { preset: 'tiny' } },
    ],
  },
  {
    id: 'mimg-convert',
    label: 'Convert',
    icon: 'convert',
    accent: 'image',
    hint: 'Batch format',
    subOptions: [
      { id: 'mto-png', label: 'PNG', actionId: 'image.convert', params: { format: 'png' } },
      { id: 'mto-jpg', label: 'JPG', actionId: 'image.convert', params: { format: 'jpg' } },
      { id: 'mto-webp', label: 'WEBP', actionId: 'image.convert', params: { format: 'webp' } },
      { id: 'mto-avif', label: 'AVIF', actionId: 'image.convert', params: { format: 'avif' } },
    ],
  },
  {
    id: 'mimg-upscale',
    label: 'Upscale',
    icon: 'upscale',
    accent: 'image',
    hint: 'Batch enhance',
    subOptions: [
      { id: 'mup-2x', label: '2× AI', hint: 'Super-res', actionId: 'image.upscale', params: { mode: '2x_ai' } },
      { id: 'mup-4x', label: '4× AI', hint: 'Ultra-res', actionId: 'image.upscale', params: { mode: '4x_ai' } },
    ],
  },
  {
    id: 'mimg-gif',
    label: 'GIF / Strip',
    icon: 'gif',
    accent: 'image',
    hint: 'Combine visually',
    subOptions: [
      { id: 'm-gif', label: 'GIF', hint: 'Animated', actionId: 'image.combine', params: { mode: 'gif' } },
      { id: 'm-strip', label: 'Long Strip', hint: 'Vertical', actionId: 'image.combine', params: { mode: 'strip' } },
    ],
  },
  {
    id: 'mimg-zip',
    label: 'ZIP All',
    icon: 'archive',
    accent: 'archive',
    hint: 'Pack archive',
    actionId: 'archive.create',
    params: { format: 'zip' },
  },
];

const SINGLE_AUDIO_OPTIONS: DialOption[] = [
  {
    id: 'aud-transcribe',
    label: 'Transcribe',
    icon: 'mic',
    accent: 'audio',
    hint: 'Offline Whisper AI',
    subOptions: [
      { id: 'tr-txt', label: '.TXT', hint: 'Plain text', actionId: 'media.transcribe', params: { format: 'txt' } },
      { id: 'tr-srt', label: '.SRT', hint: 'Subtitles', actionId: 'media.transcribe', params: { format: 'srt' } },
      { id: 'tr-md', label: '.MD', hint: 'Timestamps', actionId: 'media.transcribe', params: { format: 'md' } },
    ],
  },
  {
    id: 'aud-convert',
    label: 'Convert',
    icon: 'convert',
    accent: 'audio',
    hint: 'Change codec',
    subOptions: [
      { id: 'a-mp3', label: 'MP3', actionId: 'audio.convert', params: { format: 'mp3' } },
      { id: 'a-wav', label: 'WAV', actionId: 'audio.convert', params: { format: 'wav' } },
      { id: 'a-flac', label: 'FLAC', actionId: 'audio.convert', params: { format: 'flac' } },
      { id: 'a-m4a', label: 'M4A', actionId: 'audio.convert', params: { format: 'm4a' } },
      { id: 'a-ogg', label: 'OGG', actionId: 'audio.convert', params: { format: 'ogg' } },
      { id: 'a-opus', label: 'OPUS', actionId: 'audio.convert', params: { format: 'opus' } },
    ],
  },
  {
    id: 'aud-compress',
    label: 'Compress',
    icon: 'compress',
    accent: 'audio',
    hint: 'Reduce bitrate',
    subOptions: [
      { id: 'ac-128', label: '128k', hint: 'Music', actionId: 'audio.compress', params: { preset: '128k' } },
      { id: 'ac-64', label: '64k', hint: 'Voice', actionId: 'audio.compress', params: { preset: '64k_voice' } },
    ],
  },
  {
    id: 'aud-norm',
    label: 'Normalize',
    icon: 'volume',
    accent: 'audio',
    hint: 'Auto-level loudness',
    actionId: 'audio.normalize',
  },
  {
    id: 'aud-trim',
    label: 'Trim Quiet',
    icon: 'scissors',
    accent: 'audio',
    hint: 'Cut dead air',
    actionId: 'audio.trimSilence',
  },
];

const MULTI_AUDIO_OPTIONS: DialOption[] = [
  {
    id: 'maud-transcribe',
    label: 'Transcribe',
    icon: 'mic',
    accent: 'audio',
    hint: 'Batch Whisper AI',
    subOptions: [
      { id: 'mtr-txt', label: '.TXT', hint: 'Plain text', actionId: 'media.transcribe', params: { format: 'txt' } },
      { id: 'mtr-srt', label: '.SRT', hint: 'Subtitles', actionId: 'media.transcribe', params: { format: 'srt' } },
      { id: 'mtr-md', label: '.MD', hint: 'Timestamps', actionId: 'media.transcribe', params: { format: 'md' } },
    ],
  },
  {
    id: 'maud-merge',
    label: 'Merge',
    icon: 'merge',
    accent: 'audio',
    hint: 'Join into 1 track',
    actionId: 'audio.merge',
  },
  {
    id: 'maud-convert',
    label: 'Convert',
    icon: 'convert',
    accent: 'audio',
    hint: 'Batch format',
    subOptions: [
      { id: 'ma-mp3', label: 'MP3', actionId: 'audio.convert', params: { format: 'mp3' } },
      { id: 'ma-wav', label: 'WAV', actionId: 'audio.convert', params: { format: 'wav' } },
      { id: 'ma-m4a', label: 'M4A', actionId: 'audio.convert', params: { format: 'm4a' } },
      { id: 'ma-flac', label: 'FLAC', actionId: 'audio.convert', params: { format: 'flac' } },
    ],
  },
  {
    id: 'maud-compress',
    label: 'Compress',
    icon: 'compress',
    accent: 'audio',
    hint: 'Batch shrink',
    subOptions: [
      { id: 'mac-128', label: '128k', actionId: 'audio.compress', params: { preset: '128k' } },
      { id: 'mac-64', label: '64k', actionId: 'audio.compress', params: { preset: '64k_voice' } },
    ],
  },
  {
    id: 'maud-zip',
    label: 'ZIP All',
    icon: 'archive',
    accent: 'archive',
    hint: 'Pack archive',
    actionId: 'archive.create',
    params: { format: 'zip' },
  },
];

const SINGLE_VIDEO_OPTIONS: DialOption[] = [
  {
    id: 'vid-compress',
    label: 'Compress',
    icon: 'compress',
    accent: 'video',
    hint: 'Smart encode',
    subOptions: [
      { id: 'vc-10', label: '<10 MB', hint: 'Discord / WA', actionId: 'video.compress', params: { preset: '10mb' } },
      { id: 'vc-bal', label: 'Balanced', hint: 'CRF 24', actionId: 'video.compress', params: { preset: 'balanced' } },
      { id: 'vc-hq', label: 'HQ', hint: 'CRF 18', actionId: 'video.compress', params: { preset: 'hq' } },
    ],
  },
  {
    id: 'vid-convert',
    label: 'Convert',
    icon: 'convert',
    accent: 'video',
    hint: 'Change container',
    subOptions: [
      { id: 'v-mp4', label: 'MP4', hint: 'H.264', actionId: 'video.convert', params: { format: 'mp4' } },
      { id: 'v-webm', label: 'WEBM', hint: 'VP9', actionId: 'video.convert', params: { format: 'webm' } },
      { id: 'v-mov', label: 'MOV', hint: 'Apple', actionId: 'video.convert', params: { format: 'mov' } },
      { id: 'v-mkv', label: 'MKV', hint: 'Lossless wrap', actionId: 'video.convert', params: { format: 'mkv' } },
    ],
  },
  {
    id: 'vid-extract',
    label: 'Extract Audio',
    icon: 'music',
    accent: 'video',
    hint: 'Rip soundtrack',
    subOptions: [
      { id: 've-mp3', label: 'MP3', actionId: 'video.extractAudio', params: { format: 'mp3' } },
      { id: 've-wav', label: 'WAV', actionId: 'video.extractAudio', params: { format: 'wav' } },
      { id: 've-m4a', label: 'M4A', actionId: 'video.extractAudio', params: { format: 'm4a' } },
    ],
  },
  {
    id: 'vid-transcribe',
    label: 'Transcribe',
    icon: 'mic',
    accent: 'audio',
    hint: 'Speech to text AI',
    subOptions: [
      { id: 'vt-txt', label: '.TXT', hint: 'Plain text', actionId: 'media.transcribe', params: { format: 'txt' } },
      { id: 'vt-srt', label: '.SRT', hint: 'Subtitles', actionId: 'media.transcribe', params: { format: 'srt' } },
      { id: 'vt-md', label: '.MD', hint: 'Timestamps', actionId: 'media.transcribe', params: { format: 'md' } },
    ],
  },
  {
    id: 'vid-gif',
    label: 'Make GIF',
    icon: 'gif',
    accent: 'video',
    hint: 'Palette-optimized',
    subOptions: [
      { id: 'vg-sm', label: 'Smooth', hint: '15fps / 480w', actionId: 'video.toGif', params: { preset: 'smooth' } },
      { id: 'vg-tiny', label: 'Small', hint: '10fps / 360w', actionId: 'video.toGif', params: { preset: 'small' } },
    ],
  },
  {
    id: 'vid-mute',
    label: 'Mute',
    icon: 'mute',
    accent: 'video',
    hint: 'Strip audio track',
    actionId: 'video.mute',
  },
];

const MULTI_VIDEO_OPTIONS: DialOption[] = [
  {
    id: 'mvid-merge',
    label: 'Merge',
    icon: 'merge',
    accent: 'video',
    hint: 'Join into 1 MP4',
    actionId: 'video.merge',
  },
  {
    id: 'mvid-compress',
    label: 'Compress',
    icon: 'compress',
    accent: 'video',
    hint: 'Batch encode',
    subOptions: [
      { id: 'mvc-10', label: '<10 MB', actionId: 'video.compress', params: { preset: '10mb' } },
      { id: 'mvc-bal', label: 'Balanced', actionId: 'video.compress', params: { preset: 'balanced' } },
      { id: 'mvc-hq', label: 'HQ', actionId: 'video.compress', params: { preset: 'hq' } },
    ],
  },
  {
    id: 'mvid-extract',
    label: 'Rip Audio',
    icon: 'music',
    accent: 'video',
    hint: 'Batch extract',
    subOptions: [
      { id: 'mve-mp3', label: 'MP3', actionId: 'video.extractAudio', params: { format: 'mp3' } },
      { id: 'mve-wav', label: 'WAV', actionId: 'video.extractAudio', params: { format: 'wav' } },
    ],
  },
  {
    id: 'mvid-transcribe',
    label: 'Transcribe',
    icon: 'mic',
    accent: 'audio',
    hint: 'Batch Whisper AI',
    subOptions: [
      { id: 'mvt-txt', label: '.TXT', actionId: 'media.transcribe', params: { format: 'txt' } },
      { id: 'mvt-srt', label: '.SRT', actionId: 'media.transcribe', params: { format: 'srt' } },
      { id: 'mvt-md', label: '.MD', actionId: 'media.transcribe', params: { format: 'md' } },
    ],
  },
  {
    id: 'mvid-convert',
    label: 'Convert',
    icon: 'convert',
    accent: 'video',
    hint: 'Batch format',
    subOptions: [
      { id: 'mv-mp4', label: 'MP4', actionId: 'video.convert', params: { format: 'mp4' } },
      { id: 'mv-webm', label: 'WEBM', actionId: 'video.convert', params: { format: 'webm' } },
      { id: 'mv-mov', label: 'MOV', actionId: 'video.convert', params: { format: 'mov' } },
    ],
  },
];

const SINGLE_PDF_OPTIONS: DialOption[] = [
  {
    id: 'pdf-docx',
    label: 'To Word',
    icon: 'fileWord',
    accent: 'pdf',
    hint: 'Editable .DOCX',
    actionId: 'pdf.toDocx',
  },
  {
    id: 'pdf-images',
    label: 'To Images',
    icon: 'images',
    accent: 'pdf',
    hint: 'Render pages',
    subOptions: [
      { id: 'pi-png', label: 'PNG', hint: 'Crisp pages', actionId: 'pdf.toImages', params: { format: 'png' } },
      { id: 'pi-jpg', label: 'JPG', hint: 'Compact', actionId: 'pdf.toImages', params: { format: 'jpg' } },
      { id: 'pi-long', label: 'Long Img', hint: 'Stitched', actionId: 'pdf.toImages', params: { format: 'long' } },
    ],
  },
  {
    id: 'pdf-compress',
    label: 'Compress',
    icon: 'compress',
    accent: 'pdf',
    hint: 'Reduce PDF size',
    subOptions: [
      { id: 'pc-scr', label: 'Screen', hint: 'Smallest', actionId: 'pdf.compress', params: { preset: 'screen' } },
      { id: 'pc-eb', label: 'Ebook', hint: 'Balanced', actionId: 'pdf.compress', params: { preset: 'ebook' } },
      { id: 'pc-pr', label: 'Print', hint: 'High DPI', actionId: 'pdf.compress', params: { preset: 'print' } },
    ],
  },
  {
    id: 'pdf-split',
    label: 'Split',
    icon: 'split',
    accent: 'pdf',
    hint: 'Separate pages',
    subOptions: [
      { id: 'ps-all', label: 'Every Page', actionId: 'pdf.split', params: { mode: 'all' } },
      { id: 'ps-half', label: 'Two Halves', actionId: 'pdf.split', params: { mode: 'halves' } },
    ],
  },
  {
    id: 'pdf-text',
    label: 'Get Text',
    icon: 'fileText',
    accent: 'pdf',
    hint: 'Extract text layer',
    subOptions: [
      { id: 'pt-txt', label: '.TXT', actionId: 'pdf.extractText', params: { format: 'txt' } },
      { id: 'pt-md', label: '.MD', actionId: 'pdf.extractText', params: { format: 'md' } },
    ],
  },
  {
    id: 'pdf-ocr',
    label: 'OCR Scan',
    icon: 'ocr',
    accent: 'pdf',
    hint: 'Read scanned PDF',
    actionId: 'pdf.ocr',
  },
];

const MULTI_PDF_OPTIONS: DialOption[] = [
  {
    id: 'mpdf-merge',
    label: 'Merge PDF',
    icon: 'merge',
    accent: 'pdf',
    hint: 'Reorder & combine',
    actionId: 'pdf.merge',
    requiresReorder: true,
  },
  {
    id: 'mpdf-compress',
    label: 'Compress',
    icon: 'compress',
    accent: 'pdf',
    hint: 'Batch shrink',
    subOptions: [
      { id: 'mpc-scr', label: 'Screen', actionId: 'pdf.compress', params: { preset: 'screen' } },
      { id: 'mpc-eb', label: 'Ebook', actionId: 'pdf.compress', params: { preset: 'ebook' } },
      { id: 'mpc-pr', label: 'Print', actionId: 'pdf.compress', params: { preset: 'print' } },
    ],
  },
  {
    id: 'mpdf-docx',
    label: 'To Word',
    icon: 'fileWord',
    accent: 'pdf',
    hint: 'Batch .DOCX',
    actionId: 'pdf.toDocx',
  },
  {
    id: 'mpdf-images',
    label: 'To Images',
    icon: 'images',
    accent: 'pdf',
    hint: 'Batch render',
    subOptions: [
      { id: 'mpi-png', label: 'PNG', actionId: 'pdf.toImages', params: { format: 'png' } },
      { id: 'mpi-jpg', label: 'JPG', actionId: 'pdf.toImages', params: { format: 'jpg' } },
    ],
  },
  {
    id: 'mpdf-zip',
    label: 'ZIP All',
    icon: 'archive',
    accent: 'archive',
    hint: 'Pack archive',
    actionId: 'archive.create',
    params: { format: 'zip' },
  },
];

const SINGLE_DOC_OPTIONS: DialOption[] = [
  {
    id: 'doc-pdf',
    label: 'To PDF',
    icon: 'fileText',
    accent: 'document',
    hint: 'Styled PDF export',
    actionId: 'doc.toPdf',
  },
  {
    id: 'doc-mdtxt',
    label: 'MD / TXT',
    icon: 'convert',
    accent: 'document',
    hint: 'Plain formats',
    subOptions: [
      { id: 'd-md', label: '.MD', actionId: 'doc.convert', params: { format: 'md' } },
      { id: 'd-txt', label: '.TXT', actionId: 'doc.convert', params: { format: 'txt' } },
    ],
  },
  {
    id: 'doc-html',
    label: 'To HTML',
    icon: 'layers',
    accent: 'document',
    hint: 'Web page',
    actionId: 'doc.convert',
    params: { format: 'html' },
  },
  {
    id: 'doc-docx',
    label: 'To DOCX',
    icon: 'fileWord',
    accent: 'document',
    hint: 'Word document',
    actionId: 'doc.convert',
    params: { format: 'docx' },
  },
  {
    id: 'doc-zip',
    label: 'ZIP',
    icon: 'archive',
    accent: 'archive',
    hint: 'Compress archive',
    actionId: 'archive.create',
    params: { format: 'zip' },
  },
];

const MULTI_DOC_OPTIONS: DialOption[] = [
  {
    id: 'mdoc-pdf',
    label: 'Batch PDF',
    icon: 'fileText',
    accent: 'document',
    hint: 'Convert each',
    actionId: 'doc.toPdf',
  },
  {
    id: 'mdoc-merge',
    label: '1 Merged PDF',
    icon: 'merge',
    accent: 'document',
    hint: 'Combine all',
    actionId: 'mixed.combineToPdf',
    requiresReorder: true,
  },
  {
    id: 'mdoc-convert',
    label: 'Convert',
    icon: 'convert',
    accent: 'document',
    hint: 'Batch format',
    subOptions: [
      { id: 'md-md', label: '.MD', actionId: 'doc.convert', params: { format: 'md' } },
      { id: 'md-txt', label: '.TXT', actionId: 'doc.convert', params: { format: 'txt' } },
      { id: 'md-html', label: '.HTML', actionId: 'doc.convert', params: { format: 'html' } },
      { id: 'md-docx', label: '.DOCX', actionId: 'doc.convert', params: { format: 'docx' } },
    ],
  },
  {
    id: 'mdoc-zip',
    label: 'ZIP All',
    icon: 'archive',
    accent: 'archive',
    hint: 'Pack archive',
    actionId: 'archive.create',
    params: { format: 'zip' },
  },
];

const SINGLE_DATA_OPTIONS: DialOption[] = [
  {
    id: 'dat-convert',
    label: 'Convert',
    icon: 'table',
    accent: 'data',
    hint: 'Switch data format',
    subOptions: [
      { id: 'dt-csv', label: 'CSV', actionId: 'data.convert', params: { format: 'csv' } },
      { id: 'dt-json', label: 'JSON', actionId: 'data.convert', params: { format: 'json' } },
      { id: 'dt-xlsx', label: 'XLSX', actionId: 'data.convert', params: { format: 'xlsx' } },
      { id: 'dt-html', label: 'HTML', hint: 'Styled table', actionId: 'data.convert', params: { format: 'html' } },
    ],
  },
  {
    id: 'dat-pdf',
    label: 'To PDF',
    icon: 'fileText',
    accent: 'data',
    hint: 'Printable table',
    actionId: 'doc.toPdf',
  },
  {
    id: 'dat-zip',
    label: 'ZIP',
    icon: 'archive',
    accent: 'archive',
    hint: 'Compress file',
    actionId: 'archive.create',
    params: { format: 'zip' },
  },
];

const MULTI_DATA_OPTIONS: DialOption[] = [
  {
    id: 'mdat-merge',
    label: 'Merge Tables',
    icon: 'merge',
    accent: 'data',
    hint: 'Combine rows',
    actionId: 'data.merge',
  },
  {
    id: 'mdat-convert',
    label: 'Convert',
    icon: 'table',
    accent: 'data',
    hint: 'Batch format',
    subOptions: [
      { id: 'mdt-csv', label: 'CSV', actionId: 'data.convert', params: { format: 'csv' } },
      { id: 'mdt-json', label: 'JSON', actionId: 'data.convert', params: { format: 'json' } },
      { id: 'mdt-xlsx', label: 'XLSX', actionId: 'data.convert', params: { format: 'xlsx' } },
    ],
  },
  {
    id: 'mdat-zip',
    label: 'ZIP All',
    icon: 'archive',
    accent: 'archive',
    hint: 'Pack archive',
    actionId: 'archive.create',
    params: { format: 'zip' },
  },
];

const SINGLE_ARCHIVE_OPTIONS: DialOption[] = [
  {
    id: 'arc-here',
    label: 'Extract Here',
    icon: 'folderOpen',
    accent: 'archive',
    hint: 'Unpack in place',
    actionId: 'archive.extract',
    params: { mode: 'here' },
  },
  {
    id: 'arc-folder',
    label: 'To Folder',
    icon: 'layers',
    accent: 'archive',
    hint: 'Unpack into subfolder',
    actionId: 'archive.extract',
    params: { mode: 'folder' },
  },
  {
    id: 'arc-repack',
    label: 'Repack',
    icon: 'archive',
    accent: 'archive',
    hint: 'Convert archive',
    subOptions: [
      { id: 'ar-zip', label: 'ZIP', actionId: 'archive.repack', params: { format: 'zip' } },
      { id: 'ar-7z', label: 'TAR.GZ', actionId: 'archive.repack', params: { format: 'tar.gz' } },
    ],
  },
  {
    id: 'arc-peek',
    label: 'Peek List',
    icon: 'eye',
    accent: 'archive',
    hint: 'List contents',
    actionId: 'archive.peek',
  },
];

const MULTI_ARCHIVE_OPTIONS: DialOption[] = [
  {
    id: 'marc-extract',
    label: 'Extract All',
    icon: 'folderOpen',
    accent: 'archive',
    hint: 'Unpack each',
    actionId: 'archive.extract',
    params: { mode: 'folder' },
  },
  {
    id: 'marc-merge',
    label: 'Merge ZIP',
    icon: 'merge',
    accent: 'archive',
    hint: 'Pack into 1 ZIP',
    actionId: 'archive.create',
    params: { format: 'zip' },
  },
];

export function resolveDial(files: FileItem[]): ResolvedDial {
  const count = files.length;
  const totalBytes = files.reduce((sum, f) => sum + (f.size || 0), 0);
  const category = getCommonCategory(files);
  const isMulti = count > 1;

  const badgeExt =
    count === 0
      ? 'DROP'
      : category === 'mixed'
        ? 'MIXED'
        : (files[0].ext || category).toUpperCase().slice(0, 6);

  const badgeTitle = count === 0 ? 'READY' : `${count} • ${badgeExt}`;
  const badgeSubtitle =
    count === 0
      ? 'Select files'
      : totalBytes > 0
        ? formatBytes(totalBytes)
        : count === 1
          ? files[0].name
          : `${count} items`;

  let options: DialOption[] = [];

  if (category === 'image') {
    options = isMulti ? MULTI_IMAGE_OPTIONS : SINGLE_IMAGE_OPTIONS;
  } else if (category === 'audio') {
    options = isMulti ? MULTI_AUDIO_OPTIONS : SINGLE_AUDIO_OPTIONS;
  } else if (category === 'video') {
    options = isMulti ? MULTI_VIDEO_OPTIONS : SINGLE_VIDEO_OPTIONS;
  } else if (category === 'pdf') {
    options = isMulti ? MULTI_PDF_OPTIONS : SINGLE_PDF_OPTIONS;
  } else if (category === 'document') {
    options = isMulti ? MULTI_DOC_OPTIONS : SINGLE_DOC_OPTIONS;
  } else if (category === 'data') {
    options = isMulti ? MULTI_DATA_OPTIONS : SINGLE_DATA_OPTIONS;
  } else if (category === 'archive') {
    options = isMulti ? MULTI_ARCHIVE_OPTIONS : SINGLE_ARCHIVE_OPTIONS;
  } else if (category === 'mixed') {
    const canCombinePdf = files.every(
      (f) => f.category === 'image' || f.category === 'pdf' || f.category === 'document' || f.category === 'data',
    );
    options = [
      ...(canCombinePdf
        ? [
            {
              id: 'mix-pdf',
              label: '1 PDF',
              icon: 'merge' as const,
              accent: 'mixed' as const,
              hint: 'Combine all pages',
              actionId: 'mixed.combineToPdf',
              requiresReorder: true,
            },
          ]
        : []),
      {
        id: 'mix-compress',
        label: 'Smart Shrink',
        icon: 'sparkles',
        accent: 'mixed',
        hint: 'Best compressor each',
        actionId: 'mixed.smartCompress',
      },
      {
        id: 'mix-archive',
        label: 'Archive',
        icon: 'archive',
        accent: 'archive',
        hint: 'Pack all files',
        subOptions: [
          { id: 'mx-zip', label: 'ZIP', actionId: 'archive.create', params: { format: 'zip' } },
          { id: 'mx-tgz', label: 'TAR.GZ', actionId: 'archive.create', params: { format: 'tar.gz' } },
        ],
      },
      {
        id: 'mix-copy',
        label: 'Copy Paths',
        icon: 'copy',
        accent: 'mixed',
        hint: 'Copy to clipboard',
        actionId: 'system.copyPaths',
      },
    ];
  } else {
    options = [
      {
        id: 'oth-zip',
        label: 'ZIP Archive',
        icon: 'archive',
        accent: 'archive',
        hint: 'Compress into ZIP',
        actionId: 'archive.create',
        params: { format: 'zip' },
      },
      {
        id: 'oth-copy',
        label: 'Copy Paths',
        icon: 'copy',
        accent: 'other',
        hint: 'Copy to clipboard',
        actionId: 'system.copyPaths',
      },
    ];
  }

  return {
    badgeTitle,
    badgeSubtitle,
    category,
    count,
    totalBytes,
    options,
  };
}
