/**
 * Import entry point: Instagram-only parser supporting:
 *   - Full Instagram data export .zip archives (JSON or HTML format, Zip64 included)
 *   - Single-chat .zip archives (JSON or HTML)
 *   - Loose message_*.json, message_*.html, or reported_conversations*.html files
 *   - Unzipped Instagram export folders (JSON/HTML + referenced media via relativePath)
 *
 * Every chat is normalized to:
 *   { id, title, platform, participants, you, youConfident, messages, media }
 * where `media` is an array of { name, blob } containing only media referenced
 * by that chat's messages.
 */

import {
  isInstagramExport,
  parseInstagram,
  fixEncoding,
  normalizeMediaPath,
  collectMediaUris,
} from './instagram.js';
import {
  isInstagramHtmlExport,
  parseInstagramHtmlExport,
  parseInstagramIndexHtml,
} from './instagramHtml.js';
import {
  isCompiledBundle,
  parseCompiledBundle,
  peekIsCompiledBundle,
  parseCompiledBundleFromBlob,
} from '../utils/bundleFormat.js';
import { chatId, mimeFor } from './common.js';
import { openZip } from './zip.js';

const NOT_INSTAGRAM =
  "This doesn't look like an Instagram export. Upload the downloaded Instagram .zip (JSON or HTML), message_*.json / message_*.html files, or a compiled THE_RISHIKESH_FILES .json file.";

const NO_MESSAGES_IN_ZIP =
  'No Instagram messages found in this .zip. Make sure you included Messages (JSON or HTML format) when requesting your Instagram export.';

const MESSAGE_JSON_RE = /(^|\/)message_\d+\.json$/i;
const MESSAGE_HTML_RE = /(^|\/)(message_\d+|reported_conversations(_\w+)?)\.html?$/i;
const AI_THREAD_HTML_RE = /(^|\/)ai_conversations\/[^/]+\.html?$/i;
const INDEX_HTML_RE = /(^|\/)(chats|ai_conversations)(_\w+)?\.html?$/i;
const MESSAGES_PREFIX_RE = /(^|\/)(messages\/.*)$/i;
const EXTERNAL_URL_RE = /^https?:\/\//i;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif)$/i;
const VIDEO_EXT_RE = /\.(mp4|mov|webm|m4v)$/i;
const UI_ASSET_RE = /(^|\/)files\/.*\.(png|jpe?g|svg|gif)$/i;
const MAX_FEED_ITEMS = 120;
const MIN_FEED_BYTES = 1024;

