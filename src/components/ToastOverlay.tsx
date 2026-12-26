import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, FolderOpen, ExternalLink, Undo2, AlertCircle, X, Loader2 } from 'lucide-react';
import type { JobProgress, ThemeMode } from '../shared/types';
import { formatBytes } from '../shared/dialResolver';

interface ToastOverlayProps {
  theme: ThemeMode;
}

export const ToastOverlay: React.FC<ToastOverlayProps> = ({ theme }) => {
  const [job, setJob] = useState<JobProgress | null>(null);
  const [copied, setCopied] = useState(false);
  const [undone, setUndone] = useState(false);

  useEffect(() => {
    window.dialforge?.getLatestToast().then((t) => {
      if (t) setJob(t);
    });
    return window.dialforge?.onJobProgress((p) => {
      setJob(p);
      if (p.status === 'running') {
        setCopied(false);
        setUndone(false);
      }
    });
  }, []);

  if (!job) return null;

  const hasSavings =
    job.status === 'done' &&
    typeof job.inputTotalBytes === 'number' &&
    typeof job.outputTotalBytes === 'number' &&
    job.inputTotalBytes > 0 &&
    job.outputTotalBytes > 0 &&
    job.outputTotalBytes !== job.inputTotalBytes;

  const pctDiff = hasSavings
    ? Math.round(((job.outputTotalBytes! - job.inputTotalBytes!) / job.inputTotalBytes!) * 100)
    : 0;

  const firstOut = job.outputPaths?.[0];

  const handleCopy = async () => {
    const payload = job.textPreview || (job.outputPaths?.join('\n') ?? '');
    if (!payload) return;
    await window.dialforge?.copyToClipboard(payload);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleUndo = async () => {
    if (!job.outputPaths?.length) return;
    const res = await window.dialforge?.undoJobOutputs(job.outputPaths);
    if (res?.ok) setUndone(true);
  };

  return (
    <div className="w-screen h-screen flex items-end justify-end p-3 bg-transparent">
      <div className="df-overlay-card df-toast-enter w-full p-3.5 relative overflow-hidden">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 shrink-0">
            {job.status === 'running' && (
              <Loader2 className="animate-spin" size={18} style={{ color: 'var(--accent-image)' }} />
            )}
            {job.status === 'done' && (
              <CheckCircle2 size={18} style={{ color: 'var(--accent-pdf)' }} />
            )}
            {job.status === 'error' && (
              <AlertCircle size={18} style={{ color: 'var(--accent-archive)' }} />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className={`text-xs font-bold truncate ${theme === 'retro' ? 'df-retro-caps' : ''}`}>
                {job.title}
              </div>
              <button
                onClick={() => window.dialforge?.dismissToast()}
                className="opacity-60 hover:opacity-100 cursor-pointer p-0.5"
                style={{ color: 'var(--text-secondary)' }}
                title="Dismiss"
              >
                <X size={14} />
              </button>
            </div>

            <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
              {undone
                ? 'Output moved to Recycle Bin.'
                : job.status === 'error'
                  ? job.error || job.stage
                  : job.detail || job.stage}
            </div>

            {/* Progress Bar */}
            {job.status === 'running' && (
              <div
                className="w-full h-1.5 mt-2.5 overflow-hidden"
                style={{
                  background: theme === 'retro' ? '#d4cec0' : 'rgba(255,255,255,0.1)',
                  borderRadius: theme === 'retro' ? 2 : 99,
                  border: theme === 'retro' ? '1.5px solid #18181b' : 'none',
                }}
              >
                <div
                  className="h-full transition-all duration-200"
                  style={{
                    width: `${job.percent < 0 ? 42 : Math.max(4, Math.min(100, job.percent))}%`,
                    background: 'var(--accent-image)',
                  }}
                />
              </div>
            )}

            {/* Size savings badge */}
            {hasSavings && !undone && (
              <div className="mt-2 flex items-center gap-2 text-[11px] font-semibold">
                <span style={{ color: 'var(--text-secondary)' }}>
                  {formatBytes(job.inputTotalBytes!)} → {formatBytes(job.outputTotalBytes!)}
                </span>
                <span
                  className="px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    background: pctDiff <= 0 ? 'var(--accent-pdf)' : 'var(--accent-video)',
                    color: theme === 'retro' ? '#18181b' : '#062016',
                    borderRadius: theme === 'retro' ? 3 : 99,
                    border: theme === 'retro' ? '1.5px solid #18181b' : 'none',
                  }}
                >
                  {pctDiff > 0 ? `+${pctDiff}%` : `${pctDiff}%`}
                </span>
              </div>
            )}

            {/* Action Buttons */}
            {job.status === 'done' && !undone && (
              <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
                {firstOut && (
                  <>
                    <button
                      className="df-btn px-2 py-1 text-[10.5px] font-semibold flex items-center gap-1"
                      onClick={() => window.dialforge?.openPath(firstOut)}
                    >
                      <ExternalLink size={11} /> Open
                    </button>
                    <button
                      className="df-btn px-2 py-1 text-[10.5px] font-semibold flex items-center gap-1"
                      onClick={() => window.dialforge?.showInFolder(firstOut)}
                    >
                      <FolderOpen size={11} /> Folder
                    </button>
                  </>
                )}
                {(job.textPreview || firstOut) && (
                  <button
                    className="df-btn px-2 py-1 text-[10.5px] font-semibold flex items-center gap-1"
                    onClick={handleCopy}
                  >
                    <Copy size={11} /> {copied ? 'Copied' : job.textPreview ? 'Copy Text' : 'Copy Path'}
                  </button>
                )}
                {job.outputPaths && job.outputPaths.length > 0 && (
                  <button
                    className="df-btn px-2 py-1 text-[10.5px] font-semibold flex items-center gap-1"
                    onClick={handleUndo}
                    title="Move generated output(s) to Recycle Bin"
                  >
                    <Undo2 size={11} /> Undo
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
