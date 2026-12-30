import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  shell,
  Tray,
} from 'electron';
import path from 'node:path';
import type {
  AppSettings,
  ExecuteActionPayload,
  FileItem,
  JobProgress,
  ReorderRequest,
  UpdateInfo,
  WhisperModelId,
} from '../src/shared/types';
import { getSettings, initSettingsStore, updateSettings } from './settingsStore';
import { NativeHelper, type SelectionSnapshot } from './nativeHelper';
import { registerContextMenu, unregisterContextMenu } from './contextMenu';
import { downloadAllMissingEngines, downloadFfmpeg, downloadRealEsrgan, getModelStatus } from './modelManager';
import { inspectFilePaths } from './utils';
import { runDialAction } from './jobRunner';
import { getWhisperPipeline } from './engines/transcribeEngine';
import { checkForUpdatesDetailed, downloadAndLaunchUpdate } from './updater';

const devServerUrl = process.env.VITE_DEV_SERVER_URL;
const nativeHelper = new NativeHelper();

let tray: Tray | null = null;
let settingsWin: BrowserWindow | null = null;
let dialWin: BrowserWindow | null = null;
let toastWin: BrowserWindow | null = null;
let reorderWin: BrowserWindow | null = null;
let orbWin: BrowserWindow | null = null;
let updateWin: BrowserWindow | null = null;

let currentDialFiles: FileItem[] = [];
let dialHoldMode = false;
let dialReleaseHideTimer: NodeJS.Timeout | null = null;
let latestToast: JobProgress | null = null;
let toastHideTimer: NodeJS.Timeout | null = null;
let currentReorder: ReorderRequest | null = null;
let pendingUpdate: UpdateInfo | null = null;
let promptedVersion: string | null = null;
let lastSilentCheckAt = 0;
let updateCheckInterval: NodeJS.Timeout | null = null;
let updateStartupTimer: NodeJS.Timeout | null = null;
let lastHotkeyRegistered = true;

function getRendererUrl(hash: string): string {
  if (devServerUrl) {
    return `${devServerUrl}/#${hash}`;
  }
  return `file://${path.join(__dirname, '..', 'dist', 'index.html')}#${hash}`;
}

function getPreloadPath(): string {
  return path.join(__dirname, 'preload.cjs');
}

