/**
 * Lazy split-bundle loader for GitHub Pages (`FILES/index.json` +
 * `FILES/1_part1.json`, `FILES/1_part2.json`, ... + media folder `FILES/1/`).
 *
 * The site loads only the tiny `FILES/index.json` manifest up front so the chat
 * list and Home feed appear immediately. Clicking a chat fetches and caches
 * just the single part JSON containing that chat, and media streams directly
 * from `FILES/<mediaDir>/...` via HTTP Range requests (no 629 MB download,
 * no base64 decoding, optional `lowUrl` variants for slow connections).
 */

import { normalizeMediaPath } from '../parsers/instagram.js';
import { mediaUrlForQuality } from '../utils/networkQuality.js';
import { parseCompiledBundle } from '../utils/bundleFormat.js';

export const SPLIT_INDEX_FORMAT = 'the_rishikesh_files_index';

const partCache = new Map(); // partUrl -> Promise<Map<chatId, rawChat>>

function encodePathSegments(relPath) {
  return String(relPath || '')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

/**
 * Resolves a relative path inside `FILES/` against Vite's `BASE_URL` so both
 * root deployments and GitHub Pages subpaths (`/<repo>/`) work identically.
 */
export function resolveFilesUrl(relPath) {
  const clean = encodePathSegments(relPath);
  if (!clean) return null;
  const base = import.meta.env.BASE_URL || './';
  return `${base}FILES/${clean}`;
}

export function isSplitIndex(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (typeof data.format === 'string' && data.format.toLowerCase() === SPLIT_INDEX_FORMAT) {
    return Array.isArray(data.chats) || Array.isArray(data.feedMedia);
  }
  return Array.isArray(data.chats) && data.chats.some((c) => typeof c?.file === 'string');
}

function resolveMediaEntryUrl(rawPath, defaultMediaDir) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  if (/^https?:\/\//i.test(rawPath) || rawPath.startsWith('data:') || rawPath.startsWith('blob:')) {
    return rawPath;
  }
  const normalized = normalizeMediaPath(rawPath);
  const fullRel = defaultMediaDir && !normalized.startsWith(`${defaultMediaDir}/`)
    ? `${defaultMediaDir}/${normalized}`
    : normalized;
  return resolveFilesUrl(fullRel);
}

/**
 * Builds a MediaContext source backed by static files under `FILES/<mediaDir>/`.
 * Returns direct URLs immediately so browsers stream photos, audio, and video
 * directly (with Range support and connection-aware `lowUrl` selection).
 */
export function remoteMediaSource(mediaEntries = [], defaultMediaDir = '') {
  const map = new Map();
  for (const entry of mediaEntries) {
    if (!entry || typeof entry.name !== 'string') continue;
    const norm = normalizeMediaPath(entry.name);
    const url = resolveMediaEntryUrl(entry.url || entry.path || norm, defaultMediaDir);
    const lowUrl = entry.lowUrl ? resolveMediaEntryUrl(entry.lowUrl, defaultMediaDir) : null;
    if (url || lowUrl) {
      map.set(norm, { url, lowUrl });
    }
  }

  return {
    has: (name) => map.has(normalizeMediaPath(name)),
    getUrl: (name, quality = 'high') => mediaUrlForQuality(map.get(normalizeMediaPath(name)), quality),
    get: async (name) => {
      const target = map.get(normalizeMediaPath(name));
      if (!target?.url) return null;
      const res = await fetch(target.url);
      if (!res.ok) return null;
      return res.blob();
    },
  };
}

/**
 * Normalizes the tiny `FILES/index.json` manifest into ready-to-render chat
 * rows and streaming feed media items (zero media downloaded up front).
 */
