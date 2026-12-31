#!/usr/bin/env node
/**
 * Streaming splitter for huge single-file THE_RISHIKESH_FILES JSON bundles
 * (e.g., 629 MB `FILES/1.json`) into GitHub-friendly chunks + direct media files.
 *
 * Output layout inside `--out-dir` (default: `FILES`):
 *   FILES/index.json              (tiny manifest loaded instantly by the app)
 *   FILES/<bucket>_part1.json     (chunked chats, default <= 15 MB each)
 *   FILES/<bucket>_part2.json
 *   FILES/<bucket>/...            (extracted chat photos, videos, audio, stickers)
 *   FILES/<bucket>/feed/...       (extracted non-chat feed media)
 *
 * Usage:
 *   node scripts/split_bundle.mjs FILES/1.json 1
 *   node scripts/split_bundle.mjs path/to/bundle.json 1 --max-mb=15 --out-dir=FILES
 */

import fs from 'node:fs';
import path from 'node:path';

const SPLIT_INDEX_FORMAT = 'the_rishikesh_files_index';
const GITHUB_LIMIT_BYTES = 100 * 1024 * 1024;
const MIME_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'audio/aac': '.aac',
  'audio/webm': '.weba',
};

function parseArgs(argv) {
  const positional = [];
  let maxMb = 15;
  let outDir = 'FILES';
  let labelOverride = '';

  for (const arg of argv) {
    if (arg.startsWith('--max-mb=')) {
      const n = Number(arg.slice('--max-mb='.length));
      if (Number.isFinite(n) && n > 0) maxMb = n;
    } else if (arg.startsWith('--out-dir=')) {
      outDir = arg.slice('--out-dir='.length) || 'FILES';
    } else if (arg.startsWith('--label=')) {
      labelOverride = arg.slice('--label='.length);
    } else if (arg === '--help' || arg === '-h') {
      return { help: true };
    } else {
      positional.push(arg);
    }
  }

  return {
    help: false,
    inputPath: positional[0] || '',
    bucket: (positional[1] || '1').replace(/[^a-zA-Z0-9_-]/g, '') || '1',
    maxBytes: Math.max(1024, Math.floor(maxMb * 1024 * 1024)),
    outDir: path.resolve(outDir),
    labelOverride,
  };
}

