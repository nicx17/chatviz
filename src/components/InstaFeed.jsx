import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Shuffle,
  Upload,
  X,
  ChevronLeft,
  ChevronRight,
  Film,
  Image as ImageIcon,
  Heart,
  Bookmark,
  Pause,
  Play,
} from 'lucide-react';
import { useNetworkQuality, mediaUrlForQuality } from '../utils/networkQuality.js';

const REACTIONS_KEY = 'rishikesh_files_feed_interactions';
const STORY_DURATION_MS = 5000;
const QUICK_EMOJIS = ['❤️', '😂', '😮', '🔥', '👏'];

function readInteractions() {
  try {
    const raw = window.localStorage.getItem(REACTIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeInteractions(map) {
  try {
    window.localStorage.setItem(REACTIONS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function seededShuffle(items, seed) {
  const arr = [...items];
  let state = seed >>> 0;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function formatCategory(category) {
  const map = {
    posts: 'Post',
    reels: 'Reel',
    stories: 'Story archive',
    archived: 'Archived',
    profile: 'Profile',
    media: 'Media',
  };
  return map[category] || 'Media';
}

function formatFeedDate(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

function fileLabel(path) {
  const leaf = (path || '').split('/').pop() || '';
  return leaf.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Media';
}

function MediaUrl({ blob, url, lowUrl, quality = 'high', children }) {
  const [entry, setEntry] = useState(null);
  const directUrl = !blob ? mediaUrlForQuality({ url, lowUrl }, quality) : null;

  useEffect(() => {
    if (!blob) return undefined;
    const objectUrl = URL.createObjectURL(blob);
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setEntry({ blob, url: objectUrl });
    });
    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [blob]);

  if (directUrl) return children(directUrl);
  return children(blob && entry?.blob === blob ? entry.url : null);
}

function StoryViewer({
  stories,
  startIndex,
  interactions,
  onToggleLike,
  onToggleSave,
  onSetReaction,
  onClose,
}) {
  const [index, setIndex] = useState(startIndex);
  const [paused, setPaused] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [burstKey, setBurstKey] = useState(0);
  const touchStartX = useRef(null);
  const lastTapRef = useRef(0);
  const quality = useNetworkQuality();

  const current = stories[index];
  const state = current ? (interactions[current.name] || {}) : {};

  const goPrev = useCallback(() => {
    setProgressPct(0);
    setIndex((i) => (i > 0 ? i - 1 : 0));
  }, []);

  const goNext = useCallback(() => {
    setProgressPct(0);
    if (index + 1 < stories.length) {
      setIndex(index + 1);
    } else {
      onClose();
    }
  }, [index, stories.length, onClose]);

  // Auto-advance timer for photo stories
  useEffect(() => {
    if (!current || paused || current.kind === 'video') return undefined;
    const startedAt = Date.now() - (progressPct / 100) * STORY_DURATION_MS;
    const timer = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const pct = Math.min(100, (elapsed / STORY_DURATION_MS) * 100);
      setProgressPct(pct);
      if (pct >= 100) {
        clearInterval(timer);
        goNext();
      }
    }, 50);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally restart only on index/pause/kind change
  }, [index, paused, current?.kind, goNext]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, goPrev, goNext]);

  const handleTouchStart = useCallback((e) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  }, []);

  const handleTouchEnd = useCallback((e) => {
    if (touchStartX.current === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) > 48) {
      if (dx < 0) goNext();
      else goPrev();
    }
  }, [goNext, goPrev]);

  const handleZoneTap = useCallback((e, zone) => {
    e.stopPropagation();
    const now = Date.now();
    if (now - lastTapRef.current < 260 && current) {
      lastTapRef.current = 0;
      if (!state.liked) onToggleLike(current.name);
      setBurstKey((k) => k + 1);
      return;
    }
    lastTapRef.current = now;
    if (zone === 'prev') goPrev();
    else goNext();
  }, [current, state.liked, onToggleLike, goPrev, goNext]);

  if (!current) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black p-0 sm:bg-black/95 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Story viewer"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="gpu-layer relative flex h-full w-full max-w-md flex-col overflow-hidden bg-black pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:max-h-[820px] sm:rounded-2xl">
        {/* Progress bars */}
        <div className="absolute inset-x-3 top-3 z-30 flex gap-1">
          {stories.map((item, i) => {
            let fill = 0;
            if (i < index) fill = 100;
            else if (i === index) fill = current.kind === 'video' ? 100 : progressPct;
            return (
              <div key={item.id} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30">
                <div
                  className="gpu-layer h-full bg-white transition-[width] duration-75"
                  style={{ width: `${fill}%` }}
                />
              </div>
            );
          })}
        </div>

        {/* Top bar */}
        <div className="absolute inset-x-3 top-6 z-30 flex items-center justify-between gap-2 text-white">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold drop-shadow">
              {formatCategory(current.category)}
              {current.timestamp ? ` · ${formatFeedDate(current.timestamp)}` : ''}
              {' · '}{index + 1}/{stories.length}
            </p>
            <p className="truncate text-[11px] text-white/75 drop-shadow">
              {fileLabel(current.name)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {current.kind !== 'video' && (
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/65"
                aria-label={paused ? 'Play story' : 'Pause story'}
              >
                {paused ? <Play size={18} /> : <Pause size={18} />}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/65"
              aria-label="Close story viewer"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Media + tap zones */}
        <div className="relative flex flex-1 items-center justify-center bg-black">
          <MediaUrl blob={current.blob} url={current.url} lowUrl={current.lowUrl} quality={quality}>
            {(url) => {
              if (!url) return null;
              if (current.kind === 'video') {
                return (
                  <video
                    key={current.id}
                    src={url}
                    controls
                    autoPlay
                    playsInline
                    preload={quality === 'low' ? 'none' : 'metadata'}
                    onEnded={goNext}
                    className="max-h-full max-w-full object-contain"
                  />
                );
              }
              return (
                <img
                  key={current.id}
                  src={url}
                  alt={fileLabel(current.name)}
                  decoding="async"
                  className="max-h-full max-w-full select-none object-contain"
                />
              );
            }}
          </MediaUrl>

          {/* Left / right tap areas (keep clear of video controls at bottom) */}
          {current.kind !== 'video' && (
            <>
              <button
                type="button"
                onClick={(e) => handleZoneTap(e, 'prev')}
                className="absolute inset-y-16 left-0 z-20 w-[35%] cursor-pointer bg-transparent"
                aria-label="Previous story"
              />
              <button
                type="button"
                onClick={(e) => handleZoneTap(e, 'next')}
                className="absolute inset-y-16 right-0 z-20 w-[65%] cursor-pointer bg-transparent"
                aria-label="Next story"
              />
            </>
          )}

          {burstKey > 0 && (
            <div key={burstKey} className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
              <Heart size={84} className="animate-heart-burst fill-rose-500 text-rose-500 drop-shadow-lg" />
            </div>
          )}
        </div>

        {/* Bottom reaction / like / nav bar */}
        <div className="relative z-30 flex flex-col gap-2 bg-black/85 px-3 py-2.5 text-white">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onSetReaction(current.name, emoji)}
                  className={`emoji-font flex h-10 w-10 items-center justify-center rounded-full text-lg transition-transform active:scale-90 ${
                    state.reaction === emoji ? 'bg-white/25 scale-110' : 'hover:bg-white/10'
                  }`}
                  aria-label={`React with ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onToggleLike(current.name)}
                className={`flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-90 ${
                  state.liked ? 'text-rose-500' : 'text-white/85 hover:bg-white/10'
                }`}
                aria-label={state.liked ? 'Unlike story' : 'Like story'}
                aria-pressed={Boolean(state.liked)}
              >
                <Heart size={22} className={state.liked ? 'fill-rose-500' : ''} />
              </button>
              <button
                type="button"
                onClick={() => onToggleSave(current.name)}
                className={`flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-90 ${
                  state.saved ? 'text-accent' : 'text-white/85 hover:bg-white/10'
                }`}
                aria-label={state.saved ? 'Unsave story' : 'Save story'}
                aria-pressed={Boolean(state.saved)}
              >
                <Bookmark size={21} className={state.saved ? 'fill-current' : ''} />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-white/80">
            <button
              type="button"
              onClick={goPrev}
              disabled={index === 0}
              className="flex min-h-10 items-center gap-1 rounded-full px-3 hover:bg-white/10 disabled:opacity-30"
            >
              <ChevronLeft size={16} /> Prev
            </button>
            {state.reaction && (
              <span className="emoji-font rounded-full bg-white/15 px-2.5 py-0.5 text-xs">
                {state.reaction} reacted
              </span>
            )}
            <button
              type="button"
              onClick={goNext}
              className="flex min-h-10 items-center gap-1 rounded-full px-3 hover:bg-white/10"
            >
              {index + 1 === stories.length ? 'Done' : 'Next'} <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function FeedCard({ item, state, quality, onToggleLike, onToggleSave, onSetReaction, onNext }) {
  const [burstKey, setBurstKey] = useState(0);
  const lastTapRef = useRef(0);

  const handleTap = useCallback(() => {
    const now = Date.now();
    if (now - lastTapRef.current < 260) {
      lastTapRef.current = 0;
      if (!state.liked) onToggleLike(item.name);
      setBurstKey((k) => k + 1);
    } else {
      lastTapRef.current = now;
    }
  }, [item.name, state.liked, onToggleLike]);

  return (
    <article className="feed-card-opt overflow-hidden rounded-2xl border border-ig-border bg-ig-surface">
      <header className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ig-surface-elevated text-ig-text-secondary">
            {item.kind === 'video' ? <Film size={15} /> : <ImageIcon size={15} />}
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-ig-text-primary">
              {formatCategory(item.category)}
            </p>
            <p className="truncate text-[11px] text-ig-text-tertiary">
              {fileLabel(item.name)}
            </p>
          </div>
        </div>
        {item.timestamp > 0 && (
          <span className="shrink-0 text-[11px] text-ig-text-tertiary">
            {formatFeedDate(item.timestamp)}
          </span>
        )}
      </header>

      <div className="relative bg-black" onClick={item.kind === 'image' ? handleTap : undefined}>
        <MediaUrl blob={item.blob} url={item.url} lowUrl={item.lowUrl} quality={quality}>
          {(url) => {
            if (!url) {
              return <div className="flex aspect-square items-center justify-center text-ig-text-tertiary">Loading…</div>;
            }
            if (item.kind === 'video') {
              return (
                <video
                  src={url}
                  controls
                  preload={quality === 'low' ? 'none' : 'metadata'}
                  playsInline
                  className="gpu-layer block max-h-[640px] w-full bg-black object-contain"
                />
              );
            }
            return (
              <img
                src={url}
                alt={fileLabel(item.name)}
                loading="lazy"
                decoding="async"
                fetchPriority={quality === 'low' ? 'low' : 'auto'}
                className="gpu-layer block max-h-[640px] w-full select-none object-contain"
              />
            );
          }}
        </MediaUrl>
        {burstKey > 0 && (
          <div key={burstKey} className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Heart size={80} className="animate-heart-burst fill-rose-500 text-rose-500 drop-shadow-lg" />
          </div>
        )}
      </div>

      {/* Action bar: Like, quick emoji reactions, Save, Next */}
      <div className="flex items-center justify-between gap-2 px-2 py-1.5">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onToggleLike(item.name)}
            className={`flex h-11 min-w-11 items-center justify-center rounded-full px-2 transition-transform active:scale-90 ${
              state.liked ? 'text-rose-500' : 'text-ig-text-primary hover:bg-ig-surface-hover'
            }`}
            aria-label={state.liked ? 'Unlike' : 'Like'}
            aria-pressed={Boolean(state.liked)}
          >
            <Heart size={21} className={state.liked ? 'fill-rose-500' : ''} />
          </button>
          {QUICK_EMOJIS.slice(0, 3).map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onSetReaction(item.name, emoji)}
              className={`emoji-font flex h-10 w-10 items-center justify-center rounded-full text-base transition-transform active:scale-90 ${
                state.reaction === emoji ? 'bg-ig-surface-hover scale-110' : 'hover:bg-ig-surface-hover/60'
              }`}
              aria-label={`React with ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          {onNext && (
            <button
              type="button"
              onClick={onNext}
              className="flex min-h-10 items-center gap-0.5 rounded-full px-2.5 text-xs text-ig-text-tertiary hover:bg-ig-surface-hover hover:text-ig-text-primary"
              aria-label="Next item"
            >
              Next <ChevronRight size={14} />
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleSave(item.name)}
            className={`flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-90 ${
              state.saved ? 'text-accent' : 'text-ig-text-primary hover:bg-ig-surface-hover'
            }`}
            aria-label={state.saved ? 'Unsave' : 'Save'}
            aria-pressed={Boolean(state.saved)}
          >
            <Bookmark size={20} className={state.saved ? 'fill-current' : ''} />
          </button>
        </div>
      </div>
    </article>
  );
}

/**
 * Instagram-style mobile-first Home / Reels feed built exclusively from
 * non-chat images and videos in the user's export (never chat attachments).
 */
export default function InstaFeed({ feedMedia, feedTotalCount, mode = 'home', onUpload }) {
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 0xffffffff));
  const [activeStoryIndex, setActiveStoryIndex] = useState(null);
  const [filter, setFilter] = useState('all'); // 'all' | 'liked' | 'saved'
  const [interactions, setInteractions] = useState(readInteractions);
  const cardRefs = useRef(new Map());
  const quality = useNetworkQuality();

  const updateInteraction = useCallback((key, patchFn) => {
    setInteractions((prev) => {
      const next = { ...prev, [key]: patchFn(prev[key] || {}) };
      writeInteractions(next);
      return next;
    });
  }, []);

  const toggleLike = useCallback((key) => {
    updateInteraction(key, (cur) => ({ ...cur, liked: !cur.liked }));
  }, [updateInteraction]);

  const toggleSave = useCallback((key) => {
    updateInteraction(key, (cur) => ({ ...cur, saved: !cur.saved }));
  }, [updateInteraction]);

  const setReaction = useCallback((key, emoji) => {
    updateInteraction(key, (cur) => ({ ...cur, reaction: cur.reaction === emoji ? '' : emoji }));
  }, [updateInteraction]);

  const { stories, posts } = useMemo(() => {
    if (!feedMedia || feedMedia.length === 0) return { stories: [], posts: [] };
    const shuffled = seededShuffle(feedMedia, seed);
    const storyCount = shuffled.length >= 10
      ? Math.max(1, Math.round(shuffled.length * 0.1))
      : 1;
    const pickedStories = shuffled.slice(0, storyCount);
    const remaining = shuffled.slice(storyCount);
    return {
      stories: pickedStories,
      posts: remaining.length > 0 ? remaining : shuffled,
    };
  }, [feedMedia, seed]);

  const visiblePosts = useMemo(() => {
    const base = mode === 'reels'
      ? feedMedia.filter((item) => item.kind === 'video')
      : posts;
    if (filter === 'liked') return base.filter((item) => interactions[item.name]?.liked);
    if (filter === 'saved') return base.filter((item) => interactions[item.name]?.saved);
    return base;
  }, [mode, feedMedia, posts, filter, interactions]);

  const handleShuffle = useCallback(() => {
    setSeed((prev) => (prev + 2654435761) >>> 0);
  }, []);

  const scrollToPost = useCallback((nextIdx) => {
    const target = visiblePosts[nextIdx];
    const el = target ? cardRefs.current.get(target.id) : null;
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [visiblePosts]);

  if (!feedMedia || feedMedia.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-ig-border text-ig-text-tertiary">
          {mode === 'reels' ? <Film size={28} /> : <ImageIcon size={28} />}
        </div>
        <h2 className="text-lg font-semibold text-ig-text-primary">
          {mode === 'reels' ? 'No non-chat videos found' : 'No non-chat media loaded'}
        </h2>
        <p className="mt-1.5 max-w-sm text-sm text-ig-text-secondary">
          Upload a full Instagram export .zip (or a compiled .json bundle with feed media) to populate Home stories, posts, and reels from everything outside your chats.
        </p>
        <button
          type="button"
          onClick={onUpload}
          className="mt-5 flex min-h-12 items-center gap-2 rounded-xl bg-accent-solid px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          id="btn-feed-upload"
        >
          <Upload size={16} />
          Upload export .zip
        </button>
      </div>
    );
  }

  return (
    <div className="gpu-scroll flex-1 overflow-y-auto overscroll-contain bg-ig-bg">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-2.5 py-3 pb-24 sm:gap-5 sm:px-4 md:pb-8">
        {/* Header bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-ig-text-primary">
              {mode === 'reels' ? 'Reels' : 'Home'}
            </h1>
            <p className="text-xs text-ig-text-tertiary">
              {mode === 'reels'
                ? `${visiblePosts.length} non-chat videos`
                : `${feedMedia.length} non-chat items${feedTotalCount > feedMedia.length ? ` (sampled from ${feedTotalCount})` : ''} · ${stories.length} stories · ${posts.length} feed`}
            </p>
          </div>
          {mode !== 'reels' && (
            <button
              type="button"
              onClick={handleShuffle}
              className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-ig-border bg-ig-surface px-3.5 py-2 text-xs font-medium text-ig-text-primary hover:bg-ig-surface-hover"
              id="btn-shuffle-feed"
            >
              <Shuffle size={14} />
              Shuffle
            </button>
          )}
        </div>

        {/* Stories strip (~10% random selection) */}
        {mode === 'home' && stories.length > 0 && (
          <section aria-label="Stories" className="gpu-scroll flex gap-3 overflow-x-auto pb-1 scrollbar-none">
            {stories.map((item, i) => {
              const liked = Boolean(interactions[item.name]?.liked);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveStoryIndex(i)}
                  className="flex w-[76px] shrink-0 flex-col items-center gap-1.5 text-center"
                >
                  <div className="relative h-[72px] w-[72px] rounded-full ig-gradient p-[2.5px]">
                    <div className="h-full w-full overflow-hidden rounded-full border-2 border-ig-bg bg-ig-surface">
                      <MediaUrl blob={item.blob} url={item.url} lowUrl={item.lowUrl} quality={quality}>
                        {(url) => {
                          if (!url) return null;
                          if (item.kind === 'video') {
                            return <video src={url} muted playsInline preload="none" className="h-full w-full object-cover" />;
                          }
                          return <img src={url} alt={fileLabel(item.name)} loading="lazy" decoding="async" className="h-full w-full object-cover" />;
                        }}
                      </MediaUrl>
                    </div>
                    {liked && (
                      <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-ig-bg">
                        <Heart size={12} className="fill-rose-500 text-rose-500" />
                      </span>
                    )}
                  </div>
                  <span className="w-full truncate text-[11px] text-ig-text-secondary">
                    {formatCategory(item.category)}
                  </span>
                </button>
              );
            })}
          </section>
        )}

        {/* Filter pills */}
        <div className="flex items-center gap-2">
          {[['all', 'All'], ['liked', 'Liked'], ['saved', 'Saved']].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-9 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                filter === key
                  ? 'bg-accent-solid text-white'
                  : 'border border-ig-border bg-ig-surface text-ig-text-secondary hover:text-ig-text-primary'
              }`}
              aria-pressed={filter === key}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Posts / Reels feed */}
        {visiblePosts.length === 0 ? (
          <div className="rounded-2xl border border-ig-border bg-ig-surface p-8 text-center text-sm text-ig-text-tertiary">
            {filter === 'all'
              ? 'No non-chat videos were found in this export.'
              : `No ${filter} items yet. Tap the heart or bookmark on any post or story.`}
          </div>
        ) : (
          <div className="flex flex-col gap-4 sm:gap-5">
            {visiblePosts.map((item, idx) => (
              <div
                key={item.id}
                ref={(el) => {
                  if (el) cardRefs.current.set(item.id, el);
                  else cardRefs.current.delete(item.id);
                }}
              >
                <FeedCard
                  item={item}
                  state={interactions[item.name] || {}}
                  quality={quality}
                  onToggleLike={toggleLike}
                  onToggleSave={toggleSave}
                  onSetReaction={setReaction}
                  onNext={idx + 1 < visiblePosts.length ? () => scrollToPost(idx + 1) : null}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {activeStoryIndex !== null && (
        <StoryViewer
          stories={stories}
          startIndex={activeStoryIndex}
          interactions={interactions}
          onToggleLike={toggleLike}
          onToggleSave={toggleSave}
          onSetReaction={setReaction}
          onClose={() => setActiveStoryIndex(null)}
        />
      )}
    </div>
  );
}