export function normalizeSplitIndex(data) {
  const defaultMediaDir = typeof data.mediaDir === 'string' ? data.mediaDir.replace(/^\/+|\/+$/g, '') : '';
  const chats = (Array.isArray(data.chats) ? data.chats : [])
    .filter((c) => c && typeof c === 'object' && typeof c.file === 'string' && c.file)
    .map((c) => ({
      id: String(c.id || c.title || c.file),
      title: typeof c.title === 'string' && c.title ? c.title : 'Untitled chat',
      platform: typeof c.platform === 'string' ? c.platform : 'instagram',
      participants: Array.isArray(c.participants) ? c.participants : [],
      you: typeof c.you === 'string' ? c.you : '',
      youConfident: Boolean(c.youConfident),
      messageCount: Number.isFinite(c.messageCount) ? c.messageCount : 0,
      mediaCount: Number.isFinite(c.mediaCount) ? c.mediaCount : 0,
      firstTs: Number.isFinite(c.firstTs) ? c.firstTs : null,
      lastTs: Number.isFinite(c.lastTs) ? c.lastTs : null,
      lastPreview: typeof c.lastPreview === 'string' ? c.lastPreview : '',
      file: c.file,
      mediaDir: typeof c.mediaDir === 'string' ? c.mediaDir.replace(/^\/+|\/+$/g, '') : defaultMediaDir,
      remote: true,
    }));

  const feedMedia = (Array.isArray(data.feedMedia) ? data.feedMedia : [])
    .filter((item) => item && typeof item === 'object' && (item.url || item.path || item.name))
    .map((item, i) => {
      const name = normalizeMediaPath(item.name || item.path || `media_${i}`);
      const url = resolveMediaEntryUrl(item.url || item.path || name, item.mediaDir || defaultMediaDir);
      const lowUrl = item.lowUrl ? resolveMediaEntryUrl(item.lowUrl, item.mediaDir || defaultMediaDir) : null;
      return {
        id: item.id || `remote-feed-${i}-${name}`,
        name,
        kind: item.kind === 'video' ? 'video' : 'image',
        category: typeof item.category === 'string' ? item.category : 'media',
        timestamp: Number.isFinite(item.timestamp) ? item.timestamp : 0,
        url,
        lowUrl,
      };
    })
    .filter((item) => item.url);

  return {
    label: typeof data.label === 'string' && data.label ? data.label : 'Split archive',
    mediaDir: defaultMediaDir,
    chats,
    feedMedia,
  };
}

function fetchPartChats(partFile) {
  const url = resolveFilesUrl(partFile);
  if (!url) return Promise.reject(new Error(`Invalid chunk filename: ${partFile}`));
  if (partCache.has(url)) return partCache.get(url);

  const promise = fetch(url)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`Could not load ${partFile} (HTTP ${res.status}).`);
      }
      const text = (await res.text()).replace(/^\uFEFF/, '');
      const data = JSON.parse(text);
      let rawList = [data];
      if (Array.isArray(data?.chats)) {
        rawList = data.chats;
      } else if (Array.isArray(data)) {
        rawList = data;
      }
      const byId = new Map();
      for (const rawChat of rawList) {
        if (!rawChat || typeof rawChat !== 'object') continue;
        const key = String(rawChat.id || rawChat.title || '');
        if (key) byId.set(key, rawChat);
      }
      return byId;
    })
    .catch((err) => {
      partCache.delete(url);
      throw err;
    });

  partCache.set(url, promise);
  return promise;
}

/**
 * Fetches only the specific part file for `chatMeta` and maps its media paths
 * directly to `FILES/<mediaDir>/...`.
 */
export async function loadSplitChat(chatEntry) {
  const byId = await fetchPartChats(chatEntry.file);
  const rawChat = byId.get(chatEntry.id) || byId.get(chatEntry.title) || [...byId.values()][0];
  if (!rawChat) {
    throw new Error(`Chat "${chatEntry.title}" was not found inside ${chatEntry.file}.`);
  }

  const parsed = parseCompiledBundle({ chats: [{ ...rawChat, media: [] }] });
  const chat = parsed.chats[0];
  if (!chat) {
    throw new Error(`Chat "${chatEntry.title}" contains no readable messages.`);
  }

  const mediaDir = chatEntry.mediaDir || '';
  const mediaSource = remoteMediaSource(rawChat.media || [], mediaDir);

  return {
    meta: {
      ...chatEntry,
      title: chat.title || chatEntry.title,
      participants: chat.participants.length > 0 ? chat.participants : chatEntry.participants,
      you: chat.you || chatEntry.you,
      youConfident: chat.youConfident || chatEntry.youConfident,
      messageCount: chat.messages.length,
    },
    messages: chat.messages,
    media: mediaSource,
    saved: false,
    remote: true,
  };
}