function normalizeRelPath(raw) {
  const parts = String(raw || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .map((seg) => seg.replace(/[\0<>:"|?*]/g, '_'));
  return parts.join('/');
}

function ensureExt(relPath, mime) {
  if (path.posix.extname(relPath)) return relPath;
  const ext = MIME_EXT[String(mime || '').toLowerCase().split(';')[0].trim()] || '';
  return ext ? `${relPath}${ext}` : relPath;
}

function lastMessagePreview(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m || typeof m !== 'object') continue;
    if (m.content) return String(m.content).slice(0, 140);
    if (m.isUnsent) return 'Message unsent';
    if (m.type === 'Unavailable') return 'Attachment unavailable';
    if (m.type === 'Reaction') return `Reacted ${m.reaction || ''}`.trim();
    if (m.photos?.length) return m.photos.length > 1 ? `Sent ${m.photos.length} photos` : 'Sent a photo';
    if (m.videos?.length) return m.videos.length > 1 ? `Sent ${m.videos.length} videos` : 'Sent a video';
    if (m.audioFiles?.length) return 'Sent a voice message';
    if (m.sticker) return 'Sent a sticker';
    if (m.share) return 'Shared a link';
    if (m.isCall) return 'Call';
  }
  return '';
}

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Streams a `data:...;base64,...` (or plain percent-encoded `data:`) JSON string
 * straight into a temp file on disk so multi-hundred-MB videos never occupy RAM.
 */
class DataUrlSink {
  constructor(tmpDir) {
    this.tmpDir = tmpDir;
    this.counter = 0;
    this.entries = new Map(); // token -> { tmpPath, mime, size }
    this.headerBuf = '';
    this.headerDone = false;
    this.isBase64 = false;
    this.mime = 'application/octet-stream';
    this.carry = '';
    this.fd = null;
    this.tmpPath = '';
    this.size = 0;
    this.active = false;
  }

  start() {
    this.counter += 1;
    this.tmpPath = path.join(this.tmpDir, `_tmp_${this.counter}.bin`);
    this.fd = fs.openSync(this.tmpPath, 'w');
    this.headerBuf = '';
    this.headerDone = false;
    this.isBase64 = false;
    this.mime = 'application/octet-stream';
    this.carry = '';
    this.size = 0;
    this.active = true;
    return `__TRF_TMP_${this.counter}__`;
  }

  push(text) {
    if (!this.active || !text) return;
    let payload = text;
    if (!this.headerDone) {
      this.headerBuf += text;
      const comma = this.headerBuf.indexOf(',');
      if (comma === -1) return;
      const header = this.headerBuf.slice(5, comma);
      this.isBase64 = /;base64$/i.test(header);
      const mimeMatch = header.match(/^([^;,]+)/);
      if (mimeMatch) this.mime = mimeMatch[1].trim();
      payload = this.headerBuf.slice(comma + 1);
      this.headerBuf = '';
      this.headerDone = true;
    }

    if (this.isBase64) {
      const compact = this.carry + payload.replace(/\s+/g, '');
      const aligned = compact.length - (compact.length % 4);
      if (aligned > 0) {
        const chunk = Buffer.from(compact.slice(0, aligned), 'base64');
        fs.writeSync(this.fd, chunk);
        this.size += chunk.length;
      }
      this.carry = compact.slice(aligned);
    } else {
      this.carry += payload;
    }
  }

  finish(token) {
    if (!this.active) return;
    if (this.headerDone) {
      if (this.isBase64) {
        if (this.carry.length > 0) {
          const chunk = Buffer.from(this.carry, 'base64');
          fs.writeSync(this.fd, chunk);
          this.size += chunk.length;
        }
      } else if (this.carry.length > 0) {
        try {
          const chunk = Buffer.from(decodeURIComponent(this.carry), 'utf8');
          fs.writeSync(this.fd, chunk);
          this.size += chunk.length;
        } catch {
          const chunk = Buffer.from(this.carry, 'utf8');
          fs.writeSync(this.fd, chunk);
          this.size += chunk.length;
        }
      }
    }
    fs.closeSync(this.fd);
    this.fd = null;
    this.active = false;
    this.entries.set(token, { tmpPath: this.tmpPath, mime: this.mime, size: this.size });
  }

  abort() {
    if (this.fd !== null) {
      try { fs.closeSync(this.fd); } catch { /* ignore */ }
      this.fd = null;
    }
    if (this.tmpPath && fs.existsSync(this.tmpPath)) {
      try { fs.unlinkSync(this.tmpPath); } catch { /* ignore */ }
    }
    this.active = false;
  }
}

/**
 * Streams a compiled bundle JSON file, extracting every embedded `data:` URL
 * to disk and invoking `onChat(chatObj)`, `onFeedItem(feedObj)`, `onLabel(str)`.
 */
async function streamSplitBundle(inputPath, tmpDir, { onLabel, onChat, onStagedMedia, onFeedItem }) {
  const sink = new DataUrlSink(tmpDir);
  const stream = fs.createReadStream(inputPath, { encoding: 'utf8', highWaterMark: 1024 * 1024 });

  let strippedBom = false;
  let rootDepth = 0; // 1 inside root object
  let readingRootKey = false;
  let awaitingRootValue = false;
  let currentKey = '';
  let rootKeyBuf = '';
  let rootValueIsLabel = false;
  let labelBuf = '';
  let activeArray = null; // 'chats' | 'chatMedia' | 'feedMedia' | 'heavyMedia' | null

  // Per-item JSON capture inside `chats` or `feedMedia`
  let itemDepth = 0;
  let itemChunks = [];
  let inString = false;
  let escapeNext = false;
  let stringPrefix = '';
  let stringIsDataUrl = false;
  let dataUrlToken = '';
  let stringPendingFlush = false;

  function flushItem() {
    const raw = itemChunks.join('');
    itemChunks = [];
    if (!raw.trim()) return null;
    const obj = JSON.parse(raw);
    if (activeArray === 'chats') {
      onChat(obj, sink);
    } else if (activeArray === 'chatMedia' || activeArray === 'heavyMedia') {
      onStagedMedia(obj, sink);
    } else if (activeArray === 'feedMedia') {
      onFeedItem(obj, sink);
    }
    return null;
  }

  try {
    for await (const rawChunk of stream) {
      let chunk = rawChunk;
      if (!strippedBom) {
        chunk = chunk.replace(/^\uFEFF/, '');
        strippedBom = true;
      }

      const len = chunk.length;
      let emitStart = 0;

      for (let i = 0; i < len; i++) {
        const ch = chunk[i];

        // Inside a JSON string inside a captured chat/feed item
        if (itemDepth > 0 && inString) {
          if (escapeNext) {
            escapeNext = false;
            if (stringIsDataUrl) {
              // JSON escapes inside base64 data URLs are rare (e.g. \/)
              const unesc = ch === '/' ? '/' : ch === 'n' ? '\n' : ch === 'r' ? '\r' : ch === 't' ? '\t' : ch;
              sink.push(unesc);
              emitStart = i + 1;
            } else if (stringPendingFlush) {
              stringPrefix += `\\${ch}`;
              if (stringPrefix.length >= 16) {
                itemChunks.push(stringPrefix);
                stringPrefix = '';
                stringPendingFlush = false;
                emitStart = i + 1;
              }
            }
            continue;
          }

          if (ch === '\\') {
            escapeNext = true;
            if (stringIsDataUrl) {
              if (i > emitStart) sink.push(chunk.slice(emitStart, i));
              emitStart = i + 1;
            } else if (stringPendingFlush) {
              if (i > emitStart) stringPrefix += chunk.slice(emitStart, i);
              emitStart = i + 1;
            }
            continue;
          }

          if (ch === '"') {
            inString = false;
            if (stringIsDataUrl) {
              if (i > emitStart) sink.push(chunk.slice(emitStart, i));
              sink.finish(dataUrlToken);
              itemChunks.push(`${dataUrlToken}"`);
              stringIsDataUrl = false;
              dataUrlToken = '';
              emitStart = i + 1;
            } else if (stringPendingFlush) {
              stringPrefix += chunk.slice(emitStart, i);
              itemChunks.push(stringPrefix);
              stringPrefix = '';
              stringPendingFlush = false;
              emitStart = i;
            }
            continue;
          }

          if (stringIsDataUrl) {
            // Stream payload chunks directly to disk without buffering in memory
            continue;
          }

          if (stringPendingFlush) {
            stringPrefix += ch;
            if (stringPrefix.startsWith('data:') && stringPrefix.length >= 5) {
              stringIsDataUrl = true;
              dataUrlToken = sink.start();
              sink.push(stringPrefix);
              stringPrefix = '';
              stringPendingFlush = false;
              emitStart = i + 1;
            } else if (stringPrefix.length >= 5) {
              itemChunks.push(stringPrefix);
              stringPrefix = '';
              stringPendingFlush = false;
              emitStart = i + 1;
            } else {
              emitStart = i + 1;
            }
            continue;
          }
          continue;
        }

        // Capturing an object inside `chats` or `feedMedia`
        if (itemDepth > 0) {
          if (ch === '"') {
            inString = true;
            stringPrefix = '';
            stringIsDataUrl = false;
            // Keep opening quote in itemChunks
            itemChunks.push(chunk.slice(emitStart, i + 1));
            emitStart = i + 1;
            const tail = itemChunks.slice(-4).join('').slice(-32);
            stringPendingFlush = /"dataUrl"\s*:\s*"$/.test(tail);
          } else if (ch === '{' || ch === '[') {
            itemDepth += 1;
          } else if (ch === '}' || ch === ']') {
            itemDepth -= 1;
            if (itemDepth === 0) {
              itemChunks.push(chunk.slice(emitStart, i + 1));
              emitStart = i + 1;
              flushItem();
            }
          }
          continue;
        }

        // Top-level label string value capture
        if (rootValueIsLabel) {
          if (inString) {
            if (escapeNext) {
              escapeNext = false;
              labelBuf += ch;
            } else if (ch === '\\') {
              escapeNext = true;
            } else if (ch === '"') {
              inString = false;
              rootValueIsLabel = false;
              awaitingRootValue = false;
              onLabel(labelBuf);
              labelBuf = '';
            } else {
              labelBuf += ch;
            }
            continue;
          }
          if (ch === '"') {
            inString = true;
            labelBuf = '';
            continue;
          }
          if (ch === ',' || ch === '}') {
            rootValueIsLabel = false;
            awaitingRootValue = false;
            if (ch === '}') rootDepth = Math.max(0, rootDepth - 1);
          }
          continue;
        }

        // Inside non-target top-level strings (skip safely)
        if (inString) {
          if (escapeNext) {
            escapeNext = false;
          } else if (ch === '\\') {
            escapeNext = true;
          } else if (ch === '"') {
            inString = false;
            if (readingRootKey) {
              readingRootKey = false;
              currentKey = rootKeyBuf;
              rootKeyBuf = '';
            }
          } else if (readingRootKey) {
            rootKeyBuf += ch;
          }
          continue;
        }

        // Inside active `chats` or `feedMedia` array at top level
        if (activeArray !== null && rootDepth === 2) {
          if (ch === '{') {
            itemDepth = 1;
            itemChunks = ['{'];
            emitStart = i + 1;
          } else if (ch === ']') {
            activeArray = null;
            rootDepth = 1;
          }
          continue;
        }

        if (ch === '"') {
          inString = true;
          if (rootDepth === 1 && !awaitingRootValue) {
            readingRootKey = true;
            rootKeyBuf = '';
          }
        } else if (ch === ':' && rootDepth === 1) {
          awaitingRootValue = true;
          if (currentKey === 'label') {
            rootValueIsLabel = true;
          }
        } else if (ch === '[' && rootDepth === 1 && awaitingRootValue) {
          if (currentKey === 'chats' || currentKey === 'chatMedia' || currentKey === 'feedMedia' || currentKey === 'heavyMedia') {
            activeArray = currentKey;
            rootDepth = 2;
          } else {
            rootDepth += 1;
          }
          awaitingRootValue = false;
        } else if (ch === '{') {
          rootDepth += 1;
          awaitingRootValue = false;
        } else if (ch === '[') {
          rootDepth += 1;
          awaitingRootValue = false;
        } else if (ch === '}' || ch === ']') {
          rootDepth = Math.max(0, rootDepth - 1);
          if (rootDepth === 1) awaitingRootValue = false;
        } else if (ch === ',' && rootDepth === 1) {
          awaitingRootValue = false;
        }
      }

      if (itemDepth > 0 && emitStart < len) {
        if (stringIsDataUrl) {
          sink.push(chunk.slice(emitStart));
        } else if (!stringPendingFlush) {
          itemChunks.push(chunk.slice(emitStart));
        }
      }
    }
  } catch (err) {
    sink.abort();
    throw err;
  }

  return sink;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.inputPath) {
    console.log('Usage: node scripts/split_bundle.mjs <bundle.json> [bucket=1] [--max-mb=15] [--out-dir=FILES] [--label="..."]');
    process.exit(args.help ? 0 : 1);
  }

  const inputAbs = path.resolve(args.inputPath);
  if (!fs.existsSync(inputAbs)) {
    console.error(`Input file not found: ${inputAbs}`);
    process.exit(1);
  }

  const mediaRoot = path.join(args.outDir, args.bucket);
  const tmpDir = path.join(mediaRoot, '.split_tmp');
  fs.mkdirSync(tmpDir, { recursive: true });

  const inputSize = fs.statSync(inputAbs).size;
  console.log(`Splitting ${path.basename(inputAbs)} (${formatMb(inputSize)}) into ${path.relative(process.cwd(), args.outDir)}/ (bucket "${args.bucket}", max ${formatMb(args.maxBytes)}/part)...`);

  let bundleLabel = args.labelOverride || '';
  const extractedMap = new Map(); // finalRelPath -> true
  let mediaFilesWritten = 0;
  let feedItemsWritten = 0;
  let totalChats = 0;

  let partNum = 0;
  let partChats = [];
  let partBytes = 24;
  const partFiles = [];
  const indexChats = [];
  const indexFeed = [];
  const stagedChats = []; // [{ id, tmpPath }]
  const stagedMediaByChatId = new Map(); // chatId -> Array<{ name, type?, url, lowUrl? }>

  function finalizeMediaToken(token, desiredRelPath, sink) {
    if (typeof token !== 'string' || !token.startsWith('__TRF_TMP_')) return null;
    const info = sink.entries.get(token);
    if (!info) return null;
    sink.entries.delete(token);

    let relPath = normalizeRelPath(desiredRelPath);
    if (!relPath) relPath = `file_${mediaFilesWritten + 1}`;
    relPath = ensureExt(relPath, info.mime);

    const destAbs = path.join(mediaRoot, relPath);
    fs.mkdirSync(path.dirname(destAbs), { recursive: true });

    if (extractedMap.has(relPath)) {
      fs.unlinkSync(info.tmpPath);
    } else {
      fs.renameSync(info.tmpPath, destAbs);
      extractedMap.set(relPath, true);
      mediaFilesWritten += 1;
    }
    return { url: relPath, mime: info.mime, size: info.size };
  }

  function flushPart() {
    if (partChats.length === 0) return;
    partNum += 1;
    const fileName = `${args.bucket}_part${partNum}.json`;
    const fileAbs = path.join(args.outDir, fileName);
    const payload = JSON.stringify({
      format: 'the_rishikesh_files',
      version: 1,
      mediaDir: args.bucket,
      chats: partChats,
    });
    fs.writeFileSync(fileAbs, payload, 'utf8');
    const size = Buffer.byteLength(payload, 'utf8');
    partFiles.push({ fileName, size, count: partChats.length });

    for (const meta of partChats) {
      indexChats.push({
        id: meta.id,
        title: meta.title,
        platform: meta.platform,
        participants: meta.participants,
        you: meta.you,
        youConfident: meta.youConfident,
        messageCount: meta.messages.length,
        mediaCount: meta.media.length,
        firstTs: meta.messages[0]?.timestamp ?? null,
        lastTs: meta.messages[meta.messages.length - 1]?.timestamp ?? null,
        lastPreview: lastMessagePreview(meta.messages),
        file: fileName,
        mediaDir: args.bucket,
      });
    }

    partChats = [];
    partBytes = 24;
  }

  streamSplitBundle(inputAbs, tmpDir, {
    onLabel: (lbl) => {
      if (!bundleLabel && lbl) bundleLabel = lbl;
    },
    onChat: (rawChat, sink) => {
      totalChats += 1;
      const outMedia = [];
      if (Array.isArray(rawChat.media)) {
        for (const [mIdx, entry] of rawChat.media.entries()) {
          if (!entry || typeof entry !== 'object') continue;
          const cleanName = normalizeRelPath(entry.name || `media_${mIdx}`);
          const token = typeof entry.dataUrl === 'string' && entry.dataUrl.startsWith('__TRF_TMP_')
            ? entry.dataUrl
            : null;
          if (token) {
            const saved = finalizeMediaToken(token, cleanName, sink);
            if (saved) {
              outMedia.push({
                name: cleanName,
                type: entry.type || saved.mime,
                url: saved.url,
              });
            }
          } else if (entry.url || entry.path) {
            outMedia.push({
              name: cleanName,
              ...(entry.type ? { type: entry.type } : {}),
              url: normalizeRelPath(entry.url || entry.path),
              ...(entry.lowUrl ? { lowUrl: normalizeRelPath(entry.lowUrl) } : {}),
            });
          }
        }
      }

      const messages = Array.isArray(rawChat.messages) ? rawChat.messages : [];
      const participants = Array.isArray(rawChat.participants) && rawChat.participants.length > 0
        ? rawChat.participants
        : [...new Set(messages.map((m) => m?.sender).filter(Boolean))];
      const title = typeof rawChat.title === 'string' && rawChat.title
        ? rawChat.title
        : (participants.join(', ') || `Chat ${totalChats}`);
      const id = typeof rawChat.id === 'string' && rawChat.id
        ? rawChat.id
        : `chat_${args.bucket}_${totalChats}`;

      const chatOut = {
        id,
        title,
        platform: typeof rawChat.platform === 'string' ? rawChat.platform : 'instagram',
        participants,
        you: typeof rawChat.you === 'string' ? rawChat.you : (participants[0] || ''),
        youConfident: Boolean(rawChat.youConfident),
        messages,
        media: outMedia,
      };

      const chatTmpPath = path.join(tmpDir, `_chat_${totalChats}.json`);
      fs.writeFileSync(chatTmpPath, JSON.stringify(chatOut), 'utf8');
      stagedChats.push({ id, tmpPath: chatTmpPath });
    },
    onStagedMedia: (entry, sink) => {
      if (!entry || typeof entry !== 'object') return;
      const targetChatId = typeof entry.chatId === 'string' ? entry.chatId : '';
      if (!targetChatId) return;
      const cleanName = normalizeRelPath(entry.name || `media_${mediaFilesWritten + 1}`);
      const token = typeof entry.dataUrl === 'string' && entry.dataUrl.startsWith('__TRF_TMP_')
        ? entry.dataUrl
        : null;
      let descriptor = null;
      if (token) {
        const saved = finalizeMediaToken(token, cleanName, sink);
        if (saved) {
          descriptor = {
            name: cleanName,
            type: entry.type || saved.mime,
            url: saved.url,
          };
        }
      } else if (entry.url || entry.path) {
        descriptor = {
          name: cleanName,
          ...(entry.type ? { type: entry.type } : {}),
          url: normalizeRelPath(entry.url || entry.path),
          ...(entry.lowUrl ? { lowUrl: normalizeRelPath(entry.lowUrl) } : {}),
        };
      }
      if (!descriptor) return;
      let list = stagedMediaByChatId.get(targetChatId);
      if (!list) {
        list = [];
        stagedMediaByChatId.set(targetChatId, list);
      }
      if (!list.some((m) => m.name === descriptor.name)) {
        list.push(descriptor);
      }
    },
    onFeedItem: (rawItem, sink) => {
      if (!rawItem || typeof rawItem !== 'object') return;
      const rawName = normalizeRelPath(rawItem.name || `feed_${feedItemsWritten + 1}`);
      const desiredRel = rawName.startsWith('feed/') ? rawName : `feed/${rawName}`;
      const token = typeof rawItem.dataUrl === 'string' && rawItem.dataUrl.startsWith('__TRF_TMP_')
        ? rawItem.dataUrl
        : null;
      let url = '';
      if (token) {
        const saved = finalizeMediaToken(token, desiredRel, sink);
        if (saved) url = saved.url;
      } else if (rawItem.url || rawItem.path) {
        url = normalizeRelPath(rawItem.url || rawItem.path);
      }
      if (!url) return;

      feedItemsWritten += 1;
      indexFeed.push({
        id: rawItem.id || `feed-${args.bucket}-${feedItemsWritten}`,
        name: rawName,
        kind: rawItem.kind === 'video' ? 'video' : 'image',
        category: typeof rawItem.category === 'string' ? rawItem.category : 'media',
        timestamp: Number.isFinite(rawItem.timestamp) ? rawItem.timestamp : 0,
        url,
        ...(rawItem.lowUrl ? { lowUrl: normalizeRelPath(rawItem.lowUrl) } : {}),
        mediaDir: args.bucket,
      });
    },
  }).then(() => {
    // Reattach any v2 progressive media URLs to their matching chats before writing parts
    for (const sc of stagedChats) {
      const chatOut = JSON.parse(fs.readFileSync(sc.tmpPath, 'utf8'));
      const staged = stagedMediaByChatId.get(sc.id) || [];
      if (staged.length > 0) {
        const seen = new Set(chatOut.media.map((m) => m.name));
        for (const m of staged) {
          if (!seen.has(m.name)) {
            chatOut.media.push(m);
            seen.add(m.name);
          }
        }
      }
      const chatSize = Buffer.byteLength(JSON.stringify(chatOut), 'utf8');
      if (partChats.length > 0 && partBytes + chatSize > args.maxBytes) {
        flushPart();
      }
      partChats.push(chatOut);
      partBytes += chatSize + 1;
    }
    flushPart();

    // Clean up empty temp directory
    fs.rmSync(tmpDir, { recursive: true, force: true });

    // Merge into existing FILES/index.json without wiping other buckets
    const indexPath = path.join(args.outDir, 'index.json');
    let existingChats = [];
    let existingFeed = [];
    let existingLabel = '';
    if (fs.existsSync(indexPath)) {
      try {
        const prev = JSON.parse(fs.readFileSync(indexPath, 'utf8').replace(/^\uFEFF/, ''));
        if (Array.isArray(prev.chats)) {
          existingChats = prev.chats.filter((c) => c?.mediaDir !== args.bucket);
        }
        if (Array.isArray(prev.feedMedia)) {
          existingFeed = prev.feedMedia.filter((f) => f?.mediaDir !== args.bucket);
        }
        if (typeof prev.label === 'string') existingLabel = prev.label;
      } catch {
        // Ignore malformed previous index
      }
    }

    const indexObj = {
      format: SPLIT_INDEX_FORMAT,
      version: 1,
      label: bundleLabel || existingLabel || 'THE_RISHIKESH_FILES Archive',
      mediaDir: args.bucket,
      chats: [...existingChats, ...indexChats],
      feedMedia: [...existingFeed, ...indexFeed],
    };
    const indexJson = JSON.stringify(indexObj, null, 2);
    fs.writeFileSync(indexPath, indexJson, 'utf8');

    let largestSize = Buffer.byteLength(indexJson, 'utf8');
    let largestName = 'index.json';
    for (const pf of partFiles) {
      if (pf.size > largestSize) {
        largestSize = pf.size;
        largestName = pf.fileName;
      }
    }
    for (const rel of extractedMap.keys()) {
      const sz = fs.statSync(path.join(mediaRoot, rel)).size;
      if (sz > largestSize) {
        largestSize = sz;
        largestName = `${args.bucket}/${rel}`;
      }
    }

    console.log('');
    console.log('Done!');
    console.log(`  Chats:       ${totalChats} across ${partFiles.length} part file(s)`);
    console.log(`  Media files: ${mediaFilesWritten} extracted to ${path.relative(process.cwd(), mediaRoot)}/`);
    console.log(`  Feed items:  ${feedItemsWritten} mapped in index.json`);
    console.log(`  Index:       ${path.relative(process.cwd(), indexPath)} (${formatMb(Buffer.byteLength(indexJson, 'utf8'))})`);
    for (const pf of partFiles) {
      console.log(`    - ${pf.fileName}: ${formatMb(pf.size)} (${pf.count} chats)`);
    }
    console.log(`  Largest file: ${largestName} (${formatMb(largestSize)})`);
    if (largestSize >= GITHUB_LIMIT_BYTES) {
      console.warn('  WARNING: A file is >= 100 MB (GitHub normal limit). Re-run with smaller --max-mb or compress that video.');
    } else {
      console.log('  GitHub check: OK (all files are under 100 MB).');
    }
    console.log('');
    console.log(`Next step: move or delete the original ${path.basename(inputAbs)} out of ${path.basename(args.outDir)}/ before committing or running npm run build.`);
  }).catch((err) => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.error(`Split failed: ${err.message}`);
    process.exit(1);
  });
}

main();
