import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AppSettings,
  DialForgeAPI,
  DialOpenPayload,
  ExecuteActionPayload,
  FileItem,
  JobProgress,
  ReorderRequest,
  UpdateInfo,
  WhisperModelId,
} from '../src/shared/types';

function subscribe<T>(channel: string, cb: (data: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, data: T) => cb(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: DialForgeAPI = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  getModelStatus: () => ipcRenderer.invoke('models:status'),
  downloadFfmpeg: () => ipcRenderer.invoke('models:downloadFfmpeg'),
  downloadRealEsrgan: () => ipcRenderer.invoke('models:downloadEsrgan'),
  preloadWhisperModel: (modelId: WhisperModelId) => ipcRenderer.invoke('models:preloadWhisper', modelId),
  downloadAllEngines: () => ipcRenderer.invoke('models:downloadAll'),
  onModelProgress: (cb) => subscribe('models:progress', cb),

  getDialFiles: () => ipcRenderer.invoke('dial:getFiles'),
  onDialFiles: (cb) => subscribe<FileItem[]>('dial:files', cb),
  onDialOpen: (cb) => subscribe<DialOpenPayload>('dial:open', cb),
  onHotkeyReleased: (cb) => subscribe<void>('dial:hotkeyReleased', () => cb()),
  pauseHotkey: () => ipcRenderer.send('hotkey:pause'),
  resumeHotkey: () => ipcRenderer.send('hotkey:resume'),
  closeDial: () => ipcRenderer.send('dial:close'),
  openFilePicker: () => ipcRenderer.invoke('files:pick'),
  inspectPaths: (paths: string[]) => ipcRenderer.invoke('files:inspect', paths),
  openDialWithFiles: (files: FileItem[]) => ipcRenderer.invoke('dial:openWithFiles', files),

  executeAction: (payload: ExecuteActionPayload) => ipcRenderer.invoke('job:execute', payload),
  onJobProgress: (cb) => subscribe<JobProgress>('job:progress', cb),
  getLatestToast: () => ipcRenderer.invoke('toast:latest'),
  dismissToast: () => ipcRenderer.send('toast:dismiss'),
  openPath: (targetPath: string) => ipcRenderer.invoke('shell:openPath', targetPath),
  showInFolder: (targetPath: string) => ipcRenderer.invoke('shell:showInFolder', targetPath),
  copyToClipboard: (text: string) => ipcRenderer.invoke('clipboard:write', text),
  undoJobOutputs: (paths: string[]) => ipcRenderer.invoke('job:undo', paths),

  getReorderRequest: () => ipcRenderer.invoke('reorder:get'),
  onReorderRequest: (cb) => subscribe<ReorderRequest>('reorder:data', cb),
  submitReorder: (req: ReorderRequest) => ipcRenderer.invoke('reorder:submit', req),
  cancelReorder: () => ipcRenderer.send('reorder:cancel'),

  toggleDropOrb: (show: boolean) => ipcRenderer.invoke('orb:toggle', show),
  toggleContextMenu: (enabled: boolean) => ipcRenderer.invoke('contextMenu:toggle', enabled),
  openSettings: () => ipcRenderer.invoke('settings:open'),
  setOrbIgnoreMouse: (ignore: boolean) => ipcRenderer.send('orb:ignoreMouse', ignore),
  moveOrbBy: (dx: number, dy: number) => ipcRenderer.send('orb:moveBy', { dx, dy }),
  onHotkeyStatus: (cb) => subscribe<{ hotkey: string; registered: boolean }>('hotkey:status', cb),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },

  getUpdateInfo: () => ipcRenderer.invoke('update:getInfo'),
  checkForUpdatesNow: () => ipcRenderer.invoke('update:checkNow'),
  onUpdateAvailable: (cb) => subscribe<UpdateInfo>('update:available', cb),
  onUpdateProgress: (cb) => subscribe<{ percent: number; stage: string }>('update:progress', cb),
  downloadAndInstallUpdate: () => ipcRenderer.invoke('update:downloadAndInstall'),
  dismissUpdate: () => ipcRenderer.send('update:dismiss'),
  openUpdateReleasePage: () => ipcRenderer.invoke('update:openReleasePage'),
};

contextBridge.exposeInMainWorld('dialforge', api);
