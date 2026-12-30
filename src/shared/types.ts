export type FileCategory =
  | 'image'
  | 'audio'
  | 'video'
  | 'pdf'
  | 'document'
  | 'data'
  | 'archive'
  | 'other';

export type OutputMode = 'same_folder' | 'converted_subfolder';

export type WhisperModelId =
  | 'onnx-community/whisper-tiny.en'
  | 'onnx-community/whisper-tiny'
  | 'onnx-community/whisper-base'
  | 'onnx-community/whisper-small';

export interface FileItem {
  path: string;
  name: string;
  ext: string; // lowercase without dot
  size: number;
  isDirectory?: boolean;
  category: FileCategory;
}

export type DialIconKey =
  | 'convert'
  | 'compress'
  | 'upscale'
  | 'resize'
  | 'shield'
  | 'ocr'
  | 'merge'
  | 'gif'
  | 'archive'
  | 'mic'
  | 'volume'
  | 'scissors'
  | 'music'
  | 'mute'
  | 'fileText'
  | 'fileWord'
  | 'images'
  | 'split'
  | 'table'
  | 'folderOpen'
  | 'eye'
  | 'copy'
  | 'sparkles'
  | 'layers';

export interface SubOption {
  id: string;
  label: string;
  hint?: string;
  actionId: string;
  params?: Record<string, string | number | boolean>;
  requiresReorder?: boolean;
}

export interface DialOption {
  id: string;
  label: string;
  icon: DialIconKey;
  accent: FileCategory | 'mixed';
  actionId?: string;
  params?: Record<string, string | number | boolean>;
  hint?: string;
  requiresReorder?: boolean;
  subOptions?: SubOption[];
}

export interface ResolvedDial {
  badgeTitle: string;     // e.g. "1 • PNG" or "3 • MIXED"
  badgeSubtitle: string;  // e.g. "2.4 MB" or "4 files · 18.2 MB"
  category: FileCategory | 'mixed';
  count: number;
  totalBytes: number;
  options: DialOption[];
}

export interface AppSettings {
  hotkey: string;
  outputMode: OutputMode;
  subfolderName: string;
  whisperModel: WhisperModelId;
  contextMenuEnabled: boolean;
  showDropOrb: boolean;
  ffmpegPath: string;
}

export interface ModelStatus {
  whisperModels: Array<{
    id: WhisperModelId;
    label: string;
    sizeLabel: string;
    installed: boolean;
    active: boolean;
  }>;
  realEsrgan: {
    installed: boolean;
    path: string;
    version: string;
  };
  ffmpeg: {
    available: boolean;
    path: string;
  };
  magick: {
    available: boolean;
    path: string;
  };
}

export interface JobProgress {
  jobId: string;
  title: string;
  stage: string;
  percent: number; // 0..100 or -1 for indeterminate
  status: 'running' | 'done' | 'error';
  elapsedMs: number;
  detail?: string;
  outputPaths?: string[];
  inputTotalBytes?: number;
  outputTotalBytes?: number;
  textPreview?: string;
  error?: string;
}

export interface ExecuteActionPayload {
  actionId: string;
  files: FileItem[];
  params?: Record<string, string | number | boolean>;
  label?: string;
}

export interface ReorderRequest {
  actionId: string;
  files: FileItem[];
  params?: Record<string, string | number | boolean>;
  label: string;
}

export interface DialOpenPayload {
  files: FileItem[];
  holdMode: boolean;
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  title: string;
  notes: string;
  downloadUrl: string;
  releaseUrl: string;
  assetName: string;
  assetSize: number;
}

export interface UpdateCheckResult {
  status: 'available' | 'up-to-date' | 'error';
  info?: UpdateInfo;
  error?: string;
}

export interface DialForgeAPI {
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  getAppVersion: () => Promise<string>;
  getModelStatus: () => Promise<ModelStatus>;
  downloadFfmpeg: () => Promise<{ ok: boolean; error?: string }>;
  downloadRealEsrgan: () => Promise<{ ok: boolean; error?: string }>;
  preloadWhisperModel: (modelId: WhisperModelId) => Promise<{ ok: boolean; error?: string }>;
  downloadAllEngines: () => Promise<{ ok: boolean; installed: string[]; errors: string[] }>;
  onModelProgress: (cb: (data: { target: string; percent: number; stage: string }) => void) => () => void;

  getDialFiles: () => Promise<FileItem[]>;
  onDialFiles: (cb: (files: FileItem[]) => void) => () => void;
  onDialOpen: (cb: (payload: DialOpenPayload) => void) => () => void;
  onHotkeyReleased: (cb: () => void) => () => void;
  pauseHotkey: () => void;
  resumeHotkey: () => void;
  closeDial: () => void;
  openFilePicker: () => Promise<FileItem[]>;
  inspectPaths: (paths: string[]) => Promise<FileItem[]>;
  openDialWithFiles: (files: FileItem[]) => Promise<void>;

  executeAction: (payload: ExecuteActionPayload) => Promise<void>;
  onJobProgress: (cb: (progress: JobProgress) => void) => () => void;
  getLatestToast: () => Promise<JobProgress | null>;
  dismissToast: () => void;
  openPath: (targetPath: string) => Promise<void>;
  showInFolder: (targetPath: string) => Promise<void>;
  copyToClipboard: (text: string) => Promise<void>;
  undoJobOutputs: (paths: string[]) => Promise<{ ok: boolean; deleted: number }>;

  getReorderRequest: () => Promise<ReorderRequest | null>;
  onReorderRequest: (cb: (req: ReorderRequest) => void) => () => void;
  submitReorder: (req: ReorderRequest) => Promise<void>;
  cancelReorder: () => void;

  toggleDropOrb: (show: boolean) => Promise<void>;
  toggleContextMenu: (enabled: boolean) => Promise<{ ok: boolean; enabled: boolean; error?: string }>;
  openSettings: () => Promise<void>;
  setOrbIgnoreMouse: (ignore: boolean) => void;
  moveOrbBy: (dx: number, dy: number) => void;
  onHotkeyStatus: (cb: (info: { hotkey: string; registered: boolean }) => void) => () => void;
  getPathForFile: (file: File) => string;

  getUpdateInfo: () => Promise<UpdateInfo | null>;
  checkForUpdatesNow: () => Promise<UpdateCheckResult>;
  onUpdateAvailable: (cb: (info: UpdateInfo) => void) => () => void;
  onUpdateProgress: (cb: (p: { percent: number; stage: string }) => void) => () => void;
  downloadAndInstallUpdate: () => Promise<{ ok: boolean; error?: string }>;
  dismissUpdate: () => void;
  openUpdateReleasePage: () => Promise<void>;
}

declare global {
  interface Window {
    dialforge?: DialForgeAPI;
  }
}
