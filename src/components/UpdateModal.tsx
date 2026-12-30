import React, { useEffect, useState } from 'react';
import { ArrowRight, Download, ExternalLink, Sparkles, X } from 'lucide-react';
import type { ThemeMode, UpdateInfo } from '../shared/types';
import { formatBytes } from '../shared/dialResolver';

interface UpdateModalProps {
  theme: ThemeMode;
}

const PREVIEW_MOCK: UpdateInfo = {
  currentVersion: '1.0.0',
  latestVersion: '1.1.0',
  title: 'DialForge v1.1.0 — Faster AI & New Actions',
  notes:
    '- Faster Whisper transcription loading\n- Improved Windows 11 Explorer tab detection\n- Bug fixes and visual polish across Glass & Retro themes',
  downloadUrl: 'https://github.com/tyDURDEN1210/DialForge/releases/latest',
  releaseUrl: 'https://github.com/tyDURDEN1210/DialForge/releases/latest',
  assetName: 'DialForge-Setup-1.1.0.exe',
  assetSize: 208_900_000,
};

export const UpdateModal: React.FC<UpdateModalProps> = ({ theme }) => {
  const [info, setInfo] = useState<UpdateInfo | null>(() => (window.dialforge ? null : PREVIEW_MOCK));
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<{ percent: number; stage: string } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    window.dialforge?.getUpdateInfo().then((data) => {
      if (data) setInfo(data);
    });
    const unsubInfo = window.dialforge?.onUpdateAvailable((data) => {
      setInfo(data);
      setDownloading(false);
      setProgress(null);
      setError('');
    });
    const unsubProg = window.dialforge?.onUpdateProgress((p) => {
      setProgress(p);
    });
    return () => {
      unsubInfo?.();
      unsubProg?.();
    };
  }, []);

  if (!info) return null;

  const handleInstall = async () => {
    if (!window.dialforge || downloading) return;
    setError('');
    setDownloading(true);
    setProgress({ percent: 2, stage: 'Starting download...' });
    const res = await window.dialforge.downloadAndInstallUpdate();
    if (!res.ok) {
      setDownloading(false);
      setProgress(null);
      setError(res.error || 'Could not download update.');
    }
  };

  return (
    <div className="w-screen h-screen flex items-center justify-center p-3 bg-transparent">
      <div className="df-overlay-card df-toast-enter w-full h-full flex flex-col overflow-hidden">
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3 border-b df-drag"
          style={{ borderColor: 'var(--card-border)' }}
        >
          <div className="flex items-center gap-2">
            <div
              className="w-7 h-7 flex items-center justify-center shrink-0"
              style={{
                background: theme === 'retro' ? '#fbbf24' : 'rgba(56, 189, 248, 0.2)',
                border: theme === 'retro' ? '2px solid #18181b' : '1px solid rgba(56,189,248,0.45)',
                borderRadius: theme === 'retro' ? 4 : 9,
                color: theme === 'retro' ? '#18181b' : '#38bdf8',
              }}
            >
              <Sparkles size={15} />
            </div>
            <div>
              <h1 className={`text-xs font-extrabold leading-tight ${theme === 'retro' ? 'df-retro-caps' : ''}`}>
                Update Available
              </h1>
              <div className="flex items-center gap-1.5 text-[10.5px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                <span style={{ fontFamily: 'var(--font-mono)' }}>v{info.currentVersion}</span>
                <ArrowRight size={10} />
                <span className="font-bold" style={{ color: 'var(--accent-pdf)', fontFamily: 'var(--font-mono)' }}>
                  v{info.latestVersion}
                </span>
                {info.assetSize > 0 && <span>· {formatBytes(info.assetSize)}</span>}
              </div>
            </div>
          </div>

          <button
            className="df-btn p-1.5 df-no-drag"
            onClick={() => window.dialforge?.dismissUpdate()}
            disabled={downloading}
            title="Remind me later"
          >
            <X size={13} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto df-scroll px-4 py-3 space-y-2.5">
          <div className="text-xs font-bold">{info.title}</div>
          <div
            className="text-[11px] leading-relaxed whitespace-pre-wrap p-3"
            style={{
              background: theme === 'retro' ? '#ede8dc' : 'rgba(255, 255, 255, 0.04)',
              border: `var(--border-width) solid var(--card-border)`,
              borderRadius: theme === 'retro' ? 4 : 10,
              color: 'var(--text-secondary)',
            }}
          >
            {info.notes}
          </div>

          {progress && (
            <div className="pt-1">
              <div className="flex justify-between text-[10.5px] font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                <span>{progress.stage}</span>
                <span>{progress.percent}%</span>
              </div>
              <div
                className="w-full h-2 overflow-hidden"
                style={{
                  background: theme === 'retro' ? '#d4cec0' : 'rgba(255,255,255,0.1)',
                  borderRadius: theme === 'retro' ? 3 : 99,
                  border: theme === 'retro' ? '1.5px solid #18181b' : 'none',
                }}
              >
                <div
                  className="h-full transition-all duration-150"
                  style={{ width: `${Math.max(4, progress.percent)}%`, background: 'var(--accent-image)' }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="text-[11px] font-semibold" style={{ color: 'var(--accent-archive)' }}>
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between gap-2 px-4 py-3 border-t"
          style={{ borderColor: 'var(--card-border)' }}
        >
          <button
            className="df-btn px-2.5 py-1.5 text-[11px] font-semibold flex items-center gap-1"
            onClick={() => window.dialforge?.openUpdateReleasePage()}
          >
            <ExternalLink size={12} /> Release Notes
          </button>

          <div className="flex items-center gap-2">
            <button
              className="df-btn px-3 py-1.5 text-[11px] font-semibold"
              onClick={() => window.dialforge?.dismissUpdate()}
              disabled={downloading}
            >
              Later
            </button>
            <button
              className="df-btn px-3.5 py-1.5 text-[11px] font-extrabold flex items-center gap-1.5"
              style={{
                background: 'var(--accent-pdf)',
                color: theme === 'retro' ? '#18181b' : '#042216',
                opacity: downloading ? 0.65 : 1,
              }}
              onClick={handleInstall}
              disabled={downloading}
            >
              <Download size={12} /> {downloading ? 'Downloading...' : 'Update Now'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
