/**
 * Single-file compiled JSON bundle format for THE_RISHIKESH_FILES.
 *
 * Schema (version 1):
 * {
 *   "format": "the_rishikesh_files",
 *   "version": 1,
 *   "exportedAt": "2026-12-28T00:00:00.000Z",
 *   "label": "optional display label",
 *   "chats": [
 *     {
 *       "id": "...",
 *       "title": "...",
 *       "platform": "instagram",
 *       "participants": ["..."],
 *       "you": "...",
 *       "youConfident": true,
 *       "messages": [...],
 *       "media": [{ "name": "...", "type": "image/jpeg", "dataUrl": "data:..." }]
 *     }
 *   ],
 *   "feedMedia": [
 *     {
 *       "id": "...",
 *       "name": "media/posts/...",
 *       "kind": "image" | "video",
 *       "category": "posts" | "reels" | "stories" | "archived" | "profile" | "media",
 *       "timestamp": 0,
 *       "type": "image/jpeg",
 *       "dataUrl": "data:..."
 *     }
 *   ]
 * }
 *
 * Also accepts legacy flat arrays of normalized chat objects (or a single
 * normalized chat object) so earlier exports still load cleanly.
 */

import { chatId, mimeFor } from '../parsers/common.js';
import { normalizeMediaPath } from '../parsers/instagram.js';
import { maybeCompressMediaBlob } from './mediaCompress.js';

export const BUNDLE_FORMAT = 'the_rishikesh_files';
export const BUNDLE_VERSION = 1;
export const BUNDLE_VERSION_PROGRESSIVE = 2;
export const BUNDLE_LAYOUT_PROGRESSIVE = 'progressive';

const STICKER_PATH_RE = /sticker/i;
const AUDIO_EXT_RE = /\.(mp3|m4a|ogg|oga|wav|aac|opus|weba)$/i;
const VIDEO_EXT_RE = /\.(mp4|mov|webm|m4v|mkv)$/i;

/**
 * Classifies a chat attachment for systematic progressive export/loading order:
 * stickers & audio -> images -> videos (lightest to heaviest).
 */
export function classifyMediaKind(name, mime = '', isSticker = false) {
  if (isSticker || STICKER_PATH_RE.test(name || '')) return 'sticker';
  const lowerMime = String(mime || '').toLowerCase();
  if (lowerMime.startsWith('video/') || VIDEO_EXT_RE.test(name || '')) return 'video';
  if (lowerMime.startsWith('audio/') || AUDIO_EXT_RE.test(name || '')) return 'audio';
  return 'image';
}

export function mediaPriorityRank(kind) {
  if (kind === 'sticker') return 0;
  if (kind === 'audio') return 1;
  if (kind === 'image') return 2;
  return 3; // video
}

function isNormalizedChat(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  if (!Array.isArray(obj.messages)) return false;
  if (obj.platform === 'instagram' || typeof obj.you === 'string' || typeof obj.youConfident === 'boolean') {
    return true;
  }
  if (obj.messages.length === 0) return false;
  const sample = obj.messages[0];
  return sample
    && typeof sample === 'object'
    && 'sender' in sample
    && 'timestamp' in sample
    && !('sender_name' in sample)
    && !('timestamp_ms' in sample);
}

function hasCompiledFormatTag(obj) {
  return typeof obj?.format === 'string' && obj.format.toLowerCase() === BUNDLE_FORMAT;
}

function isFeedItemLike(obj) {
  return Boolean(
    obj
    && typeof obj === 'object'
    && (typeof obj.name === 'string' || typeof obj.dataUrl === 'string' || obj.blob instanceof Blob),
  );
}

/**
 * Detects whether parsed JSON is a compiled THE_RISHIKESH_FILES bundle or a
 * normalized chat array/object exported by this app.
 */
export function isCompiledBundle(data) {
  if (!data) return false;
  if (Array.isArray(data)) {
    return data.length > 0 && data.every((item) => isNormalizedChat(item));
  }
  if (typeof data !== 'object') return false;
  if (hasCompiledFormatTag(data) && (Array.isArray(data.chats) || Array.isArray(data.feedMedia))) {
    return true;
  }
  if (Array.isArray(data.chats)) {
    const hasNormalizedChats = data.chats.length > 0 && data.chats.every((item) => isNormalizedChat(item));
    const hasFeed = Array.isArray(data.feedMedia) && data.feedMedia.length > 0 && data.feedMedia.every(isFeedItemLike);
    if (hasNormalizedChats || hasFeed) return true;
  }
  if (Array.isArray(data.feedMedia) && data.feedMedia.length > 0 && data.feedMedia.every(isFeedItemLike)) {
    return true;
  }
  return isNormalizedChat(data);
}