function safeDecodeUri(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function dirname(path) {
  const norm = normalizeMediaPath(path);
  const slash = norm.lastIndexOf('/');
  return slash === -1 ? '' : norm.slice(0, slash);
}

function buildEntryIndex(entries) {
  const byPath = new Map();
  const byLower = new Map();
  const byMessagesSuffix = new Map();

  for (const entry of entries) {
    const norm = normalizeMediaPath(entry.name);
    if (!norm) continue;
    byPath.set(norm, entry);
    byLower.set(norm.toLowerCase(), entry);

    const decoded = normalizeMediaPath(safeDecodeUri(norm));
    if (decoded && decoded !== norm) {
      if (!byPath.has(decoded)) byPath.set(decoded, entry);
      if (!byLower.has(decoded.toLowerCase())) byLower.set(decoded.toLowerCase(), entry);
    }

    const suffix = norm.match(MESSAGES_PREFIX_RE);
    if (suffix) {
      const key = suffix[2].toLowerCase();
      if (!byMessagesSuffix.has(key)) byMessagesSuffix.set(key, entry);
    }
  }

  return { byPath, byLower, byMessagesSuffix };
}

function findEntry(uri, index) {
  const candidates = [uri];
  const decoded = safeDecodeUri(uri);
  if (decoded !== uri) candidates.push(decoded);
  const fixed = fixEncoding(uri);
  if (fixed !== uri) candidates.push(fixed);

  for (const candidate of candidates) {
    const norm = normalizeMediaPath(candidate);
    if (!norm) continue;

    const exact = index.byPath.get(norm);
    if (exact) return exact;

    const lower = index.byLower.get(norm.toLowerCase());
    if (lower) return lower;

    const suffix = norm.match(MESSAGES_PREFIX_RE);
    if (suffix) {
      const matched = index.byMessagesSuffix.get(suffix[2].toLowerCase());
      if (matched) return matched;
    }
  }

  return null;
}

async function attachReferencedMedia(chats, index, readBlob, onProgress) {
  const totalUris = chats.reduce((sum, c) => sum + collectMediaUris(c.messages).size, 0);
  let checked = 0;

  for (const chat of chats) {
    const uris = collectMediaUris(chat.messages);
    const media = [];

    for (const uri of uris) {
      checked++;
      if (checked % 50 === 0) {
        onProgress?.(`Linking media (${checked} / ${totalUris})…`);
      }
      if (EXTERNAL_URL_RE.test(uri)) continue;

      const entry = findEntry(uri, index);
      if (!entry) continue;

      try {
        const blob = await readBlob(entry, mimeFor(uri));
        if (blob) media.push({ name: uri, blob });
      } catch {
        // Unreadable attachment (encrypted or unsupported method): leave placeholder
      }
    }

    chat.media = media;
  }
}

function applyIndexTitles(exports, titleMap) {
  if (titleMap.size === 0) return exports;
  return exports.map((exp) => {
    if (!exp._sourcePath) return exp;
    const norm = normalizeMediaPath(exp._sourcePath).toLowerCase();
    const folder = dirname(norm);
    const betterTitle = titleMap.get(norm) || titleMap.get(folder);
    return betterTitle ? { ...exp, title: betterTitle } : exp;
  });
}

function registerIndexEntries(indexData, titleMap) {
  for (const item of indexData.entries) {
    const href = normalizeMediaPath(item.href).toLowerCase();
    if (!href || !item.title) continue;
    titleMap.set(href, item.title);
    const folder = dirname(href);
    if (folder) titleMap.set(folder, item.title);
  }
}

async function readMessageExports(entries, format, onProgress, titleMap) {
  const exports = [];
  for (const [i, entry] of entries.entries()) {
    if (entries.length > 1 && (i === 0 || (i + 1) % 5 === 0 || i + 1 === entries.length)) {
      onProgress?.(`Reading chats (${i + 1} / ${entries.length})…`);
    }
    try {
      if (format === 'json') {
        const text = await (await entry.blob('application/json')).text();
        const data = JSON.parse(text);
        if (isInstagramExport(data)) exports.push(data);
      } else {
        const html = await (await entry.blob('text/html')).text();
        if (!isInstagramHtmlExport(html)) continue;

        const parsedList = parseInstagramHtmlExport(html, entry.name);
        if (parsedList.length > 0) {
          for (const parsed of parsedList) {
            exports.push({ ...parsed, _sourcePath: entry.name });
          }
        } else if (titleMap) {
          const indexData = parseInstagramIndexHtml(html);
          if (indexData.entries.length > 0) registerIndexEntries(indexData, titleMap);
        }
      }
    } catch {
      // Skip unrelated or malformed entries so one bad file doesn't fail the whole export
    }
  }
  return titleMap ? applyIndexTitles(exports, titleMap) : exports;
}

function indexOnlyMessage(indexData) {
  return `This is an Instagram index file (${indexData.title} — ${indexData.entries.length} conversations listed). It only links to the chats, not the messages inside them. Upload your full Instagram .zip or the message_*.html files inside messages/inbox/ to view them.`;
}

async function readInstagramZip(fileName, blob, onProgress) {
  onProgress?.('Opening Instagram archive…');
  let entries;
  try {
    entries = await openZip(blob);
  } catch (err) {
    throw new Error(`${fileName}: ${err.message}.`, { cause: err });
  }

  const files = entries
    .filter((e) => !e.name.endsWith('/') && !e.name.includes('__MACOSX'))
    .map((e) => ({ ...e, name: normalizeMediaPath(e.name) }));

  // Read any chats.html / ai_conversations.html index first for clean titles
  const titleMap = new Map();
  let lastIndex = null;
  for (const entry of files.filter((e) => INDEX_HTML_RE.test(e.name))) {
    try {
      const html = await (await entry.blob('text/html')).text();
      const indexData = parseInstagramIndexHtml(html);
      if (indexData.entries.length > 0) {
        registerIndexEntries(indexData, titleMap);
        lastIndex = indexData;
      }
    } catch {
      // Ignore unreadable index files
    }
  }

  let jsonFiles = files.filter((e) => MESSAGE_JSON_RE.test(e.name));
  let htmlFiles = files.filter((e) => MESSAGE_HTML_RE.test(e.name) || AI_THREAD_HTML_RE.test(e.name));

  let usedFallback = false;
  if (jsonFiles.length === 0 && htmlFiles.length === 0) {
    usedFallback = true;
    jsonFiles = files.filter(
      (e) => e.name.toLowerCase().endsWith('.json') && /(^|\/)messages\//i.test(e.name),
    );
    if (jsonFiles.length === 0) {
      jsonFiles = files.filter((e) => e.name.toLowerCase().endsWith('.json') && !e.name.includes('/'));
    }
    htmlFiles = files.filter(
      (e) => /\.html?$/i.test(e.name) && /(^|\/)messages\//i.test(e.name) && !INDEX_HTML_RE.test(e.name),
    );
    if (htmlFiles.length === 0) {
      htmlFiles = files.filter((e) => /\.html?$/i.test(e.name) && !e.name.includes('/') && !INDEX_HTML_RE.test(e.name));
    }
  }

  if (jsonFiles.length === 0 && htmlFiles.length === 0) {
    if (lastIndex) throw new Error(indexOnlyMessage(lastIndex));
    throw new Error(NO_MESSAGES_IN_ZIP);
  }

  let exports = [];
  if (jsonFiles.length > 0) {
    exports = await readMessageExports(jsonFiles, 'json', onProgress);
  }
  if (exports.length === 0 && htmlFiles.length > 0) {
    exports = await readMessageExports(htmlFiles, 'html', onProgress, titleMap);
  }

  if (exports.length === 0) {
    if (lastIndex) throw new Error(indexOnlyMessage(lastIndex));
    throw new Error(usedFallback ? NOT_INSTAGRAM : NO_MESSAGES_IN_ZIP);
  }

  return { exports, index: buildEntryIndex(files), files };
}

function isFeedMediaPath(path) {
  if (!path) return false;
  if (/(^|\/)messages\//i.test(path)) return false;
  if (path.includes('__MACOSX') || UI_ASSET_RE.test(path)) return false;
  return IMAGE_EXT_RE.test(path) || VIDEO_EXT_RE.test(path);
}

function inferFeedCategory(path) {
  const lower = path.toLowerCase();
  if (/(^|\/)reels?\//.test(lower)) return 'reels';
  if (/(^|\/)stories\//.test(lower)) return 'stories';
  if (/(^|\/)archived_posts?\//.test(lower)) return 'archived';
  if (/(^|\/)profile\//.test(lower)) return 'profile';
  if (/(^|\/)posts?\//.test(lower)) return 'posts';
  if (/(^|\/)other\//.test(lower)) return 'media';
  return 'media';
}

function inferFeedTimestamp(path) {
  // Match Meta's typical YYYYMM folder (e.g. media/posts/202604/...)
  const ymMatch = path.match(/(?:^|\/)(20\d{2})(0[1-9]|1[0-2])(?:\/|$|_)/);
  if (ymMatch) {
    const year = Number.parseInt(ymMatch[1], 10);
    const month = Number.parseInt(ymMatch[2], 10) - 1;
    return new Date(year, month, 1).getTime();
  }
  return 0;
}

function shuffleInPlace(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

async function collectNonChatFeedMedia(entries, usedChatMediaNames, readBlob, onProgress) {
  const candidates = entries.filter((entry) => {
    const norm = normalizeMediaPath(entry.name);
    if (!isFeedMediaPath(norm)) return false;
    if (usedChatMediaNames.has(norm.toLowerCase())) return false;
    const size = typeof entry.size === 'number' ? entry.size : (entry.blob?.size ?? MIN_FEED_BYTES);
    return size >= MIN_FEED_BYTES;
  });

  if (candidates.length === 0) return { items: [], totalCount: 0 };

  shuffleInPlace(candidates);
  const selected = candidates.slice(0, MAX_FEED_ITEMS);
  const items = [];

  for (const [i, entry] of selected.entries()) {
    if (selected.length > 5 && (i === 0 || (i + 1) % 10 === 0 || i + 1 === selected.length)) {
      onProgress?.(`Loading feed media (${i + 1} / ${selected.length})…`);
    }
    const norm = normalizeMediaPath(entry.name);
    const kind = VIDEO_EXT_RE.test(norm) ? 'video' : 'image';
    try {
      const blob = await readBlob(entry, mimeFor(norm));
      if (!blob) continue;
      items.push({
        id: `feed-${i}-${norm}`,
        name: norm,
        kind,
        category: inferFeedCategory(norm),
        timestamp: inferFeedTimestamp(norm),
        blob,
      });
    } catch {
      // Skip unreadable media entries
    }
  }

  return { items, totalCount: candidates.length };
}

function registerChatMediaPaths(chats, set) {
  for (const chat of chats) {
    for (const m of chat.media || []) {
      set.add(normalizeMediaPath(m.name).toLowerCase());
    }
    for (const uri of collectMediaUris(chat.messages)) {
      set.add(normalizeMediaPath(uri).toLowerCase());
    }
  }
}

/**
 * Full import returning both normalized chats and non-chat feed media.
 *
 * @param {Array<{ name: string, relativePath?: string, text?: string, blob?: Blob }>} files
 * @param {object} [opts]
 * @param {(status: string) => void} [opts.onProgress]
 * @returns {Promise<{ chats: object[], feedMedia: object[], feedTotalCount: number }>}
 */
export async function parseImportBundle(files, { onProgress, onStage } = {}) {
  const instagram = [];
  const chats = [];
  const feedMedia = [];
  let feedTotalCount = 0;
  let sawProgressive = false;
  const looseMediaEntries = [];
  const usedChatMediaNames = new Set();
  const titleMap = new Map();
  let lastIndex = null;
  let sawZip = false;
  let sawChatFile = false;
  let sawCompiled = false;

  for (const file of files) {
    const path = normalizeMediaPath(file.relativePath || file.name);
    const lower = path.toLowerCase();

    if (lower.endsWith('.zip')) {
      sawZip = true;
      const { exports, index, files: zipFiles } = await readInstagramZip(file.name, file.blob, onProgress);
      const parsed = parseInstagram(exports);
      await attachReferencedMedia(
        parsed,
        index,
        (entry, type) => entry.blob(type),
        onProgress,
      );
      registerChatMediaPaths(parsed, usedChatMediaNames);
      const zipFeed = await collectNonChatFeedMedia(
        zipFiles,
        usedChatMediaNames,
        (entry, type) => entry.blob(type),
        onProgress,
      );
      feedMedia.push(...zipFeed.items);
      feedTotalCount += zipFeed.totalCount;
      chats.push(...parsed);
      continue;
    }

    if (lower.endsWith('.json')) {
      sawChatFile = true;
      const looksCompiledByName = /the_rishikesh_files/i.test(file.name);
      if (!file.text && file.blob && (looksCompiledByName || await peekIsCompiledBundle(file.blob))) {
        try {
          const bundle = await parseCompiledBundleFromBlob(file.blob, onProgress, onStage);
          if (bundle) {
            sawCompiled = true;
            if (bundle.progressive) {
              sawProgressive = true;
              feedTotalCount += bundle.totalFeed || 0;
              continue;
            }
            chats.push(...bundle.chats);
            feedMedia.push(...bundle.feedMedia);
            feedTotalCount += bundle.feedMedia.length;
            registerChatMediaPaths(bundle.chats, usedChatMediaNames);
            continue;
          }
        } catch (err) {
          if (files.length === 1) {
            throw new Error(`${file.name}: ${err?.message || 'invalid compiled JSON bundle.'}`, { cause: err });
          }
          continue;
        }
      }

      const rawText = file.text ?? (await file.blob.text());
      const text = rawText.replace(/^\uFEFF/, '');
      let data;
      try {
        data = JSON.parse(text);
      } catch (err) {
        if (files.length === 1) {
          throw new Error(`${file.name}: invalid JSON (${err?.message || 'parse error'}).`, { cause: err });
        }
        continue;
      }

      if (isCompiledBundle(data)) {
        sawCompiled = true;
        onProgress?.('Decoding compiled THE_RISHIKESH_FILES bundle…');
        const bundle = parseCompiledBundle(data);
        chats.push(...bundle.chats);
        feedMedia.push(...bundle.feedMedia);
        feedTotalCount += bundle.feedMedia.length;
        registerChatMediaPaths(bundle.chats, usedChatMediaNames);
      } else if (isInstagramExport(data)) {
        instagram.push(data);
      } else if (files.length === 1) {
        throw new Error(`${file.name}: ${NOT_INSTAGRAM}`);
      }
      continue;
    }

    if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      sawChatFile = true;
      const html = file.text ?? (await file.blob.text());
      if (!isInstagramHtmlExport(html)) {
        if (files.length === 1) throw new Error(`${file.name}: ${NOT_INSTAGRAM}`);
        continue;
      }

      const parsedList = parseInstagramHtmlExport(html, path);
      if (parsedList.length > 0) {
        for (const parsed of parsedList) {
          instagram.push({ ...parsed, _sourcePath: path });
        }
        continue;
      }

      const indexData = parseInstagramIndexHtml(html);
      if (indexData.entries.length > 0) {
        registerIndexEntries(indexData, titleMap);
        lastIndex = indexData;
      } else if (files.length === 1) {
        throw new Error('No messages found in the selected Instagram HTML file.');
      }
      continue;
    }

    if (file.blob) {
      looseMediaEntries.push({ name: path, blob: file.blob });
    } else if (files.length === 1) {
      throw new Error(`${file.name}: ${NOT_INSTAGRAM}`);
    }
  }

  if (instagram.length > 0) {
    onProgress?.('Parsing Instagram messages…');
    const titled = applyIndexTitles(instagram, titleMap);
    const parsed = parseInstagram(titled);
    if (looseMediaEntries.length > 0) {
      const index = buildEntryIndex(looseMediaEntries);
      await attachReferencedMedia(
        parsed,
        index,
        (entry, type) => Promise.resolve(entry.blob.slice(0, entry.blob.size, type)),
        onProgress,
      );
    }
    registerChatMediaPaths(parsed, usedChatMediaNames);
    chats.push(...parsed);
  } else if (lastIndex && !sawZip && !sawCompiled) {
    throw new Error(indexOnlyMessage(lastIndex));
  } else if (!sawZip && !sawChatFile && !sawCompiled) {
    throw new Error(NOT_INSTAGRAM);
  }

  if (looseMediaEntries.length > 0) {
    const looseFeed = await collectNonChatFeedMedia(
      looseMediaEntries,
      usedChatMediaNames,
      (entry, type) => Promise.resolve(entry.blob.slice(0, entry.blob.size, type)),
      onProgress,
    );
    feedMedia.push(...looseFeed.items);
    feedTotalCount += looseFeed.totalCount;
  }

  if (sawProgressive && chats.length === 0 && feedMedia.length === 0) {
    return {
      chats: [],
      feedMedia: [],
      feedTotalCount,
      progressive: true,
    };
  }

  const nonEmpty = chats.filter((c) => c.messages.length > 0);
  if (nonEmpty.length === 0 && feedMedia.length === 0) {
    throw new Error('No messages found in the selected Instagram export.');
  }

  for (const chat of nonEmpty) {
    chat.id = chat.id || chatId(chat);
    chat.media ||= [];
  }

  return {
    chats: nonEmpty,
    feedMedia,
    feedTotalCount,
    ...(sawProgressive ? { progressive: true } : {}),
  };
}

/**
 * Backward-compatible entry point returning just the parsed chats array.
 *
 * @param {Array<{ name: string, relativePath?: string, text?: string, blob?: Blob }>} files
 * @param {object} [opts]
 * @param {(status: string) => void} [opts.onProgress]
 * @returns {Promise<object[]>} chats
 */
export async function parseImport(files, opts = {}) {
  const { chats } = await parseImportBundle(files, opts);
  return chats;
}
