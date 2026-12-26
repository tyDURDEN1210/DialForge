import type { AppSettings, ExecuteActionPayload, FileItem } from '../src/shared/types';
import type { EngineResult } from './engines/imageEngine';
import {
  combineImages,
  compressImages,
  convertImages,
  mergeImagesToPdf,
  ocrImages,
  resizeImages,
  stripExifImages,
  upscaleImages,
} from './engines/imageEngine';
import {
  compressAudio,
  compressVideo,
  convertAudio,
  convertVideo,
  extractAudioFromVideo,
  mergeAudio,
  mergeVideos,
  muteVideo,
  normalizeAudio,
  trimSilenceAudio,
  videoToGif,
} from './engines/mediaEngine';
import { transcribeMediaFiles } from './engines/transcribeEngine';
import {
  combineMixedToPdf,
  compressPdf,
  convertDataFiles,
  convertDocuments,
  docsToPdf,
  mergePdfs,
  mergeTables,
  ocrPdf,
  pdfExtractText,
  pdfToDocx,
  pdfToImages,
  splitPdf,
} from './engines/documentEngine';
import { createArchive, extractArchive, peekArchive, repackArchive } from './engines/archiveEngine';

export async function runDialAction(
  payload: ExecuteActionPayload,
  settings: AppSettings,
  onProgress: (stage: string, percent: number) => void,
  copyPathsHandler?: (paths: string[]) => void,
): Promise<EngineResult> {
  const { actionId, files, params = {} } = payload;

  switch (actionId) {
    // IMAGES
    case 'image.convert':
      return convertImages(files, String(params.format || 'png'), settings, onProgress);
    case 'image.compress':
      return compressImages(files, (params.preset as 'light' | 'balanced' | 'tiny') || 'balanced', settings, onProgress);
    case 'image.upscale':
      return upscaleImages(files, (params.mode as '2x_ai' | '4x_ai' | '2x_crisp') || '2x_ai', settings, onProgress);
    case 'image.resize':
      return resizeImages(files, (params.preset as '50pct' | '1080p' | 'square') || '1080p', settings, onProgress);
    case 'image.stripExif':
      return stripExifImages(files, settings, onProgress);
    case 'image.ocr':
      return ocrImages(files, settings, onProgress);
    case 'image.mergeToPdf':
      return mergeImagesToPdf(files, settings, onProgress);
    case 'image.combine':
      return combineImages(files, (params.mode as 'gif' | 'strip') || 'gif', settings, onProgress);

    // AUDIO
    case 'audio.convert':
      return convertAudio(files, String(params.format || 'mp3'), settings, onProgress);
    case 'audio.compress':
      return compressAudio(files, (params.preset as '128k' | '64k_voice') || '128k', settings, onProgress);
    case 'audio.normalize':
      return normalizeAudio(files, settings, onProgress);
    case 'audio.trimSilence':
      return trimSilenceAudio(files, settings, onProgress);
    case 'audio.merge':
      return mergeAudio(files, settings, onProgress);

    // VIDEO
    case 'video.convert':
      return convertVideo(files, String(params.format || 'mp4'), settings, onProgress);
    case 'video.compress':
      return compressVideo(files, (params.preset as '10mb' | 'balanced' | 'hq') || 'balanced', settings, onProgress);
    case 'video.extractAudio':
      return extractAudioFromVideo(files, String(params.format || 'mp3'), settings, onProgress);
    case 'video.toGif':
      return videoToGif(files, (params.preset as 'smooth' | 'small') || 'smooth', settings, onProgress);
    case 'video.mute':
      return muteVideo(files, settings, onProgress);
    case 'video.merge':
      return mergeVideos(files, settings, onProgress);

    // AI TRANSCRIPTION (Audio & Video)
    case 'media.transcribe':
      return transcribeMediaFiles(files, (params.format as 'txt' | 'srt' | 'md') || 'txt', settings, onProgress);

    // PDF
    case 'pdf.merge':
      return mergePdfs(files, settings, onProgress);
    case 'pdf.split':
      return splitPdf(files[0], (params.mode as 'all' | 'halves') || 'all', settings, onProgress);
    case 'pdf.compress':
      return compressPdf(files, (params.preset as 'screen' | 'ebook' | 'print') || 'ebook', settings, onProgress);
    case 'pdf.toImages':
      return pdfToImages(files, (params.format as 'png' | 'jpg' | 'long') || 'png', settings, onProgress);
    case 'pdf.extractText':
      return pdfExtractText(files, (params.format as 'txt' | 'md') || 'txt', settings, onProgress);
    case 'pdf.toDocx':
      return pdfToDocx(files, settings, onProgress);
    case 'pdf.ocr':
      return ocrPdf(files, settings, onProgress);

    // DOCUMENTS & DATA
    case 'doc.toPdf':
      return docsToPdf(files, settings, onProgress);
    case 'doc.convert':
      return convertDocuments(files, (params.format as 'md' | 'txt' | 'html' | 'docx') || 'md', settings, onProgress);
    case 'data.convert':
      return convertDataFiles(files, (params.format as 'csv' | 'json' | 'xlsx' | 'html') || 'csv', settings, onProgress);
    case 'data.merge':
      return mergeTables(files, settings, onProgress);

    // ARCHIVES
    case 'archive.create':
      return createArchive(files, String(params.format || 'zip'), settings, onProgress);
    case 'archive.extract':
      return extractArchive(files, (params.mode as 'here' | 'folder') || 'folder', settings, onProgress);
    case 'archive.repack':
      return repackArchive(files[0], String(params.format || 'zip'), settings, onProgress);
    case 'archive.peek':
      return peekArchive(files[0], settings, onProgress);

    // MIXED / SYSTEM
    case 'mixed.combineToPdf':
      return combineMixedToPdf(files, settings, onProgress);
    case 'mixed.smartCompress':
      return smartCompressMixed(files, settings, onProgress);
    case 'system.copyPaths': {
      const joined = files.map((f) => f.path).join('\n');
      copyPathsHandler?.(files.map((f) => f.path));
      return {
        outputPaths: [],
        inputTotalBytes: 0,
        outputTotalBytes: 0,
        detail: `Copied ${files.length} path(s) to clipboard`,
        textPreview: joined,
      };
    }

    default:
      throw new Error(`Unknown action: ${actionId}`);
  }
}

