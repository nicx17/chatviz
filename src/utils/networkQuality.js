import { useEffect, useState } from 'react';

function getConnection() {
  if (typeof navigator === 'undefined') return null;
  return navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
}

/**
 * Classifies the user's current connection as 'low' (data saver / 2G / 3G /
 * slow downlink) or 'high' so videos and photos adapt automatically.
 */
export function getNetworkQuality() {
  const conn = getConnection();
  if (!conn) return 'high';
  if (conn.saveData) return 'low';
  const type = conn.effectiveType || '';
  if (type === 'slow-2g' || type === '2g' || type === '3g') return 'low';
  if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 1.5) return 'low';
  return 'high';
}

export function useNetworkQuality() {
  const [quality, setQuality] = useState(getNetworkQuality);

  useEffect(() => {
    const conn = getConnection();
    if (!conn || typeof conn.addEventListener !== 'function') return undefined;
    const handleChange = () => setQuality(getNetworkQuality());
    conn.addEventListener('change', handleChange);
    return () => conn.removeEventListener('change', handleChange);
  }, []);

  return quality;
}

/**
 * Picks a lower-quality media URL when available and on a slow connection.
 */
export function mediaUrlForQuality(entry, quality = 'high') {
  if (!entry) return null;
  if (quality === 'low' && entry.lowUrl) return entry.lowUrl;
  return entry.url || entry.lowUrl || null;
}
