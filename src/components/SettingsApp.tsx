import React, { useEffect, useState } from 'react';
import {
  Cpu,
  Disc3,
  Download,
  FileAudio,
  FileImage,
  FileStack,
  FileText,
  Film,
  FolderUp,
  Keyboard,
  Layers,
  Mic,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  Archive,
} from 'lucide-react';
import type { AppSettings, FileItem, ModelStatus, WhisperModelId } from '../shared/types';
import { buildFileItem, formatBytes } from '../shared/dialResolver';
import { RadialDial } from './RadialDial';

interface PresetGroup {
  id: string;
  label: string;
  icon: React.ReactNode;
  files: FileItem[];
}

const PRESETS: PresetGroup[] = [
  {
    id: 'img-1',
    label: '1 Image',
    icon: <FileImage size={13} />,
    files: [buildFileItem('C:\\Users\\Demo\\hero-photo.png', 4_820_000)],
  },
  {
    id: 'img-3',
    label: '3 Images',
    icon: <Layers size={13} />,
    files: [
      buildFileItem('C:\\Users\\Demo\\slide-1.png', 1_250_000),
      buildFileItem('C:\\Users\\Demo\\slide-2.jpg', 980_000),
      buildFileItem('C:\\Users\\Demo\\slide-3.webp', 640_000),
    ],
  },
  {
    id: 'aud-1',
    label: '1 Audio',
    icon: <FileAudio size={13} />,
    files: [buildFileItem('C:\\Users\\Demo\\voice-note.m4a', 3_420_000)],
  },
  {
    id: 'vid-1',
    label: '1 Video',
    icon: <Film size={13} />,
    files: [buildFileItem('C:\\Users\\Demo\\screen-demo.mp4', 42_500_000)],
  },
  {
    id: 'pdf-1',
    label: '1 PDF',
    icon: <FileText size={13} />,
    files: [buildFileItem('C:\\Users\\Demo\\proposal.pdf', 2_890_000)],
  },
  {
    id: 'pdf-3',
    label: '3 PDFs',
    icon: <FileStack size={13} />,
    files: [
      buildFileItem('C:\\Users\\Demo\\chapter-1.pdf', 1_100_000),
      buildFileItem('C:\\Users\\Demo\\chapter-2.pdf', 1_850_000),
      buildFileItem('C:\\Users\\Demo\\appendix.pdf', 920_000),
    ],
  },
  {
    id: 'arc-1',
    label: 'Archive',
    icon: <Archive size={13} />,
    files: [buildFileItem('C:\\Users\\Demo\\assets.zip', 18_400_000)],
  },
  {
    id: 'mixed',
    label: 'Mixed',
    icon: <Sparkles size={13} />,
    files: [
      buildFileItem('C:\\Users\\Demo\\cover.png', 2_200_000),
      buildFileItem('C:\\Users\\Demo\\brief.pdf', 1_500_000),
      buildFileItem('C:\\Users\\Demo\\notes.md', 24_000),
    ],
  },
];

const WHISPER_CHOICES: Array<{ id: WhisperModelId; label: string; desc: string }> = [
  { id: 'onnx-community/whisper-tiny.en', label: 'Tiny English', desc: 'Fastest (~40 MB)' },
  { id: 'onnx-community/whisper-tiny', label: 'Tiny Multi', desc: '99 languages (~45 MB)' },
  { id: 'onnx-community/whisper-base', label: 'Base', desc: 'Balanced (~85 MB)' },
  { id: 'onnx-community/whisper-small', label: 'Small', desc: 'High accuracy (~250 MB)' },
];

function formatKeyLabel(e: KeyboardEvent): string | null {
  const code = e.code || '';
  if (code.startsWith('Key')) return code.slice(3).toUpperCase();
  if (code.startsWith('Digit')) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  const map: Record<string, string> = {
    Space: 'Space',
    Tab: 'Tab',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backslash: '\\',
    Insert: 'Insert',
    Delete: 'Delete',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    CapsLock: 'CapsLock',
  };
  return map[code] || null;
}

function isFunctionKey(label: string | null): boolean {
  return Boolean(label && /^F([1-9]|1[0-2])$/.test(label));
}

