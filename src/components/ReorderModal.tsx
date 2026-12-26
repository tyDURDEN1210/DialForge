import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, Trash2, GitMerge, X } from 'lucide-react';
import type { FileItem, ReorderRequest, ThemeMode } from '../shared/types';
import { formatBytes } from '../shared/dialResolver';

interface ReorderModalProps {
  theme: ThemeMode;
}

export const ReorderModal: React.FC<ReorderModalProps> = ({ theme }) => {
  const [req, setReq] = useState<ReorderRequest | null>(null);
  const [items, setItems] = useState<FileItem[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  useEffect(() => {
    window.dialforge?.getReorderRequest().then((r) => {
      if (r) {
        setReq(r);
        setItems(r.files);
      }
    });
    return window.dialforge?.onReorderRequest((r) => {
      setReq(r);
      setItems(r.files);
    });
  }, []);

  if (!req) return null;

  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [picked] = next.splice(from, 1);
    next.splice(to, 0, picked);
    setItems(next);
  };

  const remove = (idx: number) => {
    if (items.length <= 1) return;
    setItems(items.filter((_, i) => i !== idx));
  };

  return (
    <div className="w-screen h-screen df-app-bg flex flex-col p-4">
      <div className="df-card flex flex-col flex-1 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b df-drag" style={{ borderColor: 'var(--card-border)' }}>
          <div>
            <h2 className={`text-sm font-bold ${theme === 'retro' ? 'df-retro-caps' : ''}`}>
              Order Files — {req.label}
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Drag or use arrows to set output page order ({items.length} files)
            </p>
          </div>
          <button
            className="df-btn p-1.5 df-no-drag"
            onClick={() => window.dialforge?.cancelReorder()}
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto df-scroll p-3 space-y-2">
          {items.map((f, idx) => (
            <div
              key={`${f.path}-${idx}`}
              draggable
              onDragStart={() => setDragIdx(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIdx !== null) move(dragIdx, idx);
                setDragIdx(null);
              }}
              className="flex items-center gap-2.5 px-3 py-2 cursor-grab active:cursor-grabbing"
              style={{
                background: theme === 'retro' ? '#ede8dc' : 'rgba(255,255,255,0.05)',
                border: `var(--border-width) solid var(--card-border)`,
                borderRadius: theme === 'retro' ? 4 : 10,
              }}
            >
              <GripVertical size={14} style={{ color: 'var(--text-muted)' }} />
              <span
                className="w-5 h-5 flex items-center justify-center text-[10px] font-bold shrink-0"
                style={{
                  background: `var(--accent-${f.category})`,
                  color: theme === 'retro' ? '#faf7f0' : '#08101c',
                  borderRadius: theme === 'retro' ? 3 : 99,
                }}
              >
                {idx + 1}
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold truncate">{f.name}</div>
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  {f.ext.toUpperCase()} · {formatBytes(f.size)}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button className="df-btn p-1" onClick={() => move(idx, idx - 1)} disabled={idx === 0}>
                  <ArrowUp size={12} />
                </button>
                <button className="df-btn p-1" onClick={() => move(idx, idx + 1)} disabled={idx === items.length - 1}>
                  <ArrowDown size={12} />
                </button>
                <button className="df-btn p-1" onClick={() => remove(idx)} disabled={items.length <= 1}>
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t" style={{ borderColor: 'var(--card-border)' }}>
          <button className="df-btn px-3 py-1.5 text-xs font-semibold" onClick={() => window.dialforge?.cancelReorder()}>
            Cancel
          </button>
          <button
            className="df-btn px-4 py-1.5 text-xs font-bold flex items-center gap-1.5"
            style={{
              background: 'var(--accent-pdf)',
              color: theme === 'retro' ? '#18181b' : '#042216',
            }}
            onClick={() => window.dialforge?.submitReorder({ ...req, files: items })}
          >
            <GitMerge size={13} /> Merge Now
          </button>
        </div>
      </div>
    </div>
  );
};