function createTrayIconSvg(): Electron.NativeImage {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="14" fill="#0f172a" stroke="#38bdf8" stroke-width="3"/>
    <circle cx="16" cy="16" r="5" fill="#fbbf24"/>
    <path d="M16 2v5M16 25v5M2 16h5M25 16h5" stroke="#a78bfa" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`;
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return nativeImage.createFromDataURL(dataUrl);
}

function broadcast(channel: string, data: unknown): void {
  for (const win of [settingsWin, dialWin, toastWin, reorderWin, orbWin, updateWin]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, data);
    }
  }
}

function createSettingsWindow(): BrowserWindow {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    runSilentUpdateCheck(false).catch(() => {});
    return settingsWin;
  }
  settingsWin = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 880,
    minHeight: 600,
    title: 'DialForge',
    autoHideMenuBar: true,
    backgroundColor: '#e5dfd1',
    icon: createTrayIconSvg(),
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: true,
    },
  });
  settingsWin.loadURL(getRendererUrl('settings'));
  settingsWin.on('close', (e) => {
    if (!(app as unknown as { isQuitting?: boolean }).isQuitting) {
      e.preventDefault();
      settingsWin?.hide();
    }
  });
  settingsWin.webContents.on('did-finish-load', () => {
    settingsWin?.webContents.send('hotkey:status', {
      hotkey: getSettings().hotkey,
      registered: lastHotkeyRegistered,
    });
  });
  return settingsWin;
}

function createDialWindow(): BrowserWindow {
  if (dialWin && !dialWin.isDestroyed()) return dialWin;
  dialWin = new BrowserWindow({
    width: 520,
    height: 520,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: true,
    },
  });
  dialWin.setAlwaysOnTop(true, 'pop-up-menu');
  dialWin.loadURL(getRendererUrl('dial'));
  dialWin.on('blur', () => {
    // Only auto-hide on blur when opened in click/toggle mode (holdMode uses WM_KEYUP)
    if (!dialHoldMode) {
      dialWin?.hide();
    }
  });
  return dialWin;
}

function hideDial(): void {
  if (dialReleaseHideTimer) {
    clearTimeout(dialReleaseHideTimer);
    dialReleaseHideTimer = null;
  }
  dialHoldMode = false;
  if (dialWin && !dialWin.isDestroyed() && dialWin.isVisible()) {
    dialWin.hide();
  }
}

function positionAndShowDial(
  files: FileItem[],
  options?: { holdMode?: boolean; anchorDip?: { x: number; y: number } },
): void {
  if (dialReleaseHideTimer) {
    clearTimeout(dialReleaseHideTimer);
    dialReleaseHideTimer = null;
  }

  currentDialFiles = files;
  const holdMode = Boolean(options?.holdMode);
  dialHoldMode = holdMode;

  const win = createDialWindow();
  const center = options?.anchorDip || screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(center);
  const wa = display.workArea;

  let x = Math.round(center.x - 260);
  let y = Math.round(center.y - 260);
  x = Math.max(wa.x, Math.min(wa.x + wa.width - 520, x));
  y = Math.max(wa.y, Math.min(wa.y + wa.height - 520, y));

  win.setPosition(x, y);
  win.webContents.send('dial:open', { files, holdMode });
  win.webContents.send('dial:files', files);

  if (holdMode) {
    // Do NOT steal focus from Desktop/Explorer while holding hotkey
    win.showInactive();
  } else {
    win.show();
    win.focus();
  }
}

function createToastWindow(): BrowserWindow {
  if (toastWin && !toastWin.isDestroyed()) return toastWin;
  toastWin = new BrowserWindow({
    width: 390,
    height: 165,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    focusable: false,
    hasShadow: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: true,
    },
  });
  toastWin.setAlwaysOnTop(true, 'floating');
  toastWin.loadURL(getRendererUrl('toast'));
  return toastWin;
}

function showToast(progress: JobProgress, autoHideMs?: number): void {
  latestToast = progress;
  const win = createToastWindow();
  const wa = screen.getPrimaryDisplay().workArea;
  win.setPosition(wa.x + wa.width - 398, wa.y + wa.height - 172);
  win.webContents.send('job:progress', progress);
  if (!win.isVisible()) win.showInactive();

  if (toastHideTimer) {
    clearTimeout(toastHideTimer);
    toastHideTimer = null;
  }
  if (progress.status === 'done' || progress.status === 'error') {
    const ms = autoHideMs ?? (progress.status === 'error' ? 9500 : 11000);
    toastHideTimer = setTimeout(() => {
      toastWin?.hide();
    }, ms);
  }
}

function openReorderWindow(req: ReorderRequest): void {
  currentReorder = req;
  if (reorderWin && !reorderWin.isDestroyed()) {
    reorderWin.webContents.send('reorder:data', req);
    reorderWin.show();
    reorderWin.focus();
    return;
  }
  reorderWin = new BrowserWindow({
    width: 480,
    height: 520,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: true,
    },
  });
  reorderWin.loadURL(getRendererUrl('reorder'));
  reorderWin.on('closed', () => {
    reorderWin = null;
  });
}

function openUpdateWindow(info: UpdateInfo): void {
  pendingUpdate = info;
  if (updateWin && !updateWin.isDestroyed()) {
    updateWin.webContents.send('update:available', info);
    updateWin.show();
    updateWin.moveTop();
    updateWin.focus();
    return;
  }
  const win = new BrowserWindow({
    width: 480,
    height: 390,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    center: true,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: true,
    },
  });
  updateWin = win;
  win.setAlwaysOnTop(true, 'pop-up-menu');
  win.webContents.once('did-finish-load', () => {
    if (win.isDestroyed()) return;
    win.webContents.send('update:available', info);
    win.show();
    win.moveTop();
    win.focus();
  });
  win.loadURL(getRendererUrl('update'));
  win.on('closed', () => {
    if (updateWin === win) updateWin = null;
  });
}

async function runSilentUpdateCheck(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastSilentCheckAt < 5 * 60 * 1000) return;
  lastSilentCheckAt = now;

  const res = await checkForUpdatesDetailed(app.getVersion());
  if (res.status !== 'available' || !res.info) return;
  pendingUpdate = res.info;
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.webContents.send('update:available', res.info);
  }
  if (promptedVersion === res.info.latestVersion) return;
  promptedVersion = res.info.latestVersion;
  openUpdateWindow(res.info);
}

function setOrbVisible(show: boolean): void {
  if (!show) {
    orbWin?.hide();
    return;
  }
  if (orbWin && !orbWin.isDestroyed()) {
    orbWin.showInactive();
    return;
  }
  const wa = screen.getPrimaryDisplay().workArea;
  orbWin = new BrowserWindow({
    width: 82,
    height: 82,
    x: wa.x + wa.width - 106,
    y: wa.y + wa.height - 230,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: true,
    },
  });
  orbWin.setAlwaysOnTop(true, 'floating');
  orbWin.loadURL(getRendererUrl('orb'));
}

function handleHotkeyDown(snap: SelectionSnapshot): void {
  if (dialWin && !dialWin.isDestroyed() && dialWin.isVisible()) return;

  const items = inspectFilePaths(snap.files);
  if (items.length === 0) {
    // NEVER open modal file dialogs from hotkey! Show subtle non-blocking toast only on Explorer/Desktop.
    if (snap.source === 'explorer' || snap.source === 'desktop') {
      showToast(
        {
          jobId: `hint_${Date.now()}`,
          title: 'DialForge',
          stage: 'No file selected — select a file on Desktop or File Explorer first.',
          percent: 0,
          status: 'done',
          elapsedMs: 0,
          detail: 'Select a file on Desktop or File Explorer, then hold your hotkey.',
        },
        2600,
      );
    }
    return;
  }

  let anchorDip: { x: number; y: number } | undefined;
  if (snap.hasAnchor) {
    try {
      anchorDip = screen.screenToDipPoint({ x: snap.anchorX, y: snap.anchorY });
    } catch {
      anchorDip = screen.getCursorScreenPoint();
    }
  } else {
    anchorDip = screen.getCursorScreenPoint();
  }

  positionAndShowDial(items, { holdMode: true, anchorDip });
}

function handleHotkeyUp(): void {
  if (!dialWin || dialWin.isDestroyed() || !dialWin.isVisible() || !dialHoldMode) return;
  dialWin.webContents.send('dial:hotkeyReleased');
  // Safety timer ensures dial hides cleanly even if renderer is slow
  if (dialReleaseHideTimer) clearTimeout(dialReleaseHideTimer);
  dialReleaseHideTimer = setTimeout(() => {
    hideDial();
  }, 140);
}

async function handleTrayPickFiles(): Promise<void> {
  const snap = await nativeHelper.queryNow(1200);
  const items = inspectFilePaths(snap.files);
  if (items.length > 0) {
    const anchorDip = snap.hasAnchor
      ? screen.screenToDipPoint({ x: snap.anchorX, y: snap.anchorY })
      : screen.getCursorScreenPoint();
    positionAndShowDial(items, { holdMode: false, anchorDip });
    return;
  }
  const picked = await dialog.showOpenDialog({
    title: 'DialForge — Select File(s)',
    properties: ['openFile', 'multiSelections'],
  });
  if (!picked.canceled && picked.filePaths.length > 0) {
    positionAndShowDial(inspectFilePaths(picked.filePaths), { holdMode: false });
  }
}

function buildTrayMenu(): void {
  if (!tray) return;
  const s = getSettings();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open DialForge & Sandbox', click: () => createSettingsWindow() },
      { label: 'Convert Files...', click: () => handleTrayPickFiles() },
      { type: 'separator' },
      {
        label: s.showDropOrb ? 'Hide Drop Orb' : 'Show Drop Orb',
        click: () => {
          const next = !getSettings().showDropOrb;
          updateSettings({ showDropOrb: next });
          setOrbVisible(next);
          buildTrayMenu();
        },
      },
      {
        label: s.contextMenuEnabled ? 'Disable Right-Click Menu' : 'Enable Right-Click Menu',
        click: () => {
          const next = !getSettings().contextMenuEnabled;
          const res = next ? registerContextMenu() : unregisterContextMenu();
          if (res.ok) updateSettings({ contextMenuEnabled: next });
          buildTrayMenu();
        },
      },
      { type: 'separator' },
      {
        label: 'Quit DialForge',
        click: () => {
          (app as unknown as { isQuitting?: boolean }).isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
}

async function dispatchJob(payload: ExecuteActionPayload): Promise<void> {
  if (payload.label?.startsWith('__reorder__:') && payload.files.length > 1) {
    openReorderWindow({
      actionId: payload.actionId,
      files: payload.files,
      params: payload.params,
      label: payload.label.slice('__reorder__:'.length) || payload.actionId,
    });
    return;
  }

  const jobId = `job_${Date.now()}`;
  const start = Date.now();
  const title = payload.label || payload.actionId;

  showToast({
    jobId,
    title,
    stage: 'Starting...',
    percent: 4,
    status: 'running',
    elapsedMs: 0,
  });

  try {
    const result = await runDialAction(
      payload,
      getSettings(),
      (stage, percent) => {
        showToast({
          jobId,
          title,
          stage,
          percent,
          status: 'running',
          elapsedMs: Date.now() - start,
        });
      },
      (paths) => clipboard.writeText(paths.join('\n')),
    );

    showToast({
      jobId,
      title,
      stage: 'Done',
      percent: 100,
      status: 'done',
      elapsedMs: Date.now() - start,
      detail: result.detail,
      outputPaths: result.outputPaths,
      inputTotalBytes: result.inputTotalBytes,
      outputTotalBytes: result.outputTotalBytes,
      textPreview: result.textPreview,
    });
  } catch (err) {
    showToast({
      jobId,
      title,
      stage: 'Failed',
      percent: 0,
      status: 'error',
      elapsedMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function registerIpc(): void {
  ipcMain.handle('settings:get', () => getSettings());
  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => {
    const prevHk = getSettings().hotkey;
    const next = updateSettings(patch);
    if (patch.hotkey && patch.hotkey !== prevHk) {
      nativeHelper.setHotkey(patch.hotkey);
    }
    buildTrayMenu();
    return next;
  });

  ipcMain.handle('app:version', () => app.getVersion());

  ipcMain.handle('models:status', () => {
    const s = getSettings();
    return getModelStatus(s.whisperModel, s.ffmpegPath);
  });

  ipcMain.handle('models:downloadFfmpeg', async () => {
    return downloadFfmpeg((percent, stage) => {
      broadcast('models:progress', { target: 'FFmpeg', percent, stage });
    });
  });

  ipcMain.handle('models:downloadEsrgan', async () => {
    return downloadRealEsrgan((percent, stage) => {
      broadcast('models:progress', { target: 'Real-ESRGAN', percent, stage });
    });
  });

  ipcMain.handle('models:preloadWhisper', async (_e, modelId: WhisperModelId) => {
    try {
      await getWhisperPipeline(modelId, (stage, percent) => {
        broadcast('models:progress', { target: modelId, percent, stage });
      });
      broadcast('models:progress', { target: modelId, percent: 100, stage: 'Whisper ready!' });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('models:downloadAll', async () => {
    const s = getSettings();
    return downloadAllMissingEngines(
      s.whisperModel,
      s.ffmpegPath,
      async (modelId, onStep) => {
        await getWhisperPipeline(modelId, onStep);
      },
      (percent, stage) => {
        broadcast('models:progress', { target: 'All Engines', percent, stage });
      },
    );
  });

  ipcMain.handle('dial:getFiles', () => currentDialFiles);
  ipcMain.on('dial:close', () => hideDial());
  ipcMain.handle('dial:openWithFiles', (_e, files: FileItem[]) => {
    positionAndShowDial(files, { holdMode: false });
  });

  ipcMain.on('hotkey:pause', () => nativeHelper.pause());
  ipcMain.on('hotkey:resume', () => nativeHelper.resume());

  ipcMain.handle('files:pick', async () => {
    const picked = await dialog.showOpenDialog({
      title: 'DialForge — Select File(s)',
      properties: ['openFile', 'multiSelections'],
    });
    if (picked.canceled) return [];
    return inspectFilePaths(picked.filePaths);
  });
  ipcMain.handle('files:inspect', (_e, paths: string[]) => inspectFilePaths(paths));

  ipcMain.handle('job:execute', async (_e, payload: ExecuteActionPayload) => {
    dispatchJob(payload).catch(() => {});
  });
  ipcMain.handle('toast:latest', () => latestToast);
  ipcMain.on('toast:dismiss', () => toastWin?.hide());
  ipcMain.handle('shell:openPath', async (_e, targetPath: string) => {
    await shell.openPath(targetPath);
  });
  ipcMain.handle('shell:showInFolder', async (_e, targetPath: string) => {
    shell.showItemInFolder(targetPath);
  });
  ipcMain.handle('clipboard:write', (_e, text: string) => {
    clipboard.writeText(text);
  });
  ipcMain.handle('job:undo', async (_e, paths: string[]) => {
    let deleted = 0;
    for (const p of paths) {
      try {
        await shell.trashItem(p);
        deleted++;
      } catch {
        // ignore missing
      }
    }
    return { ok: deleted > 0, deleted };
  });

  ipcMain.handle('reorder:get', () => currentReorder);
  ipcMain.handle('reorder:submit', (_e, req: ReorderRequest) => {
    reorderWin?.close();
    currentReorder = null;
    dispatchJob({ actionId: req.actionId, files: req.files, params: req.params, label: req.label }).catch(() => {});
  });
  ipcMain.on('reorder:cancel', () => {
    reorderWin?.close();
    currentReorder = null;
  });

  ipcMain.handle('orb:toggle', (_e, show: boolean) => setOrbVisible(show));
  ipcMain.on('orb:ignoreMouse', (_e, ignore: boolean) => orbWin?.setIgnoreMouseEvents(ignore, { forward: true }));
  ipcMain.on('orb:moveBy', (_e, { dx, dy }: { dx: number; dy: number }) => {
    if (!orbWin || orbWin.isDestroyed()) return;
    const [x, y] = orbWin.getPosition();
    orbWin.setPosition(Math.round(x + dx), Math.round(y + dy));
  });

  ipcMain.handle('contextMenu:toggle', (_e, enabled: boolean) => {
    const res = enabled ? registerContextMenu() : unregisterContextMenu();
    if (res.ok) {
      updateSettings({ contextMenuEnabled: enabled });
      buildTrayMenu();
      return { ok: true, enabled };
    }
    return { ok: false, enabled: getSettings().contextMenuEnabled, error: res.error };
  });

  ipcMain.handle('settings:open', () => {
    createSettingsWindow();
  });

  ipcMain.handle('update:getInfo', () => pendingUpdate);
  ipcMain.handle('update:checkNow', async () => {
    lastSilentCheckAt = Date.now();
    const res = await checkForUpdatesDetailed(app.getVersion());
    if (res.status === 'available' && res.info) {
      pendingUpdate = res.info;
      promptedVersion = res.info.latestVersion;
      openUpdateWindow(res.info);
    }
    return res;
  });
  ipcMain.on('update:dismiss', () => {
    updateWin?.close();
  });
  ipcMain.handle('update:openReleasePage', async () => {
    if (pendingUpdate?.releaseUrl) {
      await shell.openExternal(pendingUpdate.releaseUrl);
    }
  });
  ipcMain.handle('update:downloadAndInstall', async () => {
    if (!pendingUpdate) {
      return { ok: false, error: 'No update info available.' };
    }
    const res = await downloadAndLaunchUpdate(pendingUpdate, (percent, stage) => {
      if (updateWin && !updateWin.isDestroyed()) {
        updateWin.webContents.send('update:progress', { percent, stage });
      }
    });
    if (res.ok) {
      (app as unknown as { isQuitting?: boolean }).isQuitting = true;
      setTimeout(() => app.quit(), 450);
    }
    return res;
  });
}

function extractCliFileArgs(argv: string[]): string[] {
  return argv
    .slice(app.isPackaged ? 1 : 2)
    .filter((a) => a && !a.startsWith('--') && !a.startsWith('-') && !a.endsWith('.cjs') && !a.endsWith('.js'));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const cliFiles = inspectFilePaths(extractCliFileArgs(argv));
    if (cliFiles.length > 0) {
      positionAndShowDial(cliFiles, { holdMode: false });
    } else {
      createSettingsWindow();
    }
  });

  app.whenReady().then(() => {
    const s = initSettingsStore(app.getPath('userData'));
    registerIpc();

    nativeHelper.on('status', (info: { hotkey: string; registered: boolean }) => {
      lastHotkeyRegistered = info.registered;
      broadcast('hotkey:status', info);
    });
    nativeHelper.on('hotkey-down', (snap: SelectionSnapshot) => {
      handleHotkeyDown(snap);
    });
    nativeHelper.on('hotkey-up', () => {
      handleHotkeyUp();
    });
    nativeHelper.start(s.hotkey);

    tray = new Tray(createTrayIconSvg());
    tray.setToolTip('DialForge — Universal File Converter');
    tray.on('double-click', () => createSettingsWindow());
    buildTrayMenu();

    createDialWindow();
    createToastWindow();
    if (s.showDropOrb) setOrbVisible(true);

    const cliFiles = inspectFilePaths(extractCliFileArgs(process.argv));
    if (cliFiles.length > 0) {
      positionAndShowDial(cliFiles, { holdMode: false });
    } else {
      createSettingsWindow();
    }

    updateStartupTimer = setTimeout(() => {
      runSilentUpdateCheck(true).catch(() => {});
    }, 3000);
    updateCheckInterval = setInterval(() => {
      runSilentUpdateCheck(true).catch(() => {});
    }, 12 * 60 * 60 * 1000);
  });

  app.on('will-quit', () => {
    if (updateStartupTimer) clearTimeout(updateStartupTimer);
    if (updateCheckInterval) clearInterval(updateCheckInterval);
    nativeHelper.dispose();
  });
}
