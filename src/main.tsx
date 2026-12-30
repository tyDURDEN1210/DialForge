import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import type { FileItem, ThemeMode } from './shared/types';
import { RadialDial, type HoverTarget } from './components/RadialDial';
import { SettingsApp } from './components/SettingsApp';
import { ToastOverlay } from './components/ToastOverlay';
import { ReorderModal } from './components/ReorderModal';
import { DropOrb } from './components/DropOrb';
import { UpdateModal } from './components/UpdateModal';

function getRoute(): string {
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if (hash === 'dial' || hash === 'toast' || hash === 'reorder' || hash === 'orb' || hash === 'update') return hash;
  return 'settings';
}

const DialWindowShell: React.FC<{ theme: ThemeMode; onToggleTheme: () => void }> = ({ theme, onToggleTheme }) => {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [holdMode, setHoldMode] = useState(false);
  const hoveredTargetRef = useRef<HoverTarget | null>(null);
  const filesRef = useRef<FileItem[]>([]);
  const firedRef = useRef(false);

  const handleHoverChange = useCallback((t: HoverTarget | null) => {
    hoveredTargetRef.current = t;
  }, []);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  useEffect(() => {
    window.dialforge?.getDialFiles().then((f) => {
      if (f) {
        setFiles(f);
        filesRef.current = f;
      }
    });
    const unsubFiles = window.dialforge?.onDialFiles((f) => {
      setFiles(f);
      filesRef.current = f;
      firedRef.current = false;
      hoveredTargetRef.current = null;
    });
    const unsubOpen = window.dialforge?.onDialOpen((payload) => {
      setFiles(payload.files);
      filesRef.current = payload.files;
      setHoldMode(payload.holdMode);
      firedRef.current = false;
      hoveredTargetRef.current = null;
    });
    const unsubRelease = window.dialforge?.onHotkeyReleased(() => {
      if (!firedRef.current && hoveredTargetRef.current && filesRef.current.length > 0) {
        firedRef.current = true;
        const target = hoveredTargetRef.current;
        const currentFiles = filesRef.current;
        window.dialforge?.executeAction({
          actionId: target.actionId,
          files: currentFiles,
          params: target.params,
          label:
            target.requiresReorder && currentFiles.length > 1
              ? `__reorder__:${target.label}`
              : target.label,
        });
      }
      window.dialforge?.closeDial();
    });
    return () => {
      unsubFiles?.();
      unsubOpen?.();
      unsubRelease?.();
    };
  }, []);

  return (
    <RadialDial
      files={files}
      theme={theme}
      holdMode={holdMode}
      onHoverTargetChange={handleHoverChange}
      onToggleTheme={onToggleTheme}
      onClose={() => window.dialforge?.closeDial()}
      onExecute={(actionId, params, label, requiresReorder) => {
        if (!window.dialforge || firedRef.current) return;
        firedRef.current = true;
        if (requiresReorder && files.length > 1) {
          window.dialforge.executeAction({ actionId, files, params, label: `__reorder__:${label || ''}` });
        } else {
          window.dialforge.executeAction({ actionId, files, params, label });
        }
        window.dialforge.closeDial();
      }}
    />
  );
};

const RootApp: React.FC = () => {
  const [route, setRoute] = useState(getRoute);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('dialforge-theme');
      return saved === 'retro' ? 'retro' : 'glass';
    } catch {
      return 'glass';
    }
  });

  useEffect(() => {
    const onHash = () => setRoute(getRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('dialforge-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    window.dialforge?.getTheme().then((t) => {
      if (t) setTheme(t);
    });
    return window.dialforge?.onThemeChanged((t) => setTheme(t));
  }, []);

  const handleSetTheme = async (next: ThemeMode) => {
    setTheme(next);
    await window.dialforge?.setTheme(next);
  };

  const toggleTheme = () => {
    handleSetTheme(theme === 'glass' ? 'retro' : 'glass');
  };

  if (route === 'dial') {
    return <DialWindowShell theme={theme} onToggleTheme={toggleTheme} />;
  }
  if (route === 'toast') {
    return <ToastOverlay theme={theme} />;
  }
  if (route === 'reorder') {
    return <ReorderModal theme={theme} />;
  }
  if (route === 'orb') {
    return <DropOrb theme={theme} />;
  }
  if (route === 'update') {
    return <UpdateModal theme={theme} />;
  }
  return <SettingsApp theme={theme} onSetTheme={handleSetTheme} />;
};

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootApp />
  </React.StrictMode>,
);
