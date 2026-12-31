import { useState, useCallback, useEffect, useRef } from 'react';
import { Download, X, FileJson, Pause, Play, Trash2, Zap } from 'lucide-react';
import {
  BUNDLE_FORMAT,
  BUNDLE_VERSION,
  BUNDLE_VERSION_PROGRESSIVE,
  BUNDLE_LAYOUT_PROGRESSIVE,
  classifyMediaKind,
  mediaPriorityRank,
  serializeChatChunk,
  serializeChatTextOnlyChunk,
  serializeChatMediaItemChunk,
  serializeFeedItemChunk,
} from '../utils/bundleFormat.js';
import {
  getExportDraft,
  saveExportDraftMeta,
  saveExportChunk,
  getExportChunk,
  clearExportDraft,
} from '../utils/exportDraft.js';
import {
  maybeCompressMediaBlob,
  isCompressionActive,
  describeCompressionSetting,
} from '../utils/mediaCompress.js';

const IMAGE_KB_PRESETS = [
  { label: '100 KB', value: '100' },
  { label: '250 KB', value: '250' },
  { label: '500 KB', value: '500' },
  { label: '1 MB', value: '1024' },
];

const VIDEO_KB_PRESETS = [
  { label: '250 KB', value: '250' },
  { label: '1 MB', value: '1024' },
  { label: '2 MB', value: '2048' },
  { label: '5 MB', value: '5120' },
];

