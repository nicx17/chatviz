import { useState, useEffect, useCallback } from 'react';

function getFullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

/**
 * Fullscreen toggle hook backed by the Fullscreen API (with webkit prefix fallback).
 */
export function useFullscreen() {
  const supported = typeof document !== 'undefined' && Boolean(
    document.fullscreenEnabled
    || document.webkitFullscreenEnabled
    || document.documentElement?.requestFullscreen
    || document.documentElement?.webkitRequestFullscreen,
  );
  const [isFullscreen, setIsFullscreen] = useState(() => (
    typeof document !== 'undefined' ? Boolean(getFullscreenElement()) : false
  ));

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(getFullscreenElement()));
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (getFullscreenElement()) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
      } else {
        const el = document.documentElement;
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
      }
    } catch {
      // Browser denied fullscreen (e.g. restricted iframe or iOS Safari)
    }
  }, []);

  return { supported, isFullscreen, toggleFullscreen };
}