async function smartCompressMixed(
  files: FileItem[],
  settings: AppSettings,
  onProgress: (stage: string, percent: number) => void,
): Promise<EngineResult> {
  const imgs = files.filter((f) => f.category === 'image');
  const auds = files.filter((f) => f.category === 'audio');
  const vids = files.filter((f) => f.category === 'video');
  const pdfs = files.filter((f) => f.category === 'pdf');
  const others = files.filter((f) => !['image', 'audio', 'video', 'pdf'].includes(f.category));

  const outputPaths: string[] = [];
  let inTotal = 0;
  let outTotal = 0;

  const groups: Array<Promise<EngineResult>> = [];
  if (imgs.length) groups.push(compressImages(imgs, 'balanced', settings, onProgress));
  if (auds.length) groups.push(compressAudio(auds, '128k', settings, onProgress));
  if (vids.length) groups.push(compressVideo(vids, 'balanced', settings, onProgress));
  if (pdfs.length) groups.push(compressPdf(pdfs, 'ebook', settings, onProgress));
  if (others.length) groups.push(createArchive(others, 'zip', settings, onProgress));

  for (const p of groups) {
    const res = await p;
    outputPaths.push(...res.outputPaths);
    inTotal += res.inputTotalBytes;
    outTotal += res.outputTotalBytes;
  }

  return {
    outputPaths,
    inputTotalBytes: inTotal,
    outputTotalBytes: outTotal,
    detail: `Smart-compressed ${files.length} mixed file(s)`,
  };
}