export const SettingsApp: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>({
    hotkey: 'Alt+Q',
    outputMode: 'same_folder',
    subfolderName: 'Converted',
    whisperModel: 'onnx-community/whisper-tiny.en',
    contextMenuEnabled: false,
    showDropOrb: false,
    ffmpegPath: '',
  });
  const [modelStatus, setModelStatus] = useState<ModelStatus | null>(null);
  const [appVersion, setAppVersion] = useState('1.0.2');
  const [updateState, setUpdateState] = useState<{
    phase: 'idle' | 'checking' | 'uptodate' | 'available' | 'error';
    latest?: string;
    error?: string;
  }>({ phase: 'idle' });
  const [activePresetId, setActivePresetId] = useState<string>('img-1');
  const [sandboxFiles, setSandboxFiles] = useState<FileItem[]>(PRESETS[0].files);
  const [sandboxReal, setSandboxReal] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [actionMsg, setActionMsg] = useState<string>('');
  const [dlState, setDlState] = useState<{ target: string; percent: number; stage: string } | null>(null);
  const [hotkeyWarn, setHotkeyWarn] = useState<string>('');
  const [recordingHk, setRecordingHk] = useState(false);
  const [recordedPreview, setRecordedPreview] = useState('');
  const [hkError, setHkError] = useState('');
  const heldModsRef = React.useRef<Set<string>>(new Set());
  const maxModsRef = React.useRef<string[]>([]);

  const isElectron = Boolean(window.dialforge);

  const stopRecording = React.useCallback(() => {
    setRecordingHk(false);
    setRecordedPreview('');
    heldModsRef.current.clear();
    maxModsRef.current = [];
    window.dialforge?.resumeHotkey();
  }, []);

  const updateSetting = React.useCallback(async <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: val }));
    if (!window.dialforge) return;
    const next = await window.dialforge.updateSettings({ [key]: val });
    setSettings(next);
  }, []);

  useEffect(() => {
    if (!recordingHk) return;
    window.dialforge?.pauseHotkey();

    const commitCombo = (combo: string) => {
      updateSetting('hotkey', combo);
      setHkError('');
      setActionMsg(`Hotkey updated to ${combo} (hold to open dial).`);
      stopRecording();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setHkError('');
        stopRecording();
        return;
      }

      const mods: string[] = [];
      if (e.ctrlKey) mods.push('Ctrl');
      if (e.altKey) mods.push('Alt');
      if (e.shiftKey) mods.push('Shift');
      if (e.metaKey) mods.push('Win');

      heldModsRef.current = new Set(mods);
      if (mods.length >= maxModsRef.current.length) {
        maxModsRef.current = [...mods];
      }

      const isModKey =
        e.key === 'Control' || e.key === 'Alt' || e.key === 'Shift' || e.key === 'Meta';
      if (isModKey) {
        setRecordedPreview(mods.length ? `${mods.join('+')}+...` : 'Press keys...');
        return;
      }

      const keyLabel = formatKeyLabel(e);
      if (!keyLabel) {
        setHkError('Unsupported key. Try a letter, number, Space, or F1–F12.');
        return;
      }

      if (mods.length === 0 && !isFunctionKey(keyLabel)) {
        setHkError('Include Ctrl, Alt, or Shift — or choose a single Function key (F1–F12).');
        return;
      }

      commitCombo([...mods, keyLabel].join('+'));
    };

    const onKeyUp = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const mods: string[] = [];
      if (e.ctrlKey) mods.push('Ctrl');
      if (e.altKey) mods.push('Alt');
      if (e.shiftKey) mods.push('Shift');
      if (e.metaKey) mods.push('Win');
      heldModsRef.current = new Set(mods);

      if (mods.length === 0 && maxModsRef.current.length >= 2) {
        commitCombo(maxModsRef.current.join('+'));
      } else {
        setRecordedPreview(mods.length ? `${mods.join('+')}+...` : 'Press keys...');
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [recordingHk, stopRecording, updateSetting]);

  const refreshModels = async () => {
    if (!window.dialforge) return;
    const ms = await window.dialforge.getModelStatus();
    setModelStatus(ms);
  };

  useEffect(() => {
    if (!window.dialforge) return;
    window.dialforge.getSettings().then((s) => setSettings(s));
    window.dialforge.getAppVersion().then((v) => {
      if (v) setAppVersion(v);
    });
    refreshModels();
    const unsubModel = window.dialforge.onModelProgress((p) => {
      setDlState(p);
      if (p.percent >= 100) {
        setTimeout(() => {
          setDlState(null);
          refreshModels();
        }, 900);
      }
    });
    const unsubHk = window.dialforge.onHotkeyStatus((info) => {
      setHotkeyWarn(info.registered ? '' : `Hotkey ${info.hotkey} is already in use by another app.`);
    });
    const unsubUpd = window.dialforge.onUpdateAvailable((info) => {
      setUpdateState({ phase: 'available', latest: info.latestVersion });
    });
    return () => {
      unsubModel();
      unsubHk();
      unsubUpd();
    };
  }, []);

  const handleCheckUpdates = async () => {
    if (!window.dialforge || updateState.phase === 'checking') return;
    setUpdateState({ phase: 'checking' });
    const res = await window.dialforge.checkForUpdatesNow();
    if (res.status === 'available' && res.info) {
      setUpdateState({ phase: 'available', latest: res.info.latestVersion });
      setActionMsg(`Update v${res.info.latestVersion} available — opened update dialog.`);
    } else if (res.status === 'up-to-date') {
      setUpdateState({ phase: 'uptodate' });
      setActionMsg(`DialForge v${appVersion} is up to date.`);
      setTimeout(() => {
        setUpdateState((prev) => (prev.phase === 'uptodate' ? { phase: 'idle' } : prev));
      }, 3500);
    } else {
      setUpdateState({ phase: 'error', error: res.error });
      setActionMsg(`Update check failed: ${res.error || 'Check internet connection.'}`);
      setTimeout(() => {
        setUpdateState((prev) => (prev.phase === 'error' ? { phase: 'idle' } : prev));
      }, 4500);
    }
  };

  const handleToggleContextMenu = async () => {
    if (!window.dialforge) return;
    const res = await window.dialforge.toggleContextMenu(!settings.contextMenuEnabled);
    if (res.ok) {
      setSettings((s) => ({ ...s, contextMenuEnabled: res.enabled }));
      setActionMsg(res.enabled ? 'Added "Convert with DialForge" to Explorer right-click menu.' : 'Removed Explorer right-click menu entry.');
    } else {
      setActionMsg(res.error || 'Could not update Windows context menu.');
    }
  };

  const handlePickFiles = async () => {
    if (!window.dialforge) return;
    const picked = await window.dialforge.openFilePicker();
    if (picked.length > 0) {
      setSandboxFiles(picked);
      setSandboxReal(true);
      setActivePresetId('real');
      setActionMsg(`Loaded ${picked.length} real file(s) — click any dial wedge to run!`);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return;
    if (window.dialforge) {
      const paths = files.map((f) => window.dialforge!.getPathForFile(f)).filter(Boolean);
      const inspected = await window.dialforge.inspectPaths(paths);
      if (inspected.length) {
        setSandboxFiles(inspected);
        setSandboxReal(true);
        setActivePresetId('real');
        setActionMsg(`Ready: ${inspected.length} real file(s) loaded in dial.`);
      }
    } else {
      const mocked = files.map((f) => buildFileItem(f.name, f.size));
      setSandboxFiles(mocked);
      setSandboxReal(false);
      setActivePresetId('real');
    }
  };

  const handleDownloadFfmpeg = async () => {
    if (!window.dialforge) return;
    setDlState({ target: 'FFmpeg', percent: 2, stage: 'Downloading FFmpeg...' });
    const res = await window.dialforge.downloadFfmpeg();
    if (!res.ok) {
      setDlState(null);
      setActionMsg(res.error || 'FFmpeg download failed.');
    } else {
      setActionMsg('FFmpeg installed for Audio/Video & Whisper!');
      refreshModels();
    }
  };

  const handleDownloadEsrgan = async () => {
    if (!window.dialforge) return;
    setDlState({ target: 'Real-ESRGAN', percent: 2, stage: 'Downloading Real-ESRGAN...' });
    const res = await window.dialforge.downloadRealEsrgan();
    if (!res.ok) {
      setDlState(null);
      setActionMsg(res.error || 'Real-ESRGAN download failed.');
    } else {
      setActionMsg('Real-ESRGAN AI upscaler installed!');
      refreshModels();
    }
  };

  const handlePreloadWhisper = async () => {
    if (!window.dialforge) return;
    setDlState({ target: settings.whisperModel, percent: 2, stage: 'Fetching Whisper ONNX weights...' });
    const res = await window.dialforge.preloadWhisperModel(settings.whisperModel);
    if (!res.ok) {
      setDlState(null);
      setActionMsg(res.error || 'Whisper model download failed.');
    } else {
      setActionMsg('Whisper model ready for offline transcription.');
      refreshModels();
    }
  };

  const handleDownloadAll = async () => {
    if (!window.dialforge) return;
    setDlState({ target: 'All Engines', percent: 2, stage: 'Checking missing engines...' });
    const res = await window.dialforge.downloadAllEngines();
    setTimeout(() => {
      setDlState(null);
      refreshModels();
    }, 900);
    if (res.ok) {
      setActionMsg(res.installed.length ? `Installed: ${res.installed.join(', ')}` : 'All offline engines are already ready!');
    } else {
      setActionMsg(`Completed with issues: ${res.errors.join(' | ')}`);
    }
  };

  const activeWhisperInstalled = Boolean(
    modelStatus?.whisperModels.find((w) => w.id === settings.whisperModel)?.installed,
  );
  const missingCount = modelStatus
    ? (modelStatus.ffmpeg.available ? 0 : 1) +
      (activeWhisperInstalled ? 0 : 1) +
      (modelStatus.realEsrgan.installed ? 0 : 1)
    : 3;

  return (
    <div className="w-screen h-screen df-app-bg flex flex-col overflow-hidden">
      {/* Header bar */}
      <header
        className="flex items-center justify-between px-6 py-3.5 border-b shrink-0"
        style={{ borderColor: 'var(--card-border)' }}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 flex items-center justify-center"
            style={{
              background: '#fbbf24',
              border: '2.5px solid #18181b',
              borderRadius: 6,
              boxShadow: '3px 3px 0 #18181b',
              color: '#18181b',
            }}
          >
            <Disc3 size={20} strokeWidth={2.5} />
          </div>
          <div>
            <h1 className="text-base font-extrabold tracking-tight leading-none df-retro-caps">
              DialForge
            </h1>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Universal Dynamic Radial File Converter · Offline AI
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCheckUpdates}
          disabled={updateState.phase === 'checking'}
          className="px-2.5 py-1 text-[10.5px] font-bold df-retro-caps flex items-center gap-1.5 cursor-pointer transition-transform active:translate-y-[1px]"
          style={{
            background:
              updateState.phase === 'available'
                ? '#16a34a'
                : updateState.phase === 'uptodate'
                  ? '#bbf7d0'
                  : updateState.phase === 'error'
                    ? '#fecdd3'
                    : '#18181b',
            color:
              updateState.phase === 'available'
                ? '#faf7f0'
                : updateState.phase === 'uptodate'
                  ? '#14532d'
                  : updateState.phase === 'error'
                    ? '#881337'
                    : '#fbbf24',
            borderRadius: 4,
            border: '2px solid #18181b',
            boxShadow: '2px 2px 0 rgba(24,24,27,0.35)',
          }}
          title="Click to check GitHub Releases for updates"
        >
          {updateState.phase === 'checking' && (
            <>
              <RefreshCw size={11} className="animate-spin" /> Checking...
            </>
          )}
          {updateState.phase === 'uptodate' && (
            <>
              <CheckCircle2 size={11} /> Up to date
            </>
          )}
          {updateState.phase === 'available' && (
            <>
              <Download size={11} /> Update → v{updateState.latest}
            </>
          )}
          {updateState.phase === 'error' && (
            <>
              <RefreshCw size={11} /> Check Failed
            </>
          )}
          {updateState.phase === 'idle' && (
            <>
              <RefreshCw size={11} /> v{appVersion} · Check Updates
            </>
          )}
        </button>
      </header>

      {/* Main Split Layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: Interactive Dial Playground */}
        <section
          className="flex-[1.25] flex flex-col p-5 overflow-hidden relative"
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          {/* Preset selector chips */}
          <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {PRESETS.map((p) => {
                const active = activePresetId === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      setActivePresetId(p.id);
                      setSandboxFiles(p.files);
                      setSandboxReal(false);
                      setActionMsg('');
                    }}
                    className="df-btn px-2.5 py-1 text-[11px] font-bold flex items-center gap-1.5"
                    style={
                      active
                        ? {
                            background: '#18181b',
                            color: '#fbbf24',
                            borderColor: '#18181b',
                          }
                        : undefined
                    }
                  >
                    {p.icon} {p.label}
                  </button>
                );
              })}
            </div>

            <button
              onClick={handlePickFiles}
              className="df-btn px-3 py-1 text-[11px] font-bold flex items-center gap-1.5"
              style={{
                background: '#fbbf24',
                color: '#18181b',
              }}
            >
              <FolderUp size={13} /> Drop / Pick Files
            </button>
          </div>

          {/* Dial Stage Card */}
          <div
            className="df-card flex-1 flex flex-col items-center justify-center relative overflow-hidden p-2"
            style={{
              borderColor: dragging ? 'var(--accent-image)' : 'var(--card-border)',
              borderStyle: dragging ? 'dashed' : 'solid',
            }}
          >
            <div className="absolute top-3 left-3.5 right-3.5 flex items-center justify-between gap-2 pointer-events-none">
              <span
                className="px-2 py-0.5 text-[10px] font-bold whitespace-nowrap shrink-0"
                style={{
                  background: sandboxReal ? 'var(--accent-pdf)' : '#18181b',
                  color: sandboxReal ? '#072016' : '#f4f0e6',
                  borderRadius: 3,
                }}
              >
                {sandboxReal ? `LIVE • ${sandboxFiles.length} FILE(S)` : 'INTERACTIVE PREVIEW'}
              </span>
              <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                Hover wedges with dots to fan out sub-arcs
              </span>
            </div>

            <RadialDial
              files={sandboxFiles}
              embedded
              onExecute={(actionId, params, label, requiresReorder) => {
                if (sandboxReal && window.dialforge) {
                  window.dialforge.executeAction({
                    actionId,
                    files: sandboxFiles,
                    params,
                    label: requiresReorder && sandboxFiles.length > 1 ? `__reorder__:${label || ''}` : label,
                  });
                  setActionMsg(`Running "${label || actionId}" — check toast bottom-right.`);
                } else {
                  setActionMsg(
                    `Preview action: ${label || actionId}${params ? ` (${JSON.stringify(params)})` : ''}. Drop real files to run!`,
                  );
                }
              }}
            />

            <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate font-medium" style={{ color: 'var(--text-secondary)' }}>
                {actionMsg ||
                  `Showing dial for ${sandboxFiles.map((f) => f.name).slice(0, 2).join(', ')}${sandboxFiles.length > 2 ? ` +${sandboxFiles.length - 2} more` : ''} (${formatBytes(sandboxFiles.reduce((s, f) => s + f.size, 0))})`}
              </span>
              {!isElectron && (
                <span className="text-[10px] shrink-0 opacity-70" style={{ color: 'var(--accent-video)' }}>
                  Browser Preview Mode
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Right: Settings & Engines Panel */}
        <aside
          className="flex-[0.9] max-w-[440px] border-l overflow-y-auto df-scroll p-4 pb-6 space-y-3"
          style={{ borderColor: 'var(--card-border)' }}
        >
          {/* Trigger & Output */}
          <div className="df-card p-3.5 space-y-2.5">
            <div className="flex items-center gap-2">
              <Keyboard size={15} style={{ color: 'var(--accent-image)' }} />
              <h2 className="text-xs font-extrabold df-retro-caps">
                Triggers & Output
              </h2>
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Hold Hotkey (Desktop or File Explorer)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setHkError('');
                    if (recordingHk) {
                      stopRecording();
                    } else {
                      heldModsRef.current.clear();
                      maxModsRef.current = [];
                      setRecordedPreview('Press keys...');
                      setRecordingHk(true);
                    }
                  }}
                  onBlur={() => {
                    if (recordingHk) stopRecording();
                  }}
                  className="flex-1 px-3 py-2 text-left text-xs font-bold flex items-center justify-between cursor-pointer transition-all"
                  style={{
                    background: recordingHk ? '#fef08a' : '#ffffff',
                    border: `2.5px solid ${recordingHk ? 'var(--accent-image)' : 'var(--card-border)'}`,
                    borderRadius: 4,
                    boxShadow: '3px 3px 0 #18181b',
                    color: recordingHk ? 'var(--text-primary)' : 'var(--accent-image)',
                  }}
                  title="Click and press any key combination"
                >
                  <span>{recordingHk ? recordedPreview || 'Press keys...' : settings.hotkey}</span>
                  <span
                    className="text-[9.5px] font-semibold px-1.5 py-0.5"
                    style={{
                      background: recordingHk ? 'var(--accent-image)' : '#ede8dc',
                      color: recordingHk ? '#07131e' : 'var(--text-secondary)',
                      borderRadius: 3,
                    }}
                  >
                    {recordingHk ? 'RECORDING · ESC' : 'CLICK TO SET'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHkError('');
                    stopRecording();
                    updateSetting('hotkey', 'Alt+Q');
                  }}
                  className="df-btn p-2"
                  title="Reset to Alt+Q"
                >
                  <RotateCcw size={13} />
                </button>
              </div>
              <p className="text-[10px] mt-1.5" style={{ color: hkError ? 'var(--accent-archive)' : hotkeyWarn ? 'var(--accent-video)' : 'var(--text-muted)' }}>
                {hkError
                  ? hkError
                  : hotkeyWarn
                    ? hotkeyWarn
                    : 'Hold combo to keep dial open around selected file · Release on option to run.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => updateSetting('outputMode', 'same_folder')}
                className="df-btn p-2.5 text-left"
                style={
                  settings.outputMode === 'same_folder'
                    ? { borderColor: 'var(--accent-pdf)', background: '#bbf7d0' }
                    : undefined
                }
              >
                <div className="text-[11px] font-bold">Same Folder</div>
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Next to original</div>
              </button>
              <button
                onClick={() => updateSetting('outputMode', 'converted_subfolder')}
                className="df-btn p-2.5 text-left"
                style={
                  settings.outputMode === 'converted_subfolder'
                    ? { borderColor: 'var(--accent-pdf)', background: '#bbf7d0' }
                    : undefined
                }
              >
                <div className="text-[11px] font-bold">/Converted Folder</div>
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Keep tidy</div>
              </button>
            </div>

            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2">
                <MousePointerClick size={14} style={{ color: 'var(--text-secondary)' }} />
                <div>
                  <div className="text-[11px] font-bold">Explorer Right-Click Menu</div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>HKCU · no admin required</div>
                </div>
              </div>
              <button
                onClick={handleToggleContextMenu}
                className="df-btn px-3 py-1 text-[11px] font-bold"
                style={{
                  background: settings.contextMenuEnabled ? 'var(--accent-pdf)' : 'var(--btn-bg)',
                  color: settings.contextMenuEnabled ? '#052216' : 'var(--text-primary)',
                }}
              >
                {settings.contextMenuEnabled ? 'Enabled' : 'Enable'}
              </button>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Disc3 size={14} style={{ color: 'var(--text-secondary)' }} />
                <div>
                  <div className="text-[11px] font-bold">Floating Drop Orb</div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Drag & drop files anytime</div>
                </div>
              </div>
              <button
                onClick={async () => {
                  const next = !settings.showDropOrb;
                  await updateSetting('showDropOrb', next);
                  await window.dialforge?.toggleDropOrb(next);
                }}
                className="df-btn px-3 py-1 text-[11px] font-bold"
                style={{
                  background: settings.showDropOrb ? 'var(--accent-image)' : 'var(--btn-bg)',
                  color: settings.showDropOrb ? '#061522' : 'var(--text-primary)',
                }}
              >
                {settings.showDropOrb ? 'Visible' : 'Show'}
              </button>
            </div>
          </div>

          {/* Offline AI Transcription Model Picker */}
          <div className="df-card p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Mic size={15} className="shrink-0" style={{ color: 'var(--accent-audio)' }} />
                <h2 className="text-xs font-extrabold truncate df-retro-caps">
                  Whisper Transcription Model
                </h2>
              </div>
              <span className="text-[10px] font-bold whitespace-nowrap shrink-0" style={{ color: 'var(--accent-audio)' }}>
                ONNX
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {WHISPER_CHOICES.map((m) => {
                const active = settings.whisperModel === m.id;
                const installed = modelStatus?.whisperModels.find((w) => w.id === m.id)?.installed;
                return (
                  <button
                    key={m.id}
                    onClick={() => updateSetting('whisperModel', m.id)}
                    className="df-btn p-2 text-left"
                    style={
                      active
                        ? {
                            borderColor: 'var(--accent-audio)',
                            background: '#ddd6fe',
                          }
                        : undefined
                    }
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-bold">{m.label}</span>
                      {installed && <CheckCircle2 size={11} style={{ color: 'var(--accent-pdf)' }} />}
                    </div>
                    <div className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>{m.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* All Offline Engines & AI Downloader */}
          <div className="df-card p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu size={15} style={{ color: 'var(--accent-video)' }} />
                <h2 className="text-xs font-extrabold df-retro-caps">
                  Offline Engines & AI
                </h2>
              </div>
              <span className="text-[9.5px] font-bold" style={{ color: missingCount === 0 && modelStatus ? 'var(--accent-pdf)' : 'var(--text-muted)' }}>
                {modelStatus ? (missingCount === 0 ? 'ALL READY' : `${missingCount} MISSING`) : '3 PACKS'}
              </span>
            </div>

            <div className="space-y-1.5 text-[11px]">
              {/* FFmpeg */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold leading-tight">FFmpeg</div>
                  <div className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>Audio, Video & Decode</div>
                </div>
                {modelStatus?.ffmpeg.available ? (
                  <span className="font-bold text-[10.5px] shrink-0 flex items-center gap-1" style={{ color: 'var(--accent-pdf)' }}>
                    <CheckCircle2 size={12} /> Ready
                  </span>
                ) : (
                  <button
                    onClick={handleDownloadFfmpeg}
                    disabled={!isElectron || Boolean(dlState)}
                    className="df-btn px-2 py-0.5 text-[10px] font-bold shrink-0"
                  >
                    Install
                  </button>
                )}
              </div>

              {/* Whisper AI */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold leading-tight">
                    Whisper ({WHISPER_CHOICES.find((w) => w.id === settings.whisperModel)?.label})
                  </div>
                  <div className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>Offline Speech → TXT/SRT</div>
                </div>
                {activeWhisperInstalled ? (
                  <span className="font-bold text-[10.5px] shrink-0 flex items-center gap-1" style={{ color: 'var(--accent-pdf)' }}>
                    <CheckCircle2 size={12} /> Ready
                  </span>
                ) : (
                  <button
                    onClick={handlePreloadWhisper}
                    disabled={!isElectron || Boolean(dlState)}
                    className="df-btn px-2 py-0.5 text-[10px] font-bold shrink-0"
                  >
                    Install
                  </button>
                )}
              </div>

              {/* Real-ESRGAN */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold leading-tight">Real-ESRGAN</div>
                  <div className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>2×/4× GPU Image Upscale</div>
                </div>
                {modelStatus?.realEsrgan.installed ? (
                  <span className="font-bold text-[10.5px] shrink-0 flex items-center gap-1" style={{ color: 'var(--accent-pdf)' }}>
                    <CheckCircle2 size={12} /> Ready
                  </span>
                ) : (
                  <button
                    onClick={handleDownloadEsrgan}
                    disabled={!isElectron || Boolean(dlState)}
                    className="df-btn px-2 py-0.5 text-[10px] font-bold shrink-0"
                  >
                    Install
                  </button>
                )}
              </div>

              {/* ImageMagick optional */}
              <div className="flex items-center justify-between gap-2 pt-0.5 border-t" style={{ borderColor: 'rgba(24,24,27,0.12)' }}>
                <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>ImageMagick (HEIC/ICO opt.)</span>
                <span className="font-bold text-[10px]" style={{ color: modelStatus?.magick.available ? 'var(--accent-pdf)' : 'var(--text-muted)' }}>
                  {modelStatus ? (modelStatus.magick.available ? 'Detected' : 'Optional') : '—'}
                </span>
              </div>
            </div>

            {(!modelStatus || missingCount > 0) && (
              <button
                onClick={handleDownloadAll}
                className="df-btn w-full py-1.5 text-[11px] font-extrabold flex items-center justify-center gap-1.5"
                style={{
                  background: '#fbbf24',
                  color: '#18181b',
                }}
                disabled={!isElectron || Boolean(dlState)}
              >
                <Download size={12} /> Download All Missing Engines
              </button>
            )}

            {dlState && (
              <div className="pt-0.5">
                <div className="flex justify-between text-[10px] mb-1" style={{ color: 'var(--text-secondary)' }}>
                  <span className="truncate">{dlState.stage}</span>
                  <span>{Math.round(dlState.percent)}%</span>
                </div>
                <div
                  className="w-full h-1.5 overflow-hidden"
                  style={{
                    background: '#d4cec0',
                    borderRadius: 2,
                  }}
                >
                  <div
                    className="h-full transition-all"
                    style={{ width: `${Math.max(4, dlState.percent)}%`, background: 'var(--accent-audio)' }}
                  />
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