/**
 * Fast header sniff on the first 8 KB of a JSON Blob so huge 500MB+ compiled
 * bundles are detected immediately without calling blob.text().
 */
export async function peekIsCompiledBundle(blob) {
  if (!blob || typeof blob.slice !== 'function') return false;
  try {
    const head = await blob.slice(0, 8192).text();
    const trimmed = head.replace(/^\uFEFF/, '').trimStart();
    if (!trimmed.startsWith('{')) return false;
    if (/"format"\s*:\s*"the_rishikesh_files"/i.test(trimmed)) return true;
    if (/"layout"\s*:\s*"progressive"/i.test(trimmed)) return true;
    if (/"chatMedia"\s*:\s*\[/.test(trimmed) && /"chats"\s*:\s*\[/.test(trimmed)) return true;
    if (/"feedMedia"\s*:\s*\[/.test(trimmed) && /"chats"\s*:\s*\[/.test(trimmed)) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Converts a data: URL to a Blob without calling fetch() (respects
 * strict CSP `connect-src 'none'`).
 */
export function dataUrlToBlob(dataUrl, fallbackMime = 'application/octet-stream') {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return null;

  const header = dataUrl.slice(5, comma);
  const payload = dataUrl.slice(comma + 1);
  const isBase64 = /;base64\s*$/i.test(header);
  const mimeMatch = header.match(/^([^;,]+)/);
  const mime = mimeMatch ? mimeMatch[1].trim() : fallbackMime;

  try {
    if (isBase64) {
      const compact = /\s/.test(payload) ? payload.replace(/\s+/g, '') : payload;
      const binary = atob(compact);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(payload)], { type: mime });
  } catch {
    return null;
  }
}

/**
 * Converts a Blob to a base64 data: URL for self-contained JSON export.
 */
export async function blobToDataUrl(blob) {
  const mime = blob.type || 'application/octet-stream';
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function normalizeCompiledMessage(msg, idx) {
  return {
    id: Number.isFinite(msg.id) ? msg.id : idx,
    sender: typeof msg.sender === 'string' ? msg.sender : '',
    timestamp: Number.isFinite(msg.timestamp) ? msg.timestamp : 0,
    content: typeof msg.content === 'string' ? msg.content : '',
    type: typeof msg.type === 'string' ? msg.type : 'Generic',
    ...(msg.reaction ? { reaction: msg.reaction } : {}),
    reactions: Array.isArray(msg.reactions) ? msg.reactions : [],
    photos: Array.isArray(msg.photos) ? msg.photos : [],
    videos: Array.isArray(msg.videos) ? msg.videos : [],
    audioFiles: Array.isArray(msg.audioFiles) ? msg.audioFiles : [],
    share: msg.share && typeof msg.share === 'object' ? msg.share : null,
    sticker: msg.sticker && typeof msg.sticker === 'object' ? msg.sticker : null,
    ...(msg.repliedTo && typeof msg.repliedTo === 'object' ? { repliedTo: msg.repliedTo } : {}),
    ...(msg.isUnsent ? { isUnsent: true } : {}),
    ...(msg.isCall ? { isCall: true } : {}),
    ...(Number.isFinite(msg.callDuration) ? { callDuration: msg.callDuration } : {}),
  };
}

function normalizeCompiledMedia(list) {
  if (!Array.isArray(list)) return [];
  const items = [];
  for (const entry of list) {
    if (!entry || typeof entry.name !== 'string' || !entry.name) continue;
    const { blob: entryBlob, dataUrl, type: entryType } = entry;
    const name = normalizeMediaPath(entry.name);
    const mime = entryType || mimeFor(name);
    let blob = null;
    if (entryBlob instanceof Blob) {
      blob = entryBlob;
    } else if (typeof dataUrl === 'string') {
      blob = dataUrlToBlob(dataUrl, mime);
    }
    if (blob) items.push({ name, blob });
  }
  return items;
}

function inferFeedKind(entry, name, mime) {
  const rawKind = typeof entry?.kind === 'string' ? entry.kind.toLowerCase() : '';
  if (rawKind === 'video') return 'video';
  if (rawKind === 'image') return 'image';
  if (String(mime || '').toLowerCase().startsWith('video/')) return 'video';
  if (VIDEO_EXT_RE.test(name || '')) return 'video';
  return 'image';
}

function normalizeCompiledFeed(list, startIndex = 0) {
  if (!Array.isArray(list)) return [];
  const items = [];
  for (const [i, entry] of list.entries()) {
    if (!entry || typeof entry !== 'object') continue;
    const { blob: entryBlob, dataUrl, type: entryType, id, category, url, lowUrl, path: entryPath } = entry;
    const name = normalizeMediaPath(entry.name || entryPath || `media_${startIndex + i}`);
    const mime = entryType || mimeFor(name);
    const kind = inferFeedKind(entry, name, mime);
    let blob = null;
    if (entryBlob instanceof Blob) {
      blob = entryBlob;
    } else if (typeof dataUrl === 'string') {
      blob = dataUrlToBlob(dataUrl, mime);
    }
    const directUrl = !blob && typeof (url || entryPath) === 'string' && /^(https?:\/\/|data:|blob:|\.\/|\/)/i.test(url || entryPath)
      ? (url || entryPath)
      : null;
    if (!blob && !directUrl) continue;
    items.push({
      id: id || `feed-${startIndex + i}-${name}`,
      name,
      kind,
      category: typeof category === 'string' ? category : 'media',
      timestamp: Number.isFinite(entry.timestamp) ? entry.timestamp : 0,
      ...(blob ? { blob } : {}),
      ...(directUrl ? { url: directUrl } : {}),
      ...(typeof lowUrl === 'string' && lowUrl ? { lowUrl } : {}),
    });
  }
  return items;
}

function normalizeCompiledChatObject(c) {
  if (!c || !Array.isArray(c.messages) || c.messages.length === 0) return null;
  const messages = c.messages.map((m, idx) => normalizeCompiledMessage(m, idx));
  const participants = Array.isArray(c.participants) && c.participants.length > 0
    ? c.participants
    : [...new Set(messages.map((m) => m.sender).filter(Boolean))];
  const title = typeof c.title === 'string' && c.title ? c.title : participants.join(', ');
  const you = typeof c.you === 'string' && c.you ? c.you : (participants[0] || '');
  const normalized = {
    platform: typeof c.platform === 'string' ? c.platform : 'instagram',
    title,
    participants,
    you,
    youConfident: Boolean(c.youConfident),
    messages,
    media: normalizeCompiledMedia(c.media),
  };
  normalized.id = typeof c.id === 'string' && c.id ? c.id : chatId(normalized);
  return normalized;
}

/**
 * Parses a compiled THE_RISHIKESH_FILES bundle (or legacy chat array/object)
 * into `{ chats, feedMedia, label }`.
 */
function normalizeStagedChatMediaEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (typeof entry.chatId !== 'string' || !entry.chatId) return null;
  if (typeof entry.name !== 'string' || !entry.name) return null;
  const { blob: entryBlob, dataUrl, type: entryType } = entry;
  const name = normalizeMediaPath(entry.name);
  const mime = entryType || mimeFor(name);
  let blob = null;
  if (entryBlob instanceof Blob) {
    blob = entryBlob;
  } else if (typeof dataUrl === 'string') {
    blob = dataUrlToBlob(dataUrl, mime);
  }
  if (!blob) return null;
  return { chatId: entry.chatId, name, blob };
}

function attachStagedMedia(chats, stagedEntries) {
  if (!Array.isArray(stagedEntries) || stagedEntries.length === 0) return;
  const byId = new Map(chats.map((c) => [c.id, c]));
  for (const raw of stagedEntries) {
    const item = normalizeStagedChatMediaEntry(raw);
    if (!item) continue;
    const target = byId.get(item.chatId);
    if (!target) continue;
    target.media ||= [];
    if (!target.media.some((m) => m.name === item.name)) {
      target.media.push({ name: item.name, blob: item.blob });
    }
  }
}

/**
 * Parses a compiled THE_RISHIKESH_FILES bundle (v1 embedded, v2 progressive
 * chats-first, or legacy chat array/object) into `{ chats, feedMedia, label }`.
 */
export function parseCompiledBundle(data) {
  let rawChats = [];
  let rawFeed = [];
  let rawChatMedia = [];
  let rawHeavyMedia = [];
  let label = '';

  if (Array.isArray(data)) {
    rawChats = data;
  } else if (data && typeof data === 'object' && (hasCompiledFormatTag(data) || Array.isArray(data.chats) || Array.isArray(data.feedMedia))) {
    rawChats = Array.isArray(data.chats) ? data.chats : [];
    rawFeed = Array.isArray(data.feedMedia) ? data.feedMedia : [];
    rawChatMedia = Array.isArray(data.chatMedia) ? data.chatMedia : [];
    rawHeavyMedia = Array.isArray(data.heavyMedia) ? data.heavyMedia : [];
    label = typeof data.label === 'string' ? data.label : '';
  } else if (data && isNormalizedChat(data)) {
    rawChats = [data];
  }

  const chats = rawChats.map(normalizeCompiledChatObject).filter(Boolean);
  attachStagedMedia(chats, rawChatMedia);
  attachStagedMedia(chats, rawHeavyMedia);

  return {
    label,
    chats,
    feedMedia: normalizeCompiledFeed(rawFeed),
  };
}

const STREAM_PARSE_THRESHOLD_BYTES = 8 * 1024 * 1024;
const PROGRESSIVE_BATCH_ITEMS = 8;

function yieldMacrotask() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Streams a compiled THE_RISHIKESH_FILES JSON Blob section-by-section so
 * chats appear FIRST and media/feed/videos load systematically in small,
 * crash-safe batches without hitting V8's string limit or freezing the UI.
 */
export async function streamCompiledBundleFromStream(
  readableStream,
  totalBytes,
  onProgress,
  onStage,
  signal,
) {
  const reader = readableStream.getReader();
  const decoder = new TextDecoder();
  let bytesRead = 0;

  let section = null; // null | 'chats' | 'chatMedia' | 'feedMedia' | 'heavyMedia'
  let inString = false;
  let escaped = false;
  let depth = 0;
  let arrayDepth = 0;
  let objStart = -1;
  let objParts = [];
  let keyWindow = '';
  let lastProgressAt = 0;

  const chats = [];
  const feedMedia = [];
  const mediaByChatId = new Map();
  let chatCount = 0;
  let mediaCount = 0;
  let feedCount = 0;
  let chatsEmitted = false;
  let label = '';

  let pendingChatMediaBatch = [];
  let pendingHeavyMediaBatch = [];
  let pendingFeedBatch = [];

  const flushBatches = async (force = false) => {
    if (onStage && pendingChatMediaBatch.length > 0 && (force || pendingChatMediaBatch.length >= PROGRESSIVE_BATCH_ITEMS)) {
      const batch = pendingChatMediaBatch;
      pendingChatMediaBatch = [];
      onStage({ stage: 'chatMedia', items: batch, bytesRead, totalBytes });
      await yieldMacrotask();
    }
    if (onStage && pendingFeedBatch.length > 0 && (force || pendingFeedBatch.length >= PROGRESSIVE_BATCH_ITEMS)) {
      const batch = pendingFeedBatch;
      pendingFeedBatch = [];
      onStage({ stage: 'feedMedia', items: batch, feedTotalCount: feedCount, bytesRead, totalBytes });
      await yieldMacrotask();
    }
    if (onStage && pendingHeavyMediaBatch.length > 0 && (force || pendingHeavyMediaBatch.length >= 2)) {
      const batch = pendingHeavyMediaBatch;
      pendingHeavyMediaBatch = [];
      onStage({ stage: 'heavyMedia', items: batch, bytesRead, totalBytes });
      await yieldMacrotask();
    }
  };

  const emitChatsIfReady = () => {
    if (!onStage || chatsEmitted || chats.length === 0) return;
    chatsEmitted = true;
    onStage({ stage: 'chats', chats: [...chats], label, bytesRead, totalBytes });
  };

  const report = (force = false) => {
    const now = Date.now();
    if (!force && now - lastProgressAt < 120) return;
    lastProgressAt = now;
    const pct = totalBytes > 0 ? Math.min(99, Math.round((bytesRead / totalBytes) * 100)) : 0;
    let stageLabel = 'Loading chats';
    if (section === 'chatMedia') stageLabel = 'Loading photos & audio';
    else if (section === 'feedMedia') stageLabel = 'Loading feed media';
    else if (section === 'heavyMedia') stageLabel = 'Loading videos';
    else if (chatsEmitted) stageLabel = 'Loading media';
    onProgress?.(
      `${stageLabel} (${pct}%) · ${chatCount} chats · ${mediaCount} media · ${feedCount} feed…`,
    );
  };

  const handleCompletedObject = (rawText) => {
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return;
    }
    if (section === 'chats') {
      const normalized = normalizeCompiledChatObject(parsed);
      if (!normalized) return;
      chatCount += 1;
      chats.push(normalized);
      mediaByChatId.set(normalized.id, normalized);
    } else if (section === 'chatMedia' || section === 'heavyMedia') {
      let item = null;
      try {
        item = normalizeStagedChatMediaEntry(parsed);
      } catch {
        return;
      }
      if (!item) return;
      mediaCount += 1;
      if (onStage) {
        if (section === 'chatMedia') pendingChatMediaBatch.push(item);
        else pendingHeavyMediaBatch.push(item);
      } else {
        const target = mediaByChatId.get(item.chatId);
        if (target) {
          target.media ||= [];
          if (!target.media.some((m) => m.name === item.name)) {
            target.media.push({ name: item.name, blob: item.blob });
          }
        }
      }
    } else if (section === 'feedMedia') {
      let item;
      try {
        [item] = normalizeCompiledFeed([parsed], feedCount);
      } catch {
        return;
      }
      if (!item) return;
      feedCount += 1;
      if (onStage) {
        pendingFeedBatch.push(item);
      } else {
        feedMedia.push(item);
      }
    }
  };

  const scanChunk = (chunk, isLast) => {
    const len = chunk.length;
    if (objStart === 0 && depth > 0) {
      objStart = 0;
    } else {
      objStart = -1;
    }

    for (let i = 0; i < len; i++) {
      const ch = chunk[i];

      if (inString) {
        if (section === null && depth === 0) {
          keyWindow = `${keyWindow}${ch}`.slice(-64);
        }
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
          if (section === null && depth === 0 && !label) {
            const lm = keyWindow.match(/"label"\s*:\s*"([^"]*)"$/);
            if (lm) label = lm[1];
          }
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
        if (section === null && depth === 0) {
          keyWindow = `${keyWindow}${ch}`.slice(-64);
        }
        continue;
      }

      if (section === null) {
        keyWindow = `${keyWindow}${ch}`.slice(-64);
        if (ch === '[') {
          if (/"chats"\s*:\s*\[$/.test(keyWindow)) {
            section = 'chats';
            arrayDepth = 1;
            keyWindow = '';
          } else if (/"chatMedia"\s*:\s*\[$/.test(keyWindow)) {
            section = 'chatMedia';
            arrayDepth = 1;
            keyWindow = '';
          } else if (/"feedMedia"\s*:\s*\[$/.test(keyWindow)) {
            section = 'feedMedia';
            arrayDepth = 1;
            keyWindow = '';
          } else if (/"heavyMedia"\s*:\s*\[$/.test(keyWindow)) {
            section = 'heavyMedia';
            arrayDepth = 1;
            keyWindow = '';
          }
        }
        continue;
      }

      if (depth === 0) {
        if (ch === '{') {
          depth = 1;
          objStart = i;
          objParts = [];
        } else if (ch === ']') {
          arrayDepth -= 1;
          if (arrayDepth === 0) {
            const finishedSection = section;
            section = null;
            keyWindow = '';
            if (finishedSection === 'chats') {
              emitChatsIfReady();
            }
          }
        }
        continue;
      }

      if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          const slice = chunk.slice(objStart, i + 1);
          objParts.push(slice);
          const rawObj = objParts.join('');
          objParts = [];
          objStart = -1;
          handleCompletedObject(rawObj);
        }
      }
    }

    if (depth > 0 && objStart >= 0) {
      objParts.push(chunk.slice(objStart));
      objStart = 0;
    }

    if (isLast && depth > 0 && objParts.length > 0) {
      objParts = [];
      objStart = -1;
    }
  };

  let streamDone = false;
  while (!streamDone) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => {});
      throw new DOMException('Cancelled', 'AbortError');
    }
    const { done, value } = await reader.read();
    if (done) {
      streamDone = true;
      const tail = decoder.decode();
      if (tail) scanChunk(tail, true);
      emitChatsIfReady();
      await flushBatches(true);
    } else {
      bytesRead += value.byteLength;
      const text = decoder.decode(value, { stream: true });
      scanChunk(text, false);
      await flushBatches(false);
      report(false);
    }
  }

  report(true);
  return {
    label,
    chats: onStage ? [] : chats,
    feedMedia: onStage ? [] : feedMedia,
    progressive: Boolean(onStage),
    totalChats: chatCount,
    totalMedia: mediaCount,
    totalFeed: feedCount,
  };
}

async function streamCompiledBundleBlob(blob, onProgress, onStage) {
  return streamCompiledBundleFromStream(blob.stream(), blob.size || 0, onProgress, onStage);
}

/**
 * Checks quickly whether a Blob is a v2 progressive (`layout: "progressive"`)
 * bundle whose chats sit at the very top of the file.
 */
export async function peekIsProgressiveBundle(blob) {
  if (!blob || typeof blob.slice !== 'function') return false;
  try {
    const head = await blob.slice(0, 4096).text();
    const trimmed = head.replace(/^\uFEFF/, '').trimStart();
    if (!trimmed.startsWith('{')) return false;
    return /"layout"\s*:\s*"progressive"/i.test(trimmed);
  } catch {
    return false;
  }
}

/**
 * Parses a compiled bundle from a Blob, automatically streaming progressive v2
 * files or files >= 8 MB so chats load FIRST and heavy media loads systematically
 * in crash-safe batches.
 */
export async function parseCompiledBundleFromBlob(blob, onProgress, onStage) {
  onProgress?.('Detected compiled THE_RISHIKESH_FILES bundle…');
  const progressiveHint = onStage ? await peekIsProgressiveBundle(blob) : false;
  if ((progressiveHint || blob.size >= STREAM_PARSE_THRESHOLD_BYTES) && typeof blob.stream === 'function') {
    return streamCompiledBundleBlob(blob, onProgress, progressiveHint || blob.size >= STREAM_PARSE_THRESHOLD_BYTES ? onStage : undefined);
  }
  const text = (await blob.text()).replace(/^\uFEFF/, '');
  const data = JSON.parse(text);
  if (!isCompiledBundle(data)) return null;
  onProgress?.('Decoding compiled chats and media…');
  return parseCompiledBundle(data);
}

function collectAllowedMediaNames(messages) {
  const allowed = new Set();
  for (const m of messages) {
    for (const p of m.photos || []) {
      if (p.uri) allowed.add(normalizeMediaPath(p.uri));
    }
    for (const v of m.videos || []) {
      if (v.uri) allowed.add(normalizeMediaPath(v.uri));
    }
    for (const a of m.audioFiles || []) {
      if (a.uri) allowed.add(normalizeMediaPath(a.uri));
    }
    if (m.sticker?.uri) allowed.add(normalizeMediaPath(m.sticker.uri));
  }
  return allowed;
}

/**
 * Serializes selected chats (and optional non-chat feedMedia) into the single
 * compiled JSON bundle format.
 */
export async function buildCompiledBundle(chats, feedMedia, options, onProgress) {
  const {
    includePhotos = true,
    includeVideos = true,
    includeAudio = true,
    includeStickers = true,
    includeReactions = true,
    includeShares = true,
    includeFeed = true,
    embedMedia = true,
    label = '',
  } = options;

  const outChats = [];
  const totalBlobs =
    chats.reduce((sum, c) => sum + (embedMedia ? (c.media?.length || 0) : 0), 0)
    + (includeFeed && embedMedia ? feedMedia.length : 0);
  let done = 0;

  for (const chat of chats) {
    const messages = chat.messages.map((m) => {
      const next = {
        sender: m.sender,
        timestamp: m.timestamp,
        content: m.content,
        type: m.type,
        ...(m.reaction ? { reaction: m.reaction } : {}),
        reactions: includeReactions ? (m.reactions || []) : [],
        photos: includePhotos ? (m.photos || []) : [],
        videos: includeVideos ? (m.videos || []) : [],
        audioFiles: includeAudio ? (m.audioFiles || []) : [],
        share: includeShares ? (m.share || null) : null,
        sticker: includeStickers ? (m.sticker || null) : null,
        ...(m.repliedTo ? { repliedTo: m.repliedTo } : {}),
        ...(m.isUnsent ? { isUnsent: true } : {}),
        ...(m.isCall ? { isCall: true } : {}),
        ...(Number.isFinite(m.callDuration) ? { callDuration: m.callDuration } : {}),
      };
      return next;
    });

    const allowedUris = collectAllowedMediaNames(messages);
    const outMedia = [];
    for (const item of chat.media || []) {
      const normName = normalizeMediaPath(item.name);
      if (!allowedUris.has(normName)) {
        done++;
        continue;
      }
      if (embedMedia && item.blob instanceof Blob) {
        done++;
        if (done === 1 || done % 5 === 0 || done === totalBlobs) {
          onProgress?.(`Embedding media (${done} / ${totalBlobs})…`);
        }
        const dataUrl = await blobToDataUrl(item.blob);
        outMedia.push({
          name: normName,
          type: item.blob.type || mimeFor(normName),
          dataUrl,
        });
      } else {
        outMedia.push({
          name: normName,
          type: item.blob?.type || mimeFor(normName),
        });
      }
    }

    outChats.push({
      id: chat.id,
      title: chat.title,
      platform: chat.platform,
      participants: chat.participants,
      you: chat.you,
      youConfident: chat.youConfident,
      messages,
      media: outMedia,
    });
  }

  const outFeed = [];
  if (includeFeed && feedMedia.length > 0) {
    for (const item of feedMedia) {
      if (item.kind === 'image' && !includePhotos) continue;
      if (item.kind === 'video' && !includeVideos) continue;
      if (embedMedia && item.blob instanceof Blob) {
        done++;
        if (done === 1 || done % 5 === 0 || done === totalBlobs) {
          onProgress?.(`Embedding feed media (${done} / ${totalBlobs})…`);
        }
        const dataUrl = await blobToDataUrl(item.blob);
        outFeed.push({
          id: item.id,
          name: item.name,
          kind: item.kind,
          category: item.category,
          timestamp: item.timestamp || 0,
          type: item.blob.type || mimeFor(item.name),
          dataUrl,
        });
      } else {
        outFeed.push({
          id: item.id,
          name: item.name,
          kind: item.kind,
          category: item.category,
          timestamp: item.timestamp || 0,
          type: item.blob?.type || mimeFor(item.name),
        });
      }
    }
  }

  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    ...(label ? { label } : {}),
    chats: outChats,
    feedMedia: outFeed,
  };
}

/**
 * Serializes a single chat (with optional embedded base64 media) into a JSON
 * string chunk so huge 500MB+ exports never hold the entire bundle string in RAM.
 */
export async function serializeChatChunk(chat, options, { onMediaProgress, shouldStop } = {}) {
  const {
    includePhotos = true,
    includeVideos = true,
    includeAudio = true,
    includeStickers = true,
    includeReactions = true,
    includeShares = true,
    embedMedia = true,
    compression = null,
  } = options;

  const messages = (chat.messages || []).map((m) => ({
    sender: m.sender,
    timestamp: m.timestamp,
    content: m.content,
    type: m.type,
    ...(m.reaction ? { reaction: m.reaction } : {}),
    reactions: includeReactions ? (m.reactions || []) : [],
    photos: includePhotos ? (m.photos || []) : [],
    videos: includeVideos ? (m.videos || []) : [],
    audioFiles: includeAudio ? (m.audioFiles || []) : [],
    share: includeShares ? (m.share || null) : null,
    sticker: includeStickers ? (m.sticker || null) : null,
    ...(m.repliedTo ? { repliedTo: m.repliedTo } : {}),
    ...(m.isUnsent ? { isUnsent: true } : {}),
    ...(m.isCall ? { isCall: true } : {}),
    ...(Number.isFinite(m.callDuration) ? { callDuration: m.callDuration } : {}),
  }));

  const allowedUris = collectAllowedMediaNames(messages);
  const mediaEntries = (chat.media || []).filter((item) => allowedUris.has(normalizeMediaPath(item.name)));
  const outMedia = [];

  for (const [idx, item] of mediaEntries.entries()) {
    if (shouldStop?.()) return null;
    const normName = normalizeMediaPath(item.name);
    if (embedMedia && item.blob instanceof Blob) {
      onMediaProgress?.(idx + 1, mediaEntries.length, normName);
      const { blob: finalBlob } = compression
        ? await maybeCompressMediaBlob(item.blob, normName, '', compression, { shouldStop })
        : { blob: item.blob };
      if (shouldStop?.()) return null;
      const dataUrl = await blobToDataUrl(finalBlob);
      outMedia.push({
        name: normName,
        type: finalBlob.type || mimeFor(normName),
        dataUrl,
      });
    } else {
      outMedia.push({
        name: normName,
        type: item.blob?.type || mimeFor(normName),
      });
    }
  }

  return JSON.stringify({
    id: chat.id,
    title: chat.title,
    platform: chat.platform,
    participants: chat.participants,
    you: chat.you,
    youConfident: chat.youConfident,
    messages,
    media: outMedia,
  });
}

/**
 * Filters a chat's messages according to export options and returns both the
 * filtered messages and the set of referenced normalized media URIs (plus a
 * lookup of URIs that belong to stickers so they load before heavy files).
 */
export function filterChatMessagesForExport(messages = [], options = {}) {
  const {
    includePhotos = true,
    includeVideos = true,
    includeAudio = true,
    includeStickers = true,
    includeReactions = true,
    includeShares = true,
  } = options;

  const stickerUris = new Set();
  const filtered = messages.map((m) => {
    const nextSticker = includeStickers ? (m.sticker || null) : null;
    if (nextSticker?.uri) stickerUris.add(normalizeMediaPath(nextSticker.uri));
    return {
      sender: m.sender,
      timestamp: m.timestamp,
      content: m.content,
      type: m.type,
      ...(m.reaction ? { reaction: m.reaction } : {}),
      reactions: includeReactions ? (m.reactions || []) : [],
      photos: includePhotos ? (m.photos || []) : [],
      videos: includeVideos ? (m.videos || []) : [],
      audioFiles: includeAudio ? (m.audioFiles || []) : [],
      share: includeShares ? (m.share || null) : null,
      sticker: nextSticker,
      ...(m.repliedTo ? { repliedTo: m.repliedTo } : {}),
      ...(m.isUnsent ? { isUnsent: true } : {}),
      ...(m.isCall ? { isCall: true } : {}),
      ...(Number.isFinite(m.callDuration) ? { callDuration: m.callDuration } : {}),
    };
  });

  return { messages: filtered, allowedUris: collectAllowedMediaNames(filtered), stickerUris };
}

/**
 * Serializes a text-only chat chunk (empty `media: []`) for Stage 1 of the
 * v2 progressive JSON format so all chats appear instantaneously on import.
 */
export function serializeChatTextOnlyChunk(chat, options = {}) {
  const { messages, allowedUris, stickerUris } = filterChatMessagesForExport(chat.messages || [], options);
  const chunk = JSON.stringify({
    id: chat.id,
    title: chat.title,
    platform: chat.platform,
    participants: chat.participants,
    you: chat.you,
    youConfident: chat.youConfident,
    messages,
    media: [],
  });
  return { chunk, allowedUris, stickerUris };
}

/**
 * Serializes one individual chat media entry (with `chatId`) so progressive
 * exports stream stickers -> audio -> photos -> videos smallest-first.
 */
export async function serializeChatMediaItemChunk(chatIdValue, name, blob, { embedMedia = true, kind, size } = {}) {
  const normName = normalizeMediaPath(name);
  const type = blob?.type || mimeFor(normName);
  const resolvedKind = kind || classifyMediaKind(normName, type);
  const base = {
    chatId: chatIdValue,
    name: normName,
    type,
    kind: resolvedKind,
    size: Number.isFinite(size) ? size : (blob?.size || 0),
  };

  if (embedMedia && blob instanceof Blob) {
    return JSON.stringify({
      ...base,
      dataUrl: await blobToDataUrl(blob),
    });
  }
  return JSON.stringify(base);
}

/**
 * Serializes a single non-chat feedMedia item into a JSON string chunk.
 */
export async function serializeFeedItemChunk(item, options, { shouldStop } = {}) {
  const { includePhotos = true, includeVideos = true, embedMedia = true, compression = null } = options;
  if (item.kind === 'image' && !includePhotos) return null;
  if (item.kind === 'video' && !includeVideos) return null;

  let finalBlob = item.blob;
  if (embedMedia && item.blob instanceof Blob && compression) {
    const res = await maybeCompressMediaBlob(item.blob, item.name, item.kind, compression, { shouldStop });
    finalBlob = res.blob;
  }

  const base = {
    id: item.id,
    name: item.name,
    kind: item.kind,
    category: item.category,
    timestamp: item.timestamp || 0,
    type: finalBlob?.type || mimeFor(item.name),
  };

  if (embedMedia && finalBlob instanceof Blob) {
    return JSON.stringify({
      ...base,
      dataUrl: await blobToDataUrl(finalBlob),
    });
  }
  return JSON.stringify({
    ...base,
    ...(item.url ? { url: item.url } : {}),
    ...(item.lowUrl ? { lowUrl: item.lowUrl } : {}),
  });
}
