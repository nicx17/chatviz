import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { LayoutGrid, Sparkles, ChevronDown, ChevronUp, FileJson, Maximize2, Minimize2 } from 'lucide-react';
import DropZone from './components/DropZone.jsx';
import ChatScreen from './components/ChatScreen.jsx';
import Library from './components/Library.jsx';
import VaultPanel from './components/VaultPanel.jsx';
import ReimportPanel from './components/ReimportPanel.jsx';
import ThemePicker from './components/ThemePicker.jsx';
import InstaWebLayout from './components/InstaWebLayout.jsx';
import ExportJsonModal from './components/ExportJsonModal.jsx';
import DossierView from './components/DossierView.jsx';
import FloatingSwitchPill from './components/FloatingSwitchPill.jsx';
import ParseWorker from './workers/parseWorker.js?worker&inline';
import { findSavedMatch, copyId, copyTitle } from './utils/library.js';
import { loadCompiledExamples, loadSplitIndex } from './data/loadExamples.js';
import { loadSplitChat } from './data/splitBundle.js';
import { useFullscreen } from './hooks/useFullscreen.js';
import {
  getVaultStatus,
  createVault,
  unlock,
  unlockLocal,
  unlockLocalIfExists,
  lock,
  isUnlocked,
  resetVault,
  saveChat,
  listChats,
  loadChat,
  getMediaBlob,
  updateYou,
  deleteChat,
  clearAll,
  getStorageEstimate,
} from './storage/db.js';

const INSTA_UI_KEY = 'rishikesh_files_insta_ui';
const AUTOLOAD_CANCEL_KEY = 'rishikesh_files_autoload_cancelled';
const DEFAULT_REMOTE_BUNDLE_URL =
  'https://huggingface.co/datasets/vasudevr2/rishikeshfilesio/resolve/main/THE_RISHIKESH_FILES_20262912_26h1_censored.json';
const CENSORED_BUNDLE_FILENAME = 'THE_RISHIKESH_FILES_20262912_26h1_censored.json';
const DEFAULT_GITHUB_DOWNLOAD_URL =
  'https://github.com/fju3616372-maker/THE_RISHIKESH_FILES/releases/download/v0.01-Mathi/THE_RISHIKESH_FILES_20262912_26h1.json';

const CENSORED_EXTRA_CHATS = [
  {
    id: 'censored-abhiram',
    title: 'abhiram',
    platform: 'instagram',
    participants: ['abhiram'],
    you: '',
    youConfident: false,
    firstTs: null,
    lastTs: null,
    messageCount: 11457,
    mediaCount: 0,
    lastPreview: 'Censored · 11,457 messages',
    censored: true,
    unsaved: true,
  },
  {
    id: 'censored-aman-krish',
    title: 'aman krish',
    platform: 'instagram',
    participants: ['aman krish'],
    you: '',
    youConfident: false,
    firstTs: null,
    lastTs: null,
    messageCount: 234,
    mediaCount: 0,
    lastPreview: 'Censored · 234 messages',
    censored: true,
    unsaved: true,
  },
];

function readInstaUiPref() {
  try {
    const saved = window.localStorage.getItem(INSTA_UI_KEY);
    if (saved === '0') return false;
    return true;
  } catch {
    return true;
  }
}

function writeInstaUiPref(on) {
  try {
    window.localStorage.setItem(INSTA_UI_KEY, on ? '1' : '0');
  } catch {
    // Ignore storage errors (private mode)
  }
}

function readAutoLoadCancelled() {
  try {
    return window.sessionStorage.getItem(AUTOLOAD_CANCEL_KEY) === '1';
  } catch {
    return false;
  }
}

function writeAutoLoadCancelled(cancelled) {
  try {
    if (cancelled) window.sessionStorage.setItem(AUTOLOAD_CANCEL_KEY, '1');
    else window.sessionStorage.removeItem(AUTOLOAD_CANCEL_KEY);
  } catch {
    // Ignore storage errors (private mode)
  }
}