function QualityControlRow({
  idPrefix,
  title,
  mode,
  onModeChange,
  maxKb,
  onMaxKbChange,
  percent,
  onPercentChange,
  presets,
  helperNote,
}) {
  const modes = [
    ['original', 'Original'],
    ['size', 'Max KB'],
    ['percent', 'Compress %'],
  ];

  return (
    <div className="space-y-2.5 rounded-xl border border-ig-border bg-ig-bg p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ig-text-primary">{title}</span>
        <div className="inline-flex rounded-lg border border-ig-border bg-ig-surface p-0.5" role="group" aria-label={`${title} compression mode`}>
          {modes.map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => onModeChange(value)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                mode === value
                  ? 'bg-accent-solid text-white'
                  : 'text-ig-text-secondary hover:text-ig-text-primary'
              }`}
              id={`${idPrefix}-mode-${value}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'size' && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <label htmlFor={`${idPrefix}-max-kb`} className="shrink-0 text-[11px] text-ig-text-secondary">
              Target max size
            </label>
            <div className="flex flex-1 items-center rounded-lg border border-ig-border bg-ig-surface px-2.5 focus-within:border-accent">
              <input
                id={`${idPrefix}-max-kb`}
                type="number"
                min={10}
                max={102400}
                step={10}
                inputMode="numeric"
                value={maxKb}
                onChange={(e) => onMaxKbChange(e.target.value)}
                className="w-full bg-transparent py-1.5 text-xs text-ig-text-primary focus:outline-none"
              />
              <span className="shrink-0 pl-1 text-[11px] font-medium text-ig-text-tertiary">KB</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => onMaxKbChange(preset.value)}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  String(maxKb) === preset.value
                    ? 'border-accent bg-accent/15 text-accent'
                    : 'border-ig-border bg-ig-surface text-ig-text-secondary hover:border-ig-border-light hover:text-ig-text-primary'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {mode === 'percent' && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-3">
            <input
              id={`${idPrefix}-percent-range`}
              type="range"
              min={5}
              max={95}
              step={5}
              value={percent}
              onChange={(e) => onPercentChange(Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer accent-accent"
              aria-label={`${title} compression percentage`}
            />
            <div className="flex w-16 shrink-0 items-center rounded-lg border border-ig-border bg-ig-surface px-2 focus-within:border-accent">
              <input
                id={`${idPrefix}-percent-input`}
                type="number"
                min={5}
                max={95}
                inputMode="numeric"
                value={percent}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  if (Number.isFinite(val)) onPercentChange(Math.max(5, Math.min(95, val)));
                }}
                className="w-full bg-transparent py-1 text-right text-xs text-ig-text-primary focus:outline-none"
              />
              <span className="shrink-0 pl-0.5 text-[11px] text-ig-text-tertiary">%</span>
            </div>
          </div>
          <p className="text-[11px] text-ig-text-tertiary">
            Compresses toward ~{Math.max(5, 100 - percent)}% of original size ({percent}% reduction).
          </p>
        </div>
      )}

      {helperNote && mode !== 'original' && (
        <p className="text-[11px] leading-relaxed text-ig-text-tertiary">{helperNote}</p>
      )}
    </div>
  );
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${Math.round(bytes || 0)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 ** 3)).toFixed(2)} GB`;
}

function yieldToUi() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function sortFeedIndices(feedMedia) {
  return feedMedia
    .map((item, idx) => ({
      idx,
      isProfile: item.category === 'profile' && item.kind === 'image',
      isVideo: item.kind === 'video',
      size: item.blob?.size || 0,
    }))
    .sort((a, b) => {
      if (a.isProfile !== b.isProfile) return a.isProfile ? -1 : 1;
      if (a.isVideo !== b.isVideo) return a.isVideo ? 1 : -1;
      return a.size - b.size;
    })
    .map((x) => x.idx);
}

function compareMediaQueue(a, b) {
  const rankDiff = mediaPriorityRank(a.kind) - mediaPriorityRank(b.kind);
  if (rankDiff !== 0) return rankDiff;
  return (a.size || 0) - (b.size || 0);
}

/**
 * Mobile-first compiled JSON exporter with:
 * - Progressive v2 "Chats first" layout (chats load instantaneously, then
 *   stickers/audio/photos, feed media, and heavy videos load systematically
 *   smallest-first without crashing the device)
 * - Live multi-stage progress bar across decryption & base64 encoding
 * - Resumable local draft persistence (Pause & continue after reload)
 * - Optional direct-to-disk streaming via File System Access API when supported
 */
export default function ExportJsonModal({
  chats,
  feedMedia = [],
  onLoadChatById,
  onLoadMediaBlob,
  onClose,
}) {
  const [selectedIds, setSelectedIds] = useState(() => new Set(chats.map((c) => c.id)));
  const [progressive, setProgressive] = useState(true);
  const [includePhotos, setIncludePhotos] = useState(true);
  const [includeVideos, setIncludeVideos] = useState(true);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [includeStickers, setIncludeStickers] = useState(true);
  const [includeReactions, setIncludeReactions] = useState(true);
  const [includeShares, setIncludeShares] = useState(true);
  const [includeFeed, setIncludeFeed] = useState(feedMedia.length > 0);
  const [embedMedia, setEmbedMedia] = useState(true);
  const [imageQualityMode, setImageQualityMode] = useState('original'); // 'original' | 'size' | 'percent'
  const [imageMaxKb, setImageMaxKb] = useState('250');
  const [imageCompressPercent, setImageCompressPercent] = useState(50);
  const [videoQualityMode, setVideoQualityMode] = useState('original'); // 'original' | 'size' | 'percent'
  const [videoMaxKb, setVideoMaxKb] = useState('2048');
  const [videoCompressPercent, setVideoCompressPercent] = useState(50);
  const [label, setLabel] = useState('');

  const [draft, setDraft] = useState(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null); // { step, current, total, bytes, detail }
  const [error, setError] = useState(null);
  const stopRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getExportDraft().then((saved) => {
      if (!cancelled && saved) setDraft(saved);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleChat = useCallback((id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAllChats = useCallback(() => {
    setSelectedIds((prev) => (
      prev.size === chats.length ? new Set() : new Set(chats.map((c) => c.id))
    ));
  }, [chats]);

  const handleDiscardDraft = useCallback(async () => {
    await clearExportDraft();
    setDraft(null);
    setProgress(null);
    setError(null);
  }, []);

  const runProgressiveExport = useCallback(async (resumeDraft, exportOptions, chatIds) => {
    const includeFeedNow = Boolean(exportOptions.includeFeed && feedMedia.length > 0);
    const chatTitleById = new Map(chats.map((c) => [c.id, c.title]));
    const feedOrder = resumeDraft?.feedOrder || (includeFeedNow ? sortFeedIndices(feedMedia) : []);

    let lightQueue = resumeDraft?.lightQueue || [];
    let videoQueue = resumeDraft?.videoQueue || [];
    let completedChats = resumeDraft?.completedChats || 0;
    let completedLight = resumeDraft?.completedLight || 0;
    let completedFeed = resumeDraft?.completedFeed || 0;
    let completedVideos = resumeDraft?.completedVideos || 0;
    let totalBytes = resumeDraft?.totalBytes || 0;
    const memChunks = new Map();

    const saveChunkSafe = async (kind, index, text) => {
      const stored = await saveExportChunk(kind, index, text);
      if (!stored) memChunks.set(`${kind}:${index}`, text);
    };

    const readChunkSafe = async (kind, index) => {
      const key = `${kind}:${index}`;
      if (memChunks.has(key)) return memChunks.get(key);
      return getExportChunk(kind, index);
    };

    const persistMeta = async () => {
      await saveExportDraftMeta({
        progressive: true,
        options: exportOptions,
        chatIds,
        feedOrder,
        lightQueue,
        videoQueue,
        totalChats: chatIds.length,
        totalLight: lightQueue.length,
        totalFeed: feedOrder.length,
        totalVideos: videoQueue.length,
        completedChats,
        completedLight,
        completedFeed,
        completedVideos,
        totalBytes,
      });
    };

    const totalWork = () => Math.max(
      1,
      chatIds.length + lightQueue.length + feedOrder.length + videoQueue.length,
    );
    const doneWork = () => completedChats + completedLight + completedFeed + completedVideos;

    await persistMeta();

    // Stage 1 / 4: Text-only chats FIRST (tiny, instant load on import!)
    for (let i = completedChats; i < chatIds.length; i++) {
      if (stopRef.current) break;
      const id = chatIds[i];
      const title = chatTitleById.get(id) || `Chat ${i + 1}`;
      setProgress({
        step: `Stage 1/4 · Chats (${i + 1} / ${chatIds.length})`,
        current: doneWork(),
        total: totalWork(),
        bytes: totalBytes,
        detail: title,
      });
      await yieldToUi();

      const loadedChat = await onLoadChatById(id, {
        embedMedia: false,
        shouldStop: () => stopRef.current,
      });
      if (stopRef.current) break;

      if (loadedChat) {
        const { chunk, allowedUris, stickerUris } = serializeChatTextOnlyChunk(loadedChat, exportOptions);
        await saveChunkSafe('chat', i, chunk);
        totalBytes += chunk.length;

        const sizeByName = new Map();
        const typeByName = new Map();
        for (const item of loadedChat.media || []) {
          if (item?.name) {
            sizeByName.set(item.name, item.blob?.size || 0);
            typeByName.set(item.name, item.blob?.type || '');
          }
        }
        const rawNames = loadedChat.mediaNames && loadedChat.mediaNames.length > 0
          ? loadedChat.mediaNames
          : [...sizeByName.keys()];

        for (const name of rawNames) {
          if (!allowedUris.has(name)) continue;
          const kind = classifyMediaKind(name, typeByName.get(name) || '', stickerUris.has(name));
          const descriptor = { chatId: id, name, kind, size: sizeByName.get(name) || 0 };
          if (kind === 'video') videoQueue.push(descriptor);
          else lightQueue.push(descriptor);
        }
      }

      completedChats = i + 1;
      await persistMeta();
    }

    if (stopRef.current) {
      setDraft(await getExportDraft());
      setRunning(false);
      return;
    }

    // Sort once after Stage 1 finishes: stickers -> audio -> photos (smallest first),
    // and videos smallest first so heavy files never stall or crash devices.
    if (completedLight === 0 && completedVideos === 0) {
      lightQueue = [...lightQueue].sort(compareMediaQueue);
      videoQueue = [...videoQueue].sort((a, b) => (a.size || 0) - (b.size || 0));
      await persistMeta();
    }

    // Stage 2 / 4: Light chat media (stickers, voice notes, photos)
    for (let i = completedLight; i < lightQueue.length; i++) {
      if (stopRef.current) break;
      const entry = lightQueue[i];
      setProgress({
        step: `Stage 2/4 · Photos & audio (${i + 1} / ${lightQueue.length})`,
        current: doneWork(),
        total: totalWork(),
        bytes: totalBytes,
        detail: entry.name.split('/').pop() || entry.kind,
      });
      await yieldToUi();

      const rawBlob = onLoadMediaBlob ? await onLoadMediaBlob(entry.chatId, entry.name) : null;
      if (stopRef.current) break;
      if (rawBlob || !exportOptions.embedMedia) {
        let finalBlob = rawBlob;
        if (
          rawBlob
          && exportOptions.embedMedia
          && exportOptions.compression?.image?.mode
          && exportOptions.compression.image.mode !== 'original'
        ) {
          const compressed = await maybeCompressMediaBlob(
            rawBlob,
            entry.name,
            entry.kind,
            exportOptions.compression,
            { shouldStop: () => stopRef.current },
          );
          finalBlob = compressed.blob;
          if (compressed.compressed) {
            setProgress({
              step: `Stage 2/4 · Photos & audio (${i + 1} / ${lightQueue.length})`,
              current: doneWork(),
              total: totalWork(),
              bytes: totalBytes,
              detail: `${entry.name.split('/').pop() || entry.kind} · ${formatBytes(rawBlob.size)} → ${formatBytes(finalBlob.size)}`,
            });
          }
        }
        const chunk = await serializeChatMediaItemChunk(entry.chatId, entry.name, finalBlob, {
          embedMedia: exportOptions.embedMedia,
          kind: entry.kind,
          size: finalBlob?.size || entry.size || 0,
        });
        await saveChunkSafe('light', i, chunk);
        totalBytes += chunk.length;
      }

      completedLight = i + 1;
      if (i % 5 === 0 || completedLight === lightQueue.length) {
        await persistMeta();
      }
    }

    if (stopRef.current) {
      await persistMeta();
      setDraft(await getExportDraft());
      setRunning(false);
      return;
    }

    // Stage 3 / 4: Non-chat feed media (profile photo first, then photos, then videos)
    for (let pos = completedFeed; pos < feedOrder.length; pos++) {
      if (stopRef.current) break;
      const feedIdx = feedOrder[pos];
      const item = feedMedia[feedIdx];
      if (item) {
        setProgress({
          step: `Stage 3/4 · Feed media (${pos + 1} / ${feedOrder.length})`,
          current: doneWork(),
          total: totalWork(),
          bytes: totalBytes,
          detail: item.name.split('/').pop() || '',
        });
        await yieldToUi();

        const chunk = await serializeFeedItemChunk(item, exportOptions, {
          shouldStop: () => stopRef.current,
        });
        if (chunk) {
          await saveChunkSafe('feed', pos, chunk);
          totalBytes += chunk.length;
        }
      }
      completedFeed = pos + 1;
      if (pos % 3 === 0 || completedFeed === feedOrder.length) {
        await persistMeta();
      }
    }

    if (stopRef.current) {
      await persistMeta();
      setDraft(await getExportDraft());
      setRunning(false);
      return;
    }

    // Stage 4 / 4: Heavy chat videos (smallest first so they never block chats/photos)
    for (let i = completedVideos; i < videoQueue.length; i++) {
      if (stopRef.current) break;
      const entry = videoQueue[i];
      setProgress({
        step: `Stage 4/4 · Videos (${i + 1} / ${videoQueue.length})`,
        current: doneWork(),
        total: totalWork(),
        bytes: totalBytes,
        detail: entry.name.split('/').pop() || 'video',
      });
      await yieldToUi();

      const rawBlob = onLoadMediaBlob ? await onLoadMediaBlob(entry.chatId, entry.name) : null;
      if (stopRef.current) break;
      if (rawBlob || !exportOptions.embedMedia) {
        let finalBlob = rawBlob;
        if (
          rawBlob
          && exportOptions.embedMedia
          && exportOptions.compression?.video?.mode
          && exportOptions.compression.video.mode !== 'original'
        ) {
          setProgress({
            step: `Stage 4/4 · Compressing video (${i + 1} / ${videoQueue.length})`,
            current: doneWork(),
            total: totalWork(),
            bytes: totalBytes,
            detail: `${entry.name.split('/').pop() || 'video'} · ${formatBytes(rawBlob.size)}`,
          });
          const compressed = await maybeCompressMediaBlob(
            rawBlob,
            entry.name,
            'video',
            exportOptions.compression,
            { shouldStop: () => stopRef.current },
          );
          finalBlob = compressed.blob;
          if (compressed.compressed) {
            setProgress({
              step: `Stage 4/4 · Videos (${i + 1} / ${videoQueue.length})`,
              current: doneWork(),
              total: totalWork(),
              bytes: totalBytes,
              detail: `${entry.name.split('/').pop() || 'video'} · ${formatBytes(rawBlob.size)} → ${formatBytes(finalBlob.size)}`,
            });
          }
        }
        const chunk = await serializeChatMediaItemChunk(entry.chatId, entry.name, finalBlob, {
          embedMedia: exportOptions.embedMedia,
          kind: 'video',
          size: finalBlob?.size || entry.size || 0,
        });
        await saveChunkSafe('video', i, chunk);
        totalBytes += chunk.length;
      }

      completedVideos = i + 1;
      await persistMeta();
    }

    if (stopRef.current) {
      await persistMeta();
      setDraft(await getExportDraft());
      setRunning(false);
      return;
    }

    setProgress({
      step: 'Assembling progressive JSON…',
      current: totalWork(),
      total: totalWork(),
      bytes: totalBytes,
      detail: `${formatBytes(totalBytes)} ready`,
    });
    await yieldToUi();

    const filename = `THE_RISHIKESH_FILES_${Date.now()}.json`;
    const labelJson = exportOptions.label ? `,"label":${JSON.stringify(exportOptions.label)}` : '';
    const header = `{"format":${JSON.stringify(BUNDLE_FORMAT)},"version":${BUNDLE_VERSION_PROGRESSIVE},"layout":${JSON.stringify(BUNDLE_LAYOUT_PROGRESSIVE)},"exportedAt":${JSON.stringify(new Date().toISOString())}${labelJson},"chats":[`;

    const sections = [
      { prefix: '', kind: 'chat', count: chatIds.length },
      { prefix: '],"chatMedia":[', kind: 'light', count: lightQueue.length },
      { prefix: '],"feedMedia":[', kind: 'feed', count: feedOrder.length },
      { prefix: '],"heavyMedia":[', kind: 'video', count: videoQueue.length },
    ];

    if (typeof window.showSaveFilePicker === 'function' && totalBytes > 32 * 1024 * 1024) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: 'JSON bundle', accept: { 'application/json': ['.json'] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(header);
        for (const sec of sections) {
          if (sec.prefix) await writable.write(sec.prefix);
          let wroteAny = false;
          for (let i = 0; i < sec.count; i++) {
            const chunk = await readChunkSafe(sec.kind, i);
            if (!chunk) continue;
            if (wroteAny) await writable.write(',');
            await writable.write(chunk);
            wroteAny = true;
          }
        }
        await writable.write(']}');
        await writable.close();
        await clearExportDraft();
        setDraft(null);
        setRunning(false);
        onClose();
        return;
      } catch (err) {
        if (err?.name === 'AbortError') {
          setRunning(false);
          return;
        }
      }
    }

    const parts = [header];
    for (const sec of sections) {
      if (sec.prefix) parts.push(sec.prefix);
      let wroteAny = false;
      for (let i = 0; i < sec.count; i++) {
        const chunk = await readChunkSafe(sec.kind, i);
        if (!chunk) continue;
        if (wroteAny) parts.push(',');
        parts.push(chunk);
        wroteAny = true;
      }
    }
    parts.push(']}');

    triggerBlobDownload(new Blob(parts, { type: 'application/json' }), filename);
    await clearExportDraft();
    setDraft(null);
    setRunning(false);
    onClose();
  }, [chats, feedMedia, onLoadChatById, onLoadMediaBlob, onClose]);

  const runClassicExport = useCallback(async (resumeDraft, exportOptions, chatIds) => {
    const startChatIdx = resumeDraft ? (resumeDraft.completedChats || 0) : 0;
    const includeFeedNow = Boolean(exportOptions.includeFeed && feedMedia.length > 0);
    const startFeedIdx = resumeDraft ? (resumeDraft.completedFeed || 0) : 0;
    const totalUnits = chatIds.length + (includeFeedNow ? feedMedia.length : 0);
    let totalBytes = resumeDraft?.totalBytes || 0;
    let completedChats = startChatIdx;
    let completedFeed = startFeedIdx;
    const memChunks = new Map();

    const saveChunkSafe = async (kind, index, text) => {
      const stored = await saveExportChunk(kind, index, text);
      if (!stored) memChunks.set(`${kind}:${index}`, text);
    };

    const readChunkSafe = async (kind, index) => {
      const key = `${kind}:${index}`;
      if (memChunks.has(key)) return memChunks.get(key);
      return getExportChunk(kind, index);
    };

    const metaBase = {
      progressive: false,
      options: exportOptions,
      chatIds,
      totalChats: chatIds.length,
      totalFeed: includeFeedNow ? feedMedia.length : 0,
      completedChats,
      completedFeed,
      totalBytes,
    };
    await saveExportDraftMeta(metaBase);

    const chatTitleById = new Map(chats.map((c) => [c.id, c.title]));

    for (let i = startChatIdx; i < chatIds.length; i++) {
      if (stopRef.current) break;
      const id = chatIds[i];
      const title = chatTitleById.get(id) || `Chat ${i + 1}`;

      setProgress({
        step: `Loading chat ${i + 1} / ${chatIds.length}`,
        current: i + completedFeed,
        total: Math.max(1, totalUnits),
        bytes: totalBytes,
        detail: title,
      });
      await yieldToUi();

      const loadedChat = await onLoadChatById(id, {
        embedMedia: exportOptions.embedMedia,
        shouldStop: () => stopRef.current,
        onMediaRead: (done, total) => {
          setProgress({
            step: `Reading media (${done} / ${total})`,
            current: i + completedFeed,
            total: Math.max(1, totalUnits),
            bytes: totalBytes,
            detail: `${title} · chat ${i + 1} / ${chatIds.length}`,
          });
        },
      });
      if (stopRef.current) break;
      if (!loadedChat) {
        completedChats = i + 1;
        await saveExportDraftMeta({ ...metaBase, completedChats, completedFeed, totalBytes });
        continue;
      }

      const chunkText = await serializeChatChunk(loadedChat, exportOptions, {
        shouldStop: () => stopRef.current,
        onMediaProgress: (done, total) => {
          setProgress({
            step: `Encoding media (${done} / ${total})`,
            current: i + completedFeed,
            total: Math.max(1, totalUnits),
            bytes: totalBytes,
            detail: `${title} · chat ${i + 1} / ${chatIds.length}`,
          });
        },
      });
      if (stopRef.current || chunkText === null) break;

      await saveChunkSafe('chat', i, chunkText);
      totalBytes += chunkText.length;
      completedChats = i + 1;
      await saveExportDraftMeta({ ...metaBase, completedChats, completedFeed, totalBytes });
    }

    if (stopRef.current) {
      setDraft(await getExportDraft());
      setRunning(false);
      return;
    }

    if (includeFeedNow) {
      for (let i = startFeedIdx; i < feedMedia.length; i++) {
        if (stopRef.current) break;
        const item = feedMedia[i];
        setProgress({
          step: `Encoding feed media ${i + 1} / ${feedMedia.length}`,
          current: completedChats + i,
          total: Math.max(1, totalUnits),
          bytes: totalBytes,
          detail: item.name.split('/').pop() || '',
        });
        await yieldToUi();

        const chunk = await serializeFeedItemChunk(item, exportOptions, {
          shouldStop: () => stopRef.current,
        });
        if (chunk) {
          await saveChunkSafe('feed', i, chunk);
          totalBytes += chunk.length;
        }
        completedFeed = i + 1;
        if (i % 3 === 0 || completedFeed === feedMedia.length) {
          await saveExportDraftMeta({ ...metaBase, completedChats, completedFeed, totalBytes });
        }
      }
    }

    if (stopRef.current) {
      await saveExportDraftMeta({ ...metaBase, completedChats, completedFeed, totalBytes });
      setDraft(await getExportDraft());
      setRunning(false);
      return;
    }

    setProgress({
      step: 'Assembling single JSON file…',
      current: Math.max(1, totalUnits),
      total: Math.max(1, totalUnits),
      bytes: totalBytes,
      detail: `${formatBytes(totalBytes)} ready`,
    });
    await yieldToUi();

    const filename = `THE_RISHIKESH_FILES_${Date.now()}.json`;
    const labelJson = exportOptions.label ? `,"label":${JSON.stringify(exportOptions.label)}` : '';
    const header = `{"format":${JSON.stringify(BUNDLE_FORMAT)},"version":${BUNDLE_VERSION},"exportedAt":${JSON.stringify(new Date().toISOString())}${labelJson},"chats":[`;

    const parts = [header];
    let firstChat = true;
    for (let i = 0; i < chatIds.length; i++) {
      const chunk = await readChunkSafe('chat', i);
      if (!chunk) continue;
      if (!firstChat) parts.push(',');
      parts.push(chunk);
      firstChat = false;
    }
    parts.push('],"feedMedia":[');
    if (includeFeedNow) {
      let firstFeed = true;
      for (let i = 0; i < feedMedia.length; i++) {
        const chunk = await readChunkSafe('feed', i);
        if (!chunk) continue;
        if (!firstFeed) parts.push(',');
        parts.push(chunk);
        firstFeed = false;
      }
    }
    parts.push(']}');

    triggerBlobDownload(new Blob(parts, { type: 'application/json' }), filename);
    await clearExportDraft();
    setDraft(null);
    setRunning(false);
    onClose();
  }, [chats, feedMedia, onLoadChatById, onClose]);

  const runExport = useCallback(async (resumeDraft = null) => {
    setError(null);
    stopRef.current = false;

    const buildSetting = (mode, rawKb, fallbackKb, percent) => {
      if (mode === 'size') {
        const parsed = Number.parseInt(rawKb, 10);
        return { mode: 'size', maxKb: Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackKb };
      }
      if (mode === 'percent') {
        return { mode: 'percent', percent };
      }
      return { mode: 'original' };
    };
    const compressionCandidate = {
      image: buildSetting(imageQualityMode, imageMaxKb, 250, imageCompressPercent),
      video: buildSetting(videoQualityMode, videoMaxKb, 2048, videoCompressPercent),
    };
    const compression = embedMedia && isCompressionActive(compressionCandidate)
      ? compressionCandidate
      : null;

    const exportOptions = resumeDraft ? resumeDraft.options : {
      progressive,
      includePhotos,
      includeVideos,
      includeAudio,
      includeStickers,
      includeReactions,
      includeShares,
      includeFeed,
      embedMedia,
      compression,
      label: label.trim(),
    };
    const chatIds = resumeDraft ? resumeDraft.chatIds : [...selectedIds];
    const includeFeedNow = Boolean(exportOptions.includeFeed && feedMedia.length > 0);

    if (chatIds.length === 0 && !includeFeedNow) {
      setError('Select at least one chat or include feed media.');
      return;
    }

    setRunning(true);
    setProgress({
      step: 'Preparing export…',
      current: 0,
      total: Math.max(1, chatIds.length),
      bytes: resumeDraft?.totalBytes || 0,
      detail: '',
    });

    try {
      const useProgressive = resumeDraft ? Boolean(resumeDraft.progressive) : Boolean(exportOptions.progressive);
      if (useProgressive) {
        await runProgressiveExport(resumeDraft, exportOptions, chatIds);
      } else {
        await runClassicExport(resumeDraft, exportOptions, chatIds);
      }
    } catch (err) {
      setError(err?.message || 'Failed to build compiled JSON.');
      setRunning(false);
    }
  }, [
    progressive,
    includePhotos,
    includeVideos,
    includeAudio,
    includeStickers,
    includeReactions,
    includeShares,
    includeFeed,
    embedMedia,
    imageQualityMode,
    imageMaxKb,
    imageCompressPercent,
    videoQualityMode,
    videoMaxKb,
    videoCompressPercent,
    label,
    selectedIds,
    feedMedia.length,
    runProgressiveExport,
    runClassicExport,
  ]);

  const handlePause = useCallback(() => {
    stopRef.current = true;
  }, []);

  const options = [
    ['includePhotos', 'Photos & GIFs', includePhotos, setIncludePhotos],
    ['includeVideos', 'Videos', includeVideos, setIncludeVideos],
    ['includeAudio', 'Voice / audio notes', includeAudio, setIncludeAudio],
    ['includeStickers', 'Stickers', includeStickers, setIncludeStickers],
    ['includeReactions', 'Reactions', includeReactions, setIncludeReactions],
    ['includeShares', 'Shared links & reels', includeShares, setIncludeShares],
    ...(feedMedia.length > 0
      ? [['includeFeed', `Non-chat feed media (${feedMedia.length})`, includeFeed, setIncludeFeed]]
      : []),
    ['embedMedia', 'Embed actual image/video/audio files inside JSON (single file)', embedMedia, setEmbedMedia],
  ];

  const pct = progress ? Math.min(100, Math.round((progress.current / Math.max(1, progress.total)) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm animate-fade-in sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-json-heading"
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl border border-ig-border bg-ig-surface pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl sm:pb-0">
        <div className="flex shrink-0 items-center justify-between border-b border-ig-border px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <FileJson size={20} className="text-accent" />
            <h2 id="export-json-heading" className="text-base font-bold text-ig-text-primary">
              Export compiled JSON
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              if (running) stopRef.current = true;
              onClose();
            }}
            className="flex h-10 w-10 items-center justify-center rounded-full text-ig-text-tertiary hover:bg-ig-surface-hover hover:text-ig-text-primary"
            aria-label="Close export modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="gpu-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {draft && !running && (
            <div className="flex flex-col gap-2.5 rounded-2xl border border-accent/40 bg-accent/10 p-3.5">
              <p className="text-xs font-medium text-ig-text-primary">
                Saved export paused at {draft.completedChats || 0} / {draft.totalChats || 0} chats
                {draft.totalLight > 0 ? ` · ${draft.completedLight || 0} / ${draft.totalLight} media` : ''}
                {draft.totalFeed > 0 ? ` · ${draft.completedFeed || 0} / ${draft.totalFeed} feed` : ''}
                {draft.totalVideos > 0 ? ` · ${draft.completedVideos || 0} / ${draft.totalVideos} videos` : ''}
                {' · '}{formatBytes(draft.totalBytes || 0)}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => runExport(draft)}
                  className="flex min-h-10 items-center gap-1.5 rounded-xl bg-accent-solid px-4 py-2 text-xs font-semibold text-white"
                  id="btn-resume-export"
                >
                  <Play size={14} /> Resume export
                </button>
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  className="flex min-h-10 items-center gap-1.5 rounded-xl border border-ig-border px-3 py-2 text-xs text-ig-text-secondary hover:text-danger"
                >
                  <Trash2 size={14} /> Discard
                </button>
              </div>
            </div>
          )}

          {!running && (
            <>
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-accent/40 bg-accent/10 p-3.5">
                <input
                  type="checkbox"
                  checked={progressive}
                  onChange={(e) => setProgressive(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-ig-border accent-accent"
                  id="chk-progressive-export"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-ig-text-primary">
                    <Zap size={14} className="text-accent" aria-hidden="true" />
                    Chats first, progressive load (Recommended)
                  </span>
                  <p className="text-[11px] leading-relaxed text-ig-text-secondary">
                    Writes text-only chats first so they open instantly, then stickers &amp; voice notes, photos, feed media, and videos last (smallest first) to prevent crashes.
                  </p>
                </div>
              </label>

              <div>
                <label htmlFor="export-label" className="mb-1 block text-xs font-medium text-ig-text-secondary">
                  Optional label
                </label>
                <input
                  id="export-label"
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. My Instagram backup"
                  className="w-full rounded-xl border border-ig-border bg-ig-bg px-3 py-2.5 text-base text-ig-text-primary placeholder:text-ig-text-tertiary focus:border-accent focus:outline-none sm:text-sm"
                />
              </div>

              <fieldset className="space-y-1.5">
                <legend className="mb-1 text-xs font-semibold text-ig-text-primary">Include content</legend>
                {options.map(([key, text, checked, setter]) => (
                  <label key={key} className="flex min-h-10 cursor-pointer items-center gap-3 text-sm text-ig-text-primary">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => setter(e.target.checked)}
                      className="h-4 w-4 rounded border-ig-border accent-accent"
                    />
                    <span>{text}</span>
                  </label>
                ))}
              </fieldset>

              {embedMedia && (includePhotos || includeVideos) && (
                <fieldset className="space-y-2.5">
                  <legend className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold text-ig-text-primary">
                    <span>Media quality &amp; compression</span>
                    {(imageQualityMode !== 'original' || videoQualityMode !== 'original') && (
                      <span className="text-[11px] font-medium text-accent">
                        {[
                          includePhotos && imageQualityMode !== 'original'
                            ? `Images ${describeCompressionSetting(imageQualityMode === 'size' ? { mode: 'size', maxKb: Number(imageMaxKb) || 250 } : { mode: 'percent', percent: imageCompressPercent })}`
                            : null,
                          includeVideos && videoQualityMode !== 'original'
                            ? `Videos ${describeCompressionSetting(videoQualityMode === 'size' ? { mode: 'size', maxKb: Number(videoMaxKb) || 2048 } : { mode: 'percent', percent: videoCompressPercent })}`
                            : null,
                        ].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </legend>

                  {includePhotos && (
                    <QualityControlRow
                      idPrefix="export-img"
                      title="Images"
                      mode={imageQualityMode}
                      onModeChange={setImageQualityMode}
                      maxKb={imageMaxKb}
                      onMaxKbChange={setImageMaxKb}
                      percent={imageCompressPercent}
                      onPercentChange={setImageCompressPercent}
                      presets={IMAGE_KB_PRESETS}
                      helperNote="Files already smaller than the target are kept unchanged. Animated GIFs stay intact."
                    />
                  )}

                  {includeVideos && (
                    <QualityControlRow
                      idPrefix="export-vid"
                      title="Videos"
                      mode={videoQualityMode}
                      onModeChange={setVideoQualityMode}
                      maxKb={videoMaxKb}
                      onMaxKbChange={setVideoMaxKb}
                      percent={videoCompressPercent}
                      onPercentChange={setVideoCompressPercent}
                      presets={VIDEO_KB_PRESETS}
                      helperNote="Re-encodes in your browser as WebM. Runs in real time per video; falls back to original if unsupported or larger."
                    />
                  )}
                </fieldset>
              )}

              {feedMedia.length === 0 && (
                <p className="rounded-xl border border-ig-border bg-ig-bg px-3 py-2 text-xs text-ig-text-secondary">
                  No non-chat feed media is loaded in this session. To include Home &amp; Reels items in the JSON, import your Instagram .zip before exporting.
                </p>
              )}

              {embedMedia && includeVideos && (
                <p className="rounded-xl border border-warn-border bg-warn-bg px-3 py-2 text-xs text-warn">
                  Tip: embedding videos in a single JSON file adds ~33% size. Progressive mode places videos last so your chats still open immediately.
                </p>
              )}

              {chats.length > 0 && (
                <fieldset className="space-y-2">
                  <div className="flex items-center justify-between">
                    <legend className="text-xs font-semibold text-ig-text-primary">
                      Chats ({selectedIds.size} / {chats.length})
                    </legend>
                    <button
                      type="button"
                      onClick={toggleAllChats}
                      className="min-h-9 px-2 text-xs font-medium text-accent hover:underline"
                    >
                      {selectedIds.size === chats.length ? 'Clear all' : 'Select all'}
                    </button>
                  </div>
                  <ul className="max-h-44 divide-y divide-ig-border/40 overflow-y-auto rounded-xl border border-ig-border bg-ig-bg">
                    {chats.map((chat) => (
                      <li key={chat.id}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm text-ig-text-primary">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(chat.id)}
                            onChange={() => toggleChat(chat.id)}
                            className="h-4 w-4 shrink-0 rounded border-ig-border accent-accent"
                          />
                          <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                          <span className="shrink-0 text-[11px] text-ig-text-tertiary">
                            {(chat.messageCount ?? chat.messages?.length ?? 0).toLocaleString()}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}
            </>
          )}

          {progress && (
            <div className="space-y-2 rounded-2xl border border-ig-border bg-ig-bg p-3.5" aria-live="polite">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ig-text-primary">{progress.step}</span>
                <span className="shrink-0 text-accent">{pct}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-ig-surface-elevated">
                <div
                  className="gpu-layer h-full rounded-full ig-gradient transition-all duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-ig-text-tertiary">
                <span className="truncate">{progress.detail}</span>
                <span className="shrink-0">{formatBytes(progress.bytes)}</span>
              </div>
            </div>
          )}

          {error && (
            <p className="rounded-xl border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-ig-border px-4 py-3.5 sm:px-5">
          {running ? (
            <button
              type="button"
              onClick={handlePause}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-ig-border-light bg-ig-surface-elevated px-5 py-2.5 text-sm font-semibold text-ig-text-primary hover:bg-ig-surface-hover sm:w-auto"
              id="btn-pause-export"
            >
              <Pause size={16} />
              Pause & save progress
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 rounded-xl px-4 py-2 text-sm font-medium text-ig-text-secondary hover:bg-ig-surface-hover hover:text-ig-text-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => runExport(null)}
                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-accent-solid px-5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 sm:flex-none"
                id="btn-download-compiled-json"
              >
                <Download size={16} />
                Download JSON
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
