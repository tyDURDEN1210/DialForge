import React, { useState, useRef } from 'react';
import { Disc3 } from 'lucide-react';
import type { ThemeMode } from '../shared/types';

interface DropOrbProps {
  theme: ThemeMode;
}

export const DropOrb: React.FC<DropOrbProps> = ({ theme }) => {
  const [dragging, setDragging] = useState(false);
  const dragPos = useRef<{ x: number; y: number } | null>(null);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const list = Array.from(e.dataTransfer.files);
    if (!list.length || !window.dialforge) return;
    const paths = list.map((f) => window.dialforge!.getPathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    const items = await window.dialforge.inspectPaths(paths);
    if (items.length) {
      await window.dialforge.openDialWithFiles(items);
    }
  };

  return (
    <div
      className="w-screen h-screen flex items-center justify-center bg-transparent"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <button
        onMouseDown={(e) => {
          dragPos.current = { x: e.screenX, y: e.screenY };
        }}
        onMouseMove={(e) => {
          if (e.buttons === 1 && dragPos.current) {
            const dx = e.screenX - dragPos.current.x;
            const dy = e.screenY - dragPos.current.y;
            if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
              dragPos.current = { x: e.screenX, y: e.screenY };
              window.dialforge?.moveOrbBy(dx, dy);
            }
          }
        }}
        onDoubleClick={() => window.dialforge?.openSettings()}
        title="Drop files here to open DialForge (double-click for Settings)"
        className="w-16 h-16 flex flex-col items-center justify-center cursor-pointer transition-transform duration-150"
        style={{
          borderRadius: theme === 'retro' ? 12 : '50%',
          background: dragging
            ? 'var(--accent-image)'
            : theme === 'retro'
              ? '#f4f0e6'
              : 'radial-gradient(circle at 30% 22%, rgba(255,255,255,0.42) 0%, rgba(42,60,104,0.82) 52%, rgba(14,22,42,0.92) 100%)',
          border:
            theme === 'retro'
              ? '3px solid #18181b'
              : `1.5px solid ${dragging ? '#5ac8fa' : 'rgba(255,255,255,0.48)'}`,
          boxShadow:
            theme === 'retro'
              ? '4px 4px 0 #18181b'
              : '0 14px 34px rgba(0,0,0,0.48), inset 0 2px 3px rgba(255,255,255,0.52), inset 0 -2px 6px rgba(10,132,255,0.28)',
          color: theme === 'retro' ? '#18181b' : '#ffffff',
          transform: dragging ? 'scale(1.12)' : 'scale(1)',
        }}
      >
        <Disc3 size={26} />
        <span className="text-[8px] font-bold tracking-wider mt-0.5">DROP</span>
      </button>
    </div>
  );
};