function AutoLoadScreen({ status, error, isCorsOrNetwork, onCancel, onRetry, onImportManually }) {
  const isError = Boolean(error);
  const heading = status?.phase === 'loading_chats' ? 'Loading chats…' : 'Loading files…';
  const pct = typeof status?.percent === 'number' ? status.percent : 0;

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-ig-bg px-6 py-10 text-center text-ig-text-primary">
      <div className="flex w-full max-w-sm flex-col items-center gap-5">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl ig-gradient text-white shadow-lg">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
            <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
            <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
          </svg>
        </div>

        <div className="flex flex-col gap-1">
          <h1 className="font-display text-xl font-bold tracking-tight text-ig-text-primary">
            THE_RISHIKESH_FILES
          </h1>
          {!isError && (
            <p className="text-sm font-medium text-ig-text-secondary" role="status" aria-live="polite">
              {heading}
            </p>
          )}
        </div>

        {!isError ? (
          <>
            <div className="w-full overflow-hidden rounded-full bg-ig-surface-elevated">
              <div
                className={`h-2 rounded-full ig-gradient transition-all duration-300 ${pct > 0 ? '' : 'w-1/3 animate-pulse'}`}
                style={pct > 0 ? { width: `${Math.max(4, Math.min(100, pct))}%` } : undefined}
              />
            </div>
            {status?.label && (
              <p className="text-xs text-ig-text-tertiary">
                {status.label}
              </p>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="mt-2 flex min-h-11 min-w-36 items-center justify-center rounded-full border border-ig-border-light bg-ig-surface px-6 text-sm font-semibold text-ig-text-primary transition-colors hover:bg-ig-surface-hover"
              id="btn-autoload-cancel"
            >
              Cancel
            </button>
          </>
        ) : (
          <div className="flex w-full flex-col gap-3 rounded-2xl border border-danger/35 bg-danger/10 p-4 text-left">
            <p className="text-sm font-semibold text-danger">
              Could not auto-load the file
            </p>
            <p className="text-xs leading-relaxed text-ig-text-secondary">
              {error}
            </p>
            {isCorsOrNetwork && (
              <p className="text-[11px] leading-relaxed text-ig-text-tertiary">
                You can download the JSON file directly below, then import it manually.
              </p>
            )}
            <div className="mt-1 flex flex-col gap-2">
              <button
                type="button"
                onClick={onRetry}
                className="flex min-h-11 w-full items-center justify-center rounded-xl bg-accent-solid px-4 text-sm font-semibold text-white"
              >
                Retry
              </button>
              <a
                href={DEFAULT_GITHUB_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-11 w-full items-center justify-center rounded-xl border border-ig-border bg-ig-bg px-4 text-sm font-medium text-ig-text-primary hover:bg-ig-surface-hover"
              >
                Download JSON directly
              </a>
              <button
                type="button"
                onClick={onImportManually}
                className="flex min-h-11 w-full items-center justify-center rounded-xl border border-ig-border bg-ig-surface px-4 text-sm font-medium text-ig-text-secondary hover:bg-ig-surface-hover hover:text-ig-text-primary"
              >
                Import file manually
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function memoryMediaSource(media = [], extraMap = null) {
  const map = new Map((media || []).map((m) => [m.name, m.blob]));
  return {
    has: (name) => map.has(name) || Boolean(extraMap?.has(name)),
    get: (name) => Promise.resolve(map.get(name) ?? extraMap?.get(name) ?? null),
  };
}

function dbMediaSource(chatId, names) {
  return {
    has: (name) => names.has(name),
    get: (name) => getMediaBlob(chatId, name),
  };
}

function lastMessagePreview(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.content) return m.content;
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

function chatMeta(chat) {
  const { messages } = chat;
  return {
    id: chat.id,
    title: chat.title,
    platform: chat.platform,
    participants: chat.participants,
    you: chat.you,
    youConfident: chat.youConfident,
    firstTs: messages[0]?.timestamp ?? null,
    lastTs: messages[messages.length - 1]?.timestamp ?? null,
    messageCount: messages.length,
    mediaCount: chat.media?.length || 0,
    lastPreview: lastMessagePreview(messages),
  };
}

function ExamplesPicker({ examples, onImportExample }) {
  const [open, setOpen] = useState(false);
  if (examples.length === 0) return null;

  return (
    <section className="flex w-full max-w-md flex-col gap-2" aria-label="Example bundles">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl border border-ig-border bg-ig-surface px-4 py-2.5 text-sm font-medium text-ig-text-primary transition-colors hover:border-accent hover:bg-ig-surface-hover"
        aria-expanded={open}
        id="btn-examples"
      >
        <span className="flex items-center gap-2">
          <Sparkles size={16} className="text-accent" aria-hidden="true" />
          Examples ({examples.length})
        </span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {open && (
        <ul className="flex flex-col gap-1.5 rounded-2xl border border-ig-border bg-ig-surface p-2 animate-fade-in">
          {examples.map((ex) => (
            <li key={ex.id}>
              <button
                type="button"
                onClick={() => onImportExample(ex)}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-ig-surface-hover"
                id={`btn-example-${ex.fileName.replace(/\W+/g, '-')}`}
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full ig-gradient text-white">
                  <FileJson size={16} aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ig-text-primary">{ex.label}</p>
                  <p className="truncate text-[11px] text-ig-text-tertiary">
                    {ex.isSplit
                      ? `FILES/index.json · ${ex.chatCount} ${ex.chatCount === 1 ? 'chat' : 'chats'} (lazy chunks)`
                      : `FILES/${ex.fileName} · ${ex.chatCount} ${ex.chatCount === 1 ? 'chat' : 'chats'} · ${ex.messageCount.toLocaleString()} messages`}
                    {ex.feedCount > 0 ? ` · ${ex.feedCount} feed items` : ''}
                  </p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function App() {
  const splitIndex = useMemo(() => loadSplitIndex(), []);
  const compiledExamples = useMemo(() => loadCompiledExamples(), []);
  const examples = useMemo(() => {
    if (!splitIndex) return compiledExamples;
    return [
      {
        id: 'example-split-index',
        fileName: 'index.json',
        label: splitIndex.label,
        isSplit: true,
        chatCount: splitIndex.chats.length,
        messageCount: splitIndex.chats.reduce((sum, c) => sum + (c.messageCount || 0), 0),
        feedCount: splitIndex.feedMedia.length,
        splitData: splitIndex,
      },
      ...compiledExamples,
    ];
  }, [splitIndex, compiledExamples]);
  const [active, setActive] = useState(null); // { meta, messages, media, saved, remote }
  const [vault, setVault] = useState(null); // { exists, unlocked, legacyChats } | { unavailable: true }
  const [library, setLibrary] = useState([]); // saved chat metadata (when unlocked)
  const [sessionChats, setSessionChats] = useState([]); // unsaved, this tab only
  const [splitChats, setSplitChats] = useState(() => splitIndex?.chats || []);
  const [feedMedia, setFeedMedia] = useState(() => splitIndex?.feedMedia || []); // non-chat images/videos from zip or bundle
  const [feedTotalCount, setFeedTotalCount] = useState(() => splitIndex?.feedMedia.length || 0);
  const [pendingChats, setPendingChats] = useState(null); // parsed, waiting for passphrase
  const [reimport, setReimport] = useState(null); // { key, items: [{ chat, match }], saved }
  const [storage, setStorage] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(null); // blocking progress label
  const [bgProgress, setBgProgress] = useState(null); // non-blocking progressive media load label
  const [showTimestamps, setShowTimestamps] = useState(false);
  const [invertedView, setInvertedView] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [instaUiMode, setInstaUiMode] = useState(readInstaUiPref);
  const [showDossier, setShowDossier] = useState(true);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [autoLoadPhase, setAutoLoadPhase] = useState('idle'); // 'idle' | 'loading' | 'error' | 'done' | 'cancelled'
  const [autoLoadStatus, setAutoLoadStatus] = useState(null);
  const [autoLoadError, setAutoLoadError] = useState(null);
  const [autoLoadCors, setAutoLoadCors] = useState(false);
  const [censoredExtrasActive, setCensoredExtrasActive] = useState(false);
  const [vaultReady, setVaultReady] = useState(false);
  const autoLoadStartedRef = useRef(false);
  const workerRef = useRef(null);
  const sessionMediaRef = useRef(new Map()); // chatId -> Map<name, Blob> for progressive imports
  const { supported: fsSupported, isFullscreen, toggleFullscreen } = useFullscreen();

  const setInstaUi = useCallback((on) => {
    setInstaUiMode(on);
    writeInstaUiPref(on);
  }, []);

  const refreshLibrary = useCallback(async () => {
    try {
      const status = await getVaultStatus();
      setVault(status);
      if (!status.unlocked) {
        setLibrary([]);
        return;
      }
      const [chats, estimate] = await Promise.all([listChats(), getStorageEstimate()]);
      setLibrary(chats);
      setStorage(estimate);
    } catch {
      setLibrary([]);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    unlockLocalIfExists()
      .catch(() => false)
      .then(() => getVaultStatus())
      .then(async (status) => {
        if (cancelled) return;
        setVault(status);
        if (status.unlocked) {
          const [chats, estimate] = await Promise.all([listChats(), getStorageEstimate()]);
          if (!cancelled) {
            setLibrary(chats);
            setStorage(estimate);
          }
        }
        if (!cancelled) setVaultReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setVault({ unavailable: true });
          setVaultReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const openInMemory = useCallback((chat, saved) => {
    const extraMap = sessionMediaRef.current.get(chat.id) || null;
    setActive({
      meta: chatMeta(chat),
      messages: chat.messages,
      media: memoryMediaSource(chat.media, extraMap),
      saved,
    });
  }, []);

  const keepInSession = useCallback((chats) => {
    setSessionChats((prev) => [...chats, ...prev.filter((c) => !chats.some((n) => n.id === c.id))]);
    if (chats.length === 1) openInMemory(chats[0], false);
    else if (chats.length > 1) setNotice(`Imported ${chats.length} chats for this session. Pick one below.`);
  }, [openInMemory]);

  const saveChats = useCallback(async (chats) => {
    const unsaved = [];
    for (const [n, chat] of chats.entries()) {
      const label = chats.length > 1 ? `Saving chat ${n + 1} of ${chats.length}` : 'Encrypting and saving';
      setBusy(`${label}…`);
      try {
        const saved = await saveChat(chat, {
          onProgress: (done, total) => total > 0 && setBusy(`${label}… ${Math.round((done / total) * 100)}%`),
        });
        chat.you = saved.you;
        chat.youConfident = saved.youConfident;
      } catch {
        unsaved.push(chat);
      }
    }
    setBusy(null);
    await refreshLibrary();

    if (unsaved.length > 0) {
      keepInSession(unsaved);
      setNotice("Couldn't save to this browser's storage (private mode or storage full). The chat is shown for this session.");
      return;
    }
    if (chats.length === 1) openInMemory(chats[0], true);
    else if (chats.length > 1) setNotice(`Imported ${chats.length} chats.`);
  }, [refreshLibrary, keepInSession, openInMemory]);

  const commitChats = useCallback(async (chats) => {
    const saved = await listChats().catch(() => []);
    const items = chats.map((chat) => ({ chat, match: findSavedMatch(chat, saved) }));
    if (items.some((item) => item.match)) {
      setReimport({ key: Date.now(), items, saved });
    } else {
      await saveChats(chats);
    }
  }, [saveChats]);

  const handleReimport = useCallback(async (choices) => {
    const { items, saved } = reimport;
    setReimport(null);
    const ids = saved.map((s) => s.id);
    const titles = saved.map((s) => s.title);
    const chats = items.map(({ chat, match }, i) => {
      if (match && choices[i] === 'replace') {
        chat.id = match.id;
      } else if (match) {
        chat.id = copyId(chat.id, ids);
        chat.title = copyTitle(chat.title, titles);
      }
      ids.push(chat.id);
      titles.push(chat.title);
      return chat;
    });
    await saveChats(chats);
  }, [reimport, saveChats]);

  const handleCancelReimport = useCallback(() => {
    setReimport(null);
    setNotice('Import cancelled. Nothing was changed.');
  }, []);

  const handleParsed = useCallback(async (chats, nextFeed = [], nextFeedTotal = 0) => {
    setBusy(null);
    if (nextFeed.length > 0) {
      setFeedMedia(nextFeed);
      setFeedTotalCount(nextFeedTotal || nextFeed.length);
    }
    if (chats.length === 0) {
      if (nextFeed.length > 0) {
        setNotice(`Loaded ${nextFeed.length} non-chat media items into the Insta UI Home feed.`);
        setInstaUi(true);
      }
      return;
    }
    if (vault?.unavailable) {
      keepInSession(chats);
      setNotice(
        nextFeed.length > 0
          ? `Loaded ${chats.length} ${chats.length === 1 ? 'chat' : 'chats'} and ${nextFeed.length} feed items for this session.`
          : "This browser doesn't allow saving here. Chats are kept for this session only.",
      );
    } else if (vault?.exists && !isUnlocked()) {
      setPendingChats(chats);
    } else {
      try {
        if (!isUnlocked()) await unlockLocal();
        await commitChats(chats);
        if (nextFeed.length > 0) {
          setNotice(`Imported ${chats.length} ${chats.length === 1 ? 'chat' : 'chats'} and ${nextFeed.length} feed media items.`);
        }
      } catch {
        keepInSession(chats);
        setNotice("Couldn't save to this browser's storage. Chats are kept for this session.");
      }
    }
  }, [vault, keepInSession, commitChats, setInstaUi]);

  const handleImportExample = useCallback((example) => {
    setError(null);
    setNotice(null);
    setReimport(null);
    setCensoredExtrasActive(false);
    if (example.isSplit && example.splitData) {
      setSplitChats(example.splitData.chats);
      if (example.splitData.feedMedia.length > 0) {
        setFeedMedia(example.splitData.feedMedia);
        setFeedTotalCount(example.splitData.feedMedia.length);
      }
      setNotice(`Loaded ${example.splitData.chats.length} ${example.splitData.chats.length === 1 ? 'chat' : 'chats'} from FILES/index.json. Select any chat to stream it.`);
      return;
    }
    const chatsCopy = example.chats.map((c) => ({ ...c }));
    if (example.feedMedia.length > 0) {
      setFeedMedia(example.feedMedia);
      setFeedTotalCount(example.feedMedia.length);
    }
    keepInSession(chatsCopy);
    if (chatsCopy.length > 0) openInMemory(chatsCopy[0], false);
  }, [keepInSession, openInMemory]);

  const runWorkerJob = useCallback((message, { isAutoLoad = false } = {}) => {
    workerRef.current?.terminate();
    const worker = new ParseWorker();
    workerRef.current = worker;
    let sawChatsStage = false;
    let replacedFeed = false;
    let loadedFeedCount = 0;
    let loadedChatCount = 0;
    const importedChatsById = new Map();

    worker.onmessage = (evt) => {
      const {
        partial,
        stage,
        done,
        progress,
        autoStatus,
        chats,
        items,
        feedMedia: nextFeed,
        feedTotalCount: nextFeedTotal,
        totalChats,
        totalFeed,
        error: parseError,
        isCorsOrNetwork,
        isAborted,
      } = evt.data;

      if (autoStatus && isAutoLoad) {
        setAutoLoadStatus(autoStatus);
        if (autoStatus.phase === 'streaming_media') {
          setBgProgress(autoStatus.label);
        }
        return;
      }

      if (progress) {
        if (sawChatsStage) setBgProgress(progress);
        else if (!isAutoLoad) setBusy(progress);
        return;
      }

      if (partial) {
        if (stage === 'chats' && Array.isArray(chats) && chats.length > 0) {
          sawChatsStage = true;
          loadedChatCount += chats.length;
          for (const c of chats) importedChatsById.set(c.id, c);
          setBusy(null);
          setBgProgress('Chats ready · loading media…');
          keepInSession(chats);
          if (isAutoLoad) {
            setCensoredExtrasActive(true);
            setAutoLoadPhase('done');
            setInstaUi(true);
          } else if (chats.length > 1) {
            setNotice(`Opened ${chats.length} chats right away. Photos, audio & videos are loading systematically in the background.`);
          }
        } else if ((stage === 'chatMedia' || stage === 'heavyMedia') && Array.isArray(items) && items.length > 0) {
          const touchedIds = new Set();
          for (const item of items) {
            if (!item?.chatId || !item?.name || !item?.blob) continue;
            let chatMap = sessionMediaRef.current.get(item.chatId);
            if (!chatMap) {
              chatMap = new Map();
              sessionMediaRef.current.set(item.chatId, chatMap);
            }
            chatMap.set(item.name, item.blob);
            touchedIds.add(item.chatId);
          }
          if (touchedIds.size > 0) {
            setActive((prev) => {
              if (!prev || prev.saved || prev.remote || !touchedIds.has(prev.meta.id)) return prev;
              const extraMap = sessionMediaRef.current.get(prev.meta.id);
              const fresh = importedChatsById.get(prev.meta.id);
              return { ...prev, media: memoryMediaSource(fresh?.media || [], extraMap) };
            });
          }
        } else if (stage === 'feedMedia') {
          const batch = items || nextFeed;
          if (Array.isArray(batch) && batch.length > 0) {
            loadedFeedCount += batch.length;
            if (!replacedFeed) {
              replacedFeed = true;
              setFeedMedia(batch);
            } else {
              setFeedMedia((prev) => [...prev, ...batch]);
            }
            setFeedTotalCount(nextFeedTotal || loadedFeedCount);
          }
        }
        return;
      }

      worker.terminate();
      workerRef.current = null;

      if (parseError) {
        if (isAutoLoad && isAborted) {
          setBgProgress(null);
          return;
        }
        if (isAutoLoad && !sawChatsStage) {
          setAutoLoadError(parseError);
          setAutoLoadCors(Boolean(isCorsOrNetwork));
          setAutoLoadPhase('error');
          setBgProgress(null);
          return;
        }
        setError(parseError);
        setBusy(null);
        setBgProgress(null);
      } else if (done) {
        setBusy(null);
        setBgProgress(null);
        if (isAutoLoad) setAutoLoadPhase('done');
        const finalChats = totalChats || loadedChatCount;
        const finalFeed = totalFeed || loadedFeedCount;
        if (finalChats === 0 && finalFeed > 0) {
          setNotice(`Loaded ${finalFeed} non-chat media items into Home & Reels.`);
          setInstaUi(true);
        } else if (finalFeed > 0) {
          setNotice(`Loaded ${finalChats} ${finalChats === 1 ? 'chat' : 'chats'} and ${finalFeed} non-chat media items.`);
        } else if (!isAutoLoad) {
          setNotice('All chats and media finished loading.');
        }
      } else {
        setBgProgress(null);
        handleParsed(chats, nextFeed || [], nextFeedTotal || 0);
      }
    };

    worker.onerror = () => {
      if (isAutoLoad && !sawChatsStage) {
        setAutoLoadError('An unexpected error occurred while loading the remote file.');
        setAutoLoadCors(false);
        setAutoLoadPhase('error');
      } else {
        setError('An unexpected error occurred during parsing.');
      }
      setBusy(null);
      setBgProgress(null);
      worker.terminate();
      workerRef.current = null;
    };

    worker.postMessage(message);
  }, [handleParsed, keepInSession, setInstaUi]);

  const handleFiles = useCallback((files) => {
    setError(null);
    setNotice(null);
    setReimport(null);
    setBusy('Reading and parsing…');
    setBgProgress(null);
    setAutoLoadPhase('done');
    writeAutoLoadCancelled(true);
    setCensoredExtrasActive(
      files.some((file) => String(file?.name || '').toLowerCase() === CENSORED_BUNDLE_FILENAME.toLowerCase()),
    );

    runWorkerJob({
      files: files.map((file) => ({
        name: file.name,
        relativePath: file.relativePath || file.webkitRelativePath || '',
        blob: file,
      })),
    });
  }, [runWorkerJob]);

  const startRemoteAutoLoad = useCallback(() => {
    setError(null);
    setNotice(null);
    setAutoLoadError(null);
    setAutoLoadCors(false);
    setAutoLoadStatus({ phase: 'loading_files', bytesRead: 0, totalBytes: 0, percent: 0, label: 'Loading files…' });
    setAutoLoadPhase('loading');
    writeAutoLoadCancelled(false);
    runWorkerJob({ url: DEFAULT_REMOTE_BUNDLE_URL }, { isAutoLoad: true });
  }, [runWorkerJob]);

  const handleSeeFullChats = useCallback(() => {
    setShowDossier(false);
    setInstaUi(true);
  }, [setInstaUi]);

  const handleCancelAutoLoad = useCallback(() => {
    try {
      workerRef.current?.postMessage({ cancel: true });
    } catch {
      // Ignore postMessage failure if already terminated
    }
    workerRef.current?.terminate();
    workerRef.current = null;
    setBusy(null);
    setBgProgress(null);
    setAutoLoadError(null);
    setAutoLoadPhase('cancelled');
    writeAutoLoadCancelled(true);
    setInstaUi(false);
  }, [setInstaUi]);

  const handleCancelBgLoad = useCallback(() => {
    try {
      workerRef.current?.postMessage({ cancel: true });
    } catch {
      // Ignore
    }
    workerRef.current?.terminate();
    workerRef.current = null;
    setBgProgress(null);
  }, []);

  // Automatically load the default remote bundle on first open unless cancelled
  // or saved chats already exist.
  useEffect(() => {
    if (!vaultReady || autoLoadStartedRef.current) return;
    if (library.length > 0 || sessionChats.length > 0 || feedMedia.length > 0) {
      autoLoadStartedRef.current = true;
      return;
    }
    if (readAutoLoadCancelled()) {
      autoLoadStartedRef.current = true;
      return;
    }
    if (vault?.exists && !vault.unlocked) {
      autoLoadStartedRef.current = true;
      return;
    }
    autoLoadStartedRef.current = true;
    queueMicrotask(() => {
      startRemoteAutoLoad();
    });
  }, [vaultReady, library.length, sessionChats.length, feedMedia.length, vault, startRemoteAutoLoad]);

  const handleVaultSubmit = useCallback(async (passphrase) => {
    try {
      if (vault?.exists) {
        if (!(await unlock(passphrase))) return 'Wrong passphrase.';
      } else {
        await createVault(passphrase);
      }
    } catch (err) {
      if (!isUnlocked()) return err.message || 'Could not open encrypted storage.';
      setError(`Storage error: ${err.message}`);
    }

    const pending = pendingChats;
    setPendingChats(null);
    if (pending) await commitChats(pending);
    else await refreshLibrary();
    return null;
  }, [vault, pendingChats, commitChats, refreshLibrary]);

  const handleSkipSaving = useCallback(() => {
    const pending = pendingChats;
    setPendingChats(null);
    if (pending) keepInSession(pending);
  }, [pendingChats, keepInSession]);

  const handleLock = useCallback(() => {
    lock();
    setLibrary([]);
    setNotice(null);
    setReimport(null);
    setActive(null);
    refreshLibrary();
  }, [refreshLibrary]);

  const handleLogout = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
    sessionMediaRef.current.clear();
    if (vault?.unlocked) {
      lock();
    }
    setLibrary([]);
    setSessionChats([]);
    setSplitChats([]);
    setFeedMedia([]);
    setFeedTotalCount(0);
    setPendingChats(null);
    setReimport(null);
    setActive(null);
    setError(null);
    setNotice(null);
    setBusy(null);
    setBgProgress(null);
    setCensoredExtrasActive(false);
    setAutoLoadPhase('cancelled');
    writeAutoLoadCancelled(true);
    setInstaUi(false);
    refreshLibrary();
  }, [vault, setInstaUi, refreshLibrary]);

  const handleEraseVault = useCallback(async () => {
    try {
      await resetVault();
      setNotice('Saved chats and passphrase erased.');
    } catch {
      setError('Failed to erase storage.');
    }
    refreshLibrary();
  }, [refreshLibrary]);

  const handleOpen = useCallback(async (id) => {
    setError(null);
    setNotice(null);

    const censoredEntry = censoredExtrasActive
      ? CENSORED_EXTRA_CHATS.find((c) => c.id === id)
      : null;
    if (censoredEntry) {
      setActive({
        meta: censoredEntry,
        messages: [],
        media: memoryMediaSource([]),
        saved: false,
        censored: true,
      });
      return;
    }

    const session = sessionChats.find((c) => c.id === id);
    if (session) {
      openInMemory(session, false);
      return;
    }

    const remoteEntry = splitChats.find((c) => c.id === id);
    if (remoteEntry) {
      setBusy(`Loading ${remoteEntry.title}…`);
      try {
        const loaded = await loadSplitChat(remoteEntry);
        setActive(loaded);
      } catch (err) {
        setError(err?.message || `Failed to load ${remoteEntry.file}.`);
      } finally {
        setBusy(null);
      }
      return;
    }

    try {
      const loaded = await loadChat(id);
      if (!loaded) {
        setError('That chat could not be found in storage.');
        refreshLibrary();
        return;
      }
      setActive({
        meta: loaded.meta,
        messages: loaded.messages,
        media: dbMediaSource(id, loaded.mediaNames),
        saved: true,
      });
    } catch {
      setError('Failed to open the saved chat.');
    }
  }, [sessionChats, splitChats, censoredExtrasActive, openInMemory, refreshLibrary]);

  const handleDelete = useCallback(async (id) => {
    sessionMediaRef.current.delete(id);
    if (sessionChats.some((c) => c.id === id)) {
      setSessionChats((prev) => prev.filter((c) => c.id !== id));
      return;
    }
    if (splitChats.some((c) => c.id === id)) {
      setSplitChats((prev) => prev.filter((c) => c.id !== id));
      return;
    }
    await deleteChat(id).catch(() => setError('Failed to delete the chat.'));
    refreshLibrary();
  }, [sessionChats, splitChats, refreshLibrary]);

  const handleClearAll = useCallback(async () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    sessionMediaRef.current.clear();
    setBgProgress(null);
    setSessionChats([]);
    setSplitChats([]);
    setFeedMedia([]);
    setFeedTotalCount(0);
    setCensoredExtrasActive(false);
    if (isUnlocked()) await clearAll().catch(() => setError('Failed to clear storage.'));
    setNotice(null);
    refreshLibrary();
  }, [refreshLibrary]);

  const handleBack = useCallback(() => {
    setActive(null);
    setError(null);
    setNotice(null);
    setSearchOpen(false);
    refreshLibrary();
  }, [refreshLibrary]);

  const handleUploadFromInsta = useCallback(() => {
    setActive(null);
    setSearchOpen(false);
    writeAutoLoadCancelled(true);
    setInstaUi(false);
  }, [setInstaUi]);

  const handleSetYou = useCallback((you) => {
    if (!active) return;
    const { id } = active.meta;
    setActive((a) => a && { ...a, meta: { ...a.meta, you, youConfident: true } });
    if (active.saved) {
      if (isUnlocked()) updateYou(id, you).catch(() => {});
    } else if (active.remote) {
      setSplitChats((prev) => prev.map((c) => (c.id === id ? { ...c, you, youConfident: true } : c)));
    } else {
      setSessionChats((prev) => prev.map((c) => (c.id === id ? { ...c, you, youConfident: true } : c)));
    }
  }, [active]);

  const toggleTimestamps = useCallback(() => {
    setShowTimestamps((v) => !v);
  }, []);

  const toggleInverted = useCallback(() => {
    setInvertedView((v) => !v);
  }, []);

  const libraryChats = useMemo(() => {
    const seen = new Set();
    const out = [];
    if (censoredExtrasActive) {
      for (const extra of CENSORED_EXTRA_CHATS) {
        if (!seen.has(extra.id)) {
          seen.add(extra.id);
          out.push(extra);
        }
      }
    }
    for (const c of sessionChats) {
      seen.add(c.id);
      out.push({ ...chatMeta(c), unsaved: true });
    }
    for (const m of library) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        out.push(m);
      }
    }
    for (const r of splitChats) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        out.push({ ...r, unsaved: true });
      }
    }
    return out;
  }, [sessionChats, library, splitChats, censoredExtrasActive]);

  // Loads ONE chat + optional media blobs at a time so 500MB+ exports report
  // live progress and never freeze the UI before encoding begins.
  const loadSingleChatForExport = useCallback(async (id, { embedMedia = true, onMediaRead, shouldStop } = {}) => {
    if (CENSORED_EXTRA_CHATS.some((c) => c.id === id)) return null;
    const session = sessionChats.find((c) => c.id === id);
    if (session) {
      const extraMap = sessionMediaRef.current.get(id);
      if (extraMap && extraMap.size > 0) {
        const merged = new Map((session.media || []).map((m) => [m.name, m.blob]));
        for (const [k, v] of extraMap.entries()) {
          if (!merged.has(k)) merged.set(k, v);
        }
        const mergedMedia = [...merged.entries()].map(([name, blob]) => ({ name, blob }));
        return { ...session, media: mergedMedia, mediaNames: [...merged.keys()] };
      }
      return { ...session, mediaNames: (session.media || []).map((m) => m.name) };
    }

    const remoteEntry = splitChats.find((c) => c.id === id);
    if (remoteEntry) {
      const loadedRemote = await loadSplitChat(remoteEntry);
      return { ...loadedRemote.meta, messages: loadedRemote.messages, media: [], mediaNames: [] };
    }

    const loaded = await loadChat(id);
    if (!loaded) return null;
    const mediaNames = [...loaded.mediaNames];
    const media = [];
    if (embedMedia && mediaNames.length > 0) {
      for (const [idx, name] of mediaNames.entries()) {
        if (shouldStop?.()) return null;
        onMediaRead?.(idx + 1, mediaNames.length);
        const blob = await getMediaBlob(id, name);
        if (blob) media.push({ name, blob });
        if (idx % 5 === 4) {
          await new Promise((resolve) => {
            setTimeout(resolve, 0);
          });
        }
      }
    }
    return { ...loaded.meta, messages: loaded.messages, media, mediaNames };
  }, [sessionChats, splitChats]);

  // Lightweight loader for Mathi AI step-by-step reading & multi-chat searching.
  const loadChatMessagesForAi = useCallback(async (id) => {
    const censoredEntry = censoredExtrasActive
      ? CENSORED_EXTRA_CHATS.find((c) => c.id === id)
      : null;
    if (censoredEntry) {
      return { meta: censoredEntry, messages: [], censored: true };
    }

    const session = sessionChats.find((c) => c.id === id);
    if (session) {
      return { meta: chatMeta(session), messages: session.messages || [], censored: false };
    }

    const remoteEntry = splitChats.find((c) => c.id === id);
    if (remoteEntry) {
      const loadedRemote = await loadSplitChat(remoteEntry);
      return { meta: loadedRemote.meta, messages: loadedRemote.messages || [], censored: false };
    }

    const loaded = await loadChat(id);
    if (!loaded) return null;
    return { meta: loaded.meta, messages: loaded.messages || [], censored: false };
  }, [sessionChats, splitChats, censoredExtrasActive]);

  // Reads a single media blob on demand during progressive export so peak RAM
  // stays tiny even for 500MB+ backups.
  const loadSingleMediaBlob = useCallback(async (chatId, name) => {
    const staged = sessionMediaRef.current.get(chatId)?.get(name);
    if (staged) return staged;
    const session = sessionChats.find((c) => c.id === chatId);
    const inMem = session?.media?.find((m) => m.name === name)?.blob;
    if (inMem) return inMem;
    try {
      return await getMediaBlob(chatId, name);
    } catch {
      return null;
    }
  }, [sessionChats]);

  const exportModal = exportModalOpen && (
    <ExportJsonModal
      chats={libraryChats}
      feedMedia={feedMedia}
      onLoadChatById={loadSingleChatForExport}
      onLoadMediaBlob={loadSingleMediaBlob}
      onClose={() => setExportModalOpen(false)}
    />
  );

  // First-open Interactive Dossier view with hovering "See full chats" pill
  if (showDossier) {
    return (
      <DossierView
        autoLoadPhase={autoLoadPhase}
        autoLoadStatus={autoLoadStatus}
        bgProgress={bgProgress}
        chatCount={libraryChats.length}
        onSeeFullChats={handleSeeFullChats}
      />
    );
  }

  // Auto-load progress screen when user opens full chats before initial load completes
  if (autoLoadPhase === 'loading' || autoLoadPhase === 'error') {
    return (
      <AutoLoadScreen
        status={autoLoadStatus}
        error={autoLoadPhase === 'error' ? autoLoadError : null}
        isCorsOrNetwork={autoLoadCors}
        onCancel={handleCancelAutoLoad}
        onRetry={startRemoteAutoLoad}
        onImportManually={handleCancelAutoLoad}
      />
    );
  }

  // Instagram Web UI mode (default)
  if (instaUiMode) {
    return (
      <>
        <InstaWebLayout
          activeChat={active}
          chatsList={libraryChats}
          feedMedia={feedMedia}
          feedTotalCount={feedTotalCount}
          onSelectChat={handleOpen}
          onClearActiveChat={handleBack}
          onSetYou={handleSetYou}
          onSwitchToClassic={() => setInstaUi(false)}
          onUpload={handleUploadFromInsta}
          onExportJson={() => setExportModalOpen(true)}
          onLogout={handleLogout}
          logoutLabel={vault?.unlocked ? 'Lock & log out' : 'Log out / clear session'}
          showTimestamps={showTimestamps}
          onToggleTimestamps={toggleTimestamps}
          invertedView={invertedView}
          onToggleInverted={toggleInverted}
          searchOpen={searchOpen}
          onSearchOpenChange={setSearchOpen}
          busy={busy}
          bgProgress={bgProgress}
          onCancelBgLoad={bgProgress ? handleCancelBgLoad : null}
          error={error}
          onOpenSummary={() => setShowDossier(true)}
          onLoadChatMessages={loadChatMessagesForAi}
        />
        {exportModal}
      </>
    );
  }

  // Classic UI: Landing / upload / library screen
  if (!active) {
    const locked = vault?.exists && !vault.unlocked;
    const legacyOnly = vault && !vault.exists && vault.legacyChats > 0;

    let vaultPanel = null;
    if (pendingChats) {
      vaultPanel = (
        <VaultPanel
          key="pending"
          mode={vault?.exists ? 'unlock' : 'create'}
          legacyChats={vault?.legacyChats}
          pendingCount={pendingChats.length}
          onSubmit={handleVaultSubmit}
          onSkip={handleSkipSaving}
        />
      );
    } else if (locked) {
      vaultPanel = <VaultPanel key="unlock" mode="unlock" onSubmit={handleVaultSubmit} onReset={handleEraseVault} />;
    } else if (legacyOnly) {
      vaultPanel = <VaultPanel key="legacy" mode="create" legacyChats={vault.legacyChats} onSubmit={handleVaultSubmit} />;
    }

    return (
      <div className="h-full overflow-y-auto overscroll-contain bg-ig-bg">
        <DropZone
          onFiles={handleFiles}
          error={error}
          busy={busy}
          notice={notice}
          compact={Boolean(vaultPanel || reimport || libraryChats.length > 0)}
          headerActions={(
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {fsSupported && (
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-ig-border-light bg-ig-surface text-ig-text-secondary transition-colors hover:border-accent hover:bg-ig-surface-hover hover:text-ig-text-primary"
                  aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
                  title={isFullscreen ? 'Exit full screen' : 'Full screen'}
                  id="btn-fullscreen"
                >
                  {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                </button>
              )}
              <button
                type="button"
                onClick={() => setInstaUi(true)}
                className="flex min-h-10 items-center gap-1.5 rounded-full border border-ig-border-light bg-ig-surface px-3 py-1.5 text-xs font-semibold text-ig-text-primary transition-colors hover:border-accent hover:bg-ig-surface-hover"
                id="btn-toggle-insta-ui"
              >
                <LayoutGrid size={14} className="text-accent" aria-hidden="true" />
                <span>Insta UI</span>
              </button>
              <ThemePicker />
            </div>
          )}
        >
          <ExamplesPicker examples={examples} onImportExample={handleImportExample} />
          {vaultPanel}
          {reimport && (
            <ReimportPanel
              key={reimport.key}
              items={reimport.items}
              onResolve={handleReimport}
              onCancel={handleCancelReimport}
            />
          )}
          <Library
            chats={libraryChats}
            storage={vault?.unlocked ? storage : null}
            onOpen={handleOpen}
            onDelete={handleDelete}
            onClearAll={handleClearAll}
            onLock={vault?.unlocked ? handleLock : null}
            onExportJson={libraryChats.length > 0 || feedMedia.length > 0 ? () => setExportModalOpen(true) : null}
          />
        </DropZone>
        <FloatingSwitchPill
          label="Summary"
          onClick={() => setShowDossier(true)}
          id="btn-open-summary-classic"
          variant="summary"
          bottomOffsetClass="bottom-[max(1rem,env(safe-area-inset-bottom,0px))]"
        />
        {exportModal}
      </div>
    );
  }

  // Classic UI: Single chat view
  return (
    <>
      <ChatScreen
        key={active.meta.id}
        active={active}
        notice={notice}
        bgProgress={bgProgress}
        onCancelBgLoad={bgProgress ? handleCancelBgLoad : null}
        onBack={handleBack}
        onSetYou={handleSetYou}
        showTimestamps={showTimestamps}
        onToggleTimestamps={toggleTimestamps}
        invertedView={invertedView}
        onToggleInverted={toggleInverted}
        searchOpen={searchOpen}
        onSearchOpenChange={setSearchOpen}
        onSwitchToInstaUi={() => setInstaUi(true)}
        onExportJson={() => setExportModalOpen(true)}
        availableChats={libraryChats}
        onLoadChatMessages={loadChatMessagesForAi}
      />
      <FloatingSwitchPill
        label="Summary"
        onClick={() => setShowDossier(true)}
        id="btn-open-summary-chat"
        variant="summary"
        bottomOffsetClass="bottom-[max(1rem,env(safe-area-inset-bottom,0px))]"
      />
      {exportModal}
    </>
  );
}
