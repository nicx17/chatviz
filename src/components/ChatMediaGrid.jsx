import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  ArrowLeft,
  Image as ImageIcon,
  Film,
  Mic,
  Sticker as StickerIcon,
  ExternalLink,
  X,
  ChevronLeft,
  ChevronRight,
  Download,
  Users,
  Calendar,
  MessageSquare,
  ChevronDown,
  Clock,
  ArrowRightLeft,
} from 'lucide-react';
import MathiAiRing from './MathiAiRing.jsx';
import { useMediaUrl } from '../hooks/useMediaUrl.js';
import { useNetworkQuality } from '../utils/networkQuality.js';
import { avatarGradientFor, avatarInitial } from '../utils/avatar.js';
import { formatShortDate } from '../utils/layout.js';

function safeHref(link) {
  try {
    const parsed = new URL(link);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function getStickerUri(sticker) {
  if (!sticker) return null;
  if (typeof sticker === 'string') return sticker;
  return sticker.uri || null;
}

function formatDateTime(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function fileLeaf(uri) {
  const parts = (uri || '').split('/');
  return parts[parts.length - 1] || 'media';
}

function GridCell({ item, onSelect }) {
  const quality = useNetworkQuality();
  const url = useMediaUrl(item.uri, quality);

  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className="group relative aspect-square w-full overflow-hidden bg-ig-surface focus:outline-none focus:ring-2 focus:ring-inset focus:ring-accent"
      aria-label={`${item.kind} from ${item.sender || 'chat'}`}
    >
      {url && item.kind === 'video' && (
        <video
          src={url}
          muted
          playsInline
          preload="metadata"
          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
        />
      )}
      {url && item.kind !== 'video' && (
        <img
          src={url}
          alt={item.caption || ''}
          loading="lazy"
          decoding="async"
          className={`h-full w-full transition-transform duration-200 group-hover:scale-105 ${
            item.kind === 'sticker' ? 'object-contain p-2' : 'object-cover'
          }`}
        />
      )}
      {!url && (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-ig-text-tertiary">
          {item.kind === 'video' && <Film size={22} />}
          {item.kind === 'sticker' && <StickerIcon size={22} />}
          {item.kind === 'photo' && <ImageIcon size={22} />}
          <span className="px-1 text-[10px] opacity-75">
            {item.kind === 'video' ? 'Video' : 'Loading'}
          </span>
        </div>
      )}

      {item.kind === 'video' && (
        <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm">
          <Film size={12} aria-hidden="true" />
        </span>
      )}
      {item.kind === 'sticker' && (
        <span className="absolute bottom-1 right-1 rounded bg-black/50 px-1.5 py-0.5 text-[9px] font-medium text-white">
          Sticker
        </span>
      )}
    </button>
  );
}

function AudioRow({ item }) {
  const quality = useNetworkQuality();
  const url = useMediaUrl(item.uri, quality);

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-ig-border bg-ig-surface px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
            <Mic size={15} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-ig-text-primary">
              {item.sender || 'Unknown'}
            </p>
            <p className="truncate text-[11px] text-ig-text-tertiary">
              {formatDateTime(item.timestamp)}
            </p>
          </div>
        </div>
        {url && (
          <a
            href={url}
            download={fileLeaf(item.uri)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ig-text-secondary hover:bg-ig-surface-hover hover:text-ig-text-primary"
            aria-label="Download audio"
          >
            <Download size={15} />
          </a>
        )}
      </div>
      {url ? (
        <audio src={url} controls preload="metadata" className="h-9 w-full" />
      ) : (
        <p className="text-xs text-ig-text-tertiary">Voice note file is not loaded yet.</p>
      )}
    </div>
  );
}

function MediaLightbox({ items, startIndex, onClose }) {
  const [index, setIndex] = useState(startIndex);
  const touchStartX = useRef(null);
  const quality = useNetworkQuality();
  const item = items[index] || null;
  const url = useMediaUrl(item?.uri || null, quality);

  const goPrev = useCallback(() => {
    setIndex((prev) => (prev > 0 ? prev - 1 : items.length - 1));
  }, [items.length]);

  const goNext = useCallback(() => {
    setIndex((prev) => (prev < items.length - 1 ? prev + 1 : 0));
  }, [items.length]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, goPrev, goNext]);

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Media viewer"
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const start = touchStartX.current;
        const end = e.changedTouches[0]?.clientX;
        touchStartX.current = null;
        if (start === null || typeof end !== 'number') return;
        const dx = end - start;
        if (dx > 50) goPrev();
        else if (dx < -50) goNext();
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{item.sender || 'Media'}</p>
          <p className="truncate text-[11px] text-white/65">
            {formatDateTime(item.timestamp)} · {index + 1} / {items.length}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {url && (
            <a
              href={url}
              download={fileLeaf(item.uri)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
              aria-label="Download media"
            >
              <Download size={18} />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label="Close viewer"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
        {items.length > 1 && (
          <button
            type="button"
            onClick={goPrev}
            className="absolute left-2 z-10 hidden h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/75 sm:flex"
            aria-label="Previous media"
          >
            <ChevronLeft size={24} />
          </button>
        )}

        {url && item.kind === 'video' && (
          <video
            key={item.id}
            src={url}
            controls
            autoPlay
            playsInline
            className="max-h-full max-w-full rounded-lg bg-black"
          />
        )}
        {url && item.kind !== 'video' && (
          <img
            key={item.id}
            src={url}
            alt={item.caption || ''}
            className="max-h-full max-w-full object-contain"
          />
        )}
        {!url && (
          <div className="flex flex-col items-center gap-2 text-white/60">
            {item.kind === 'video' ? <Film size={40} /> : <ImageIcon size={40} />}
            <span className="text-sm">Media file not loaded yet</span>
          </div>
        )}

        {items.length > 1 && (
          <button
            type="button"
            onClick={goNext}
            className="absolute right-2 z-10 hidden h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/75 sm:flex"
            aria-label="Next media"
          >
            <ChevronRight size={24} />
          </button>
        )}
      </div>

      {item.caption && (
        <div className="shrink-0 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-xs text-white/85">
          {item.caption}
        </div>
      )}
    </div>
  );
}

/**
 * Chat Info & Google Photos-style 3-column media grid strictly scoped to a
 * single chat's messages.
 */
export default function ChatMediaGrid({
  meta,
  messages,
  onBack,
  onOpenAi,
  onSetYou,
  showTimestamps,
  onToggleTimestamps,
  invertedView,
  onToggleInverted,
  initialSection = 'media',
}) {
  const [section, setSection] = useState(initialSection); // 'media' | 'info'
  const [filter, setFilter] = useState('all'); // 'all' | 'photo' | 'video' | 'audio' | 'sticker' | 'link'
  const [lightboxItem, setLightboxItem] = useState(null);

  const items = useMemo(() => {
    const visual = [];
    const audio = [];
    const links = [];
    let seq = 0;

    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (!m || m.type === 'System' || m.type === 'Reaction') continue;
      const base = {
        sender: m.sender || '',
        timestamp: m.timestamp || 0,
        caption: (m.content || '').trim(),
      };

      if (Array.isArray(m.photos)) {
        for (const p of m.photos) {
          if (!p?.uri) continue;
          seq += 1;
          visual.push({ ...base, id: `p-${seq}`, kind: 'photo', uri: p.uri });
        }
      }
      if (Array.isArray(m.videos)) {
        for (const v of m.videos) {
          if (!v?.uri) continue;
          seq += 1;
          visual.push({ ...base, id: `v-${seq}`, kind: 'video', uri: v.uri });
        }
      }
      const stickerUri = getStickerUri(m.sticker);
      if (stickerUri) {
        seq += 1;
        visual.push({ ...base, id: `s-${seq}`, kind: 'sticker', uri: stickerUri });
      }
      if (Array.isArray(m.audioFiles)) {
        for (const a of m.audioFiles) {
          if (!a?.uri) continue;
          seq += 1;
          audio.push({ ...base, id: `a-${seq}`, kind: 'audio', uri: a.uri });
        }
      }
      if (m.share?.link) {
        seq += 1;
        links.push({
          ...base,
          id: `l-${seq}`,
          kind: 'link',
          link: m.share.link,
          text: m.share.text || m.share.shareText || m.share.link,
        });
      }
    }

    return {
      visual,
      photos: visual.filter((x) => x.kind === 'photo'),
      videos: visual.filter((x) => x.kind === 'video'),
      stickers: visual.filter((x) => x.kind === 'sticker'),
      audio,
      links,
    };
  }, [messages]);

  const totalMediaCount = items.visual.length + items.audio.length + items.links.length;
  const youKnown = meta.participants.includes(meta.you);

  let shownVisual = items.visual;
  if (filter === 'photo') shownVisual = items.photos;
  else if (filter === 'video') shownVisual = items.videos;
  else if (filter === 'sticker') shownVisual = items.stickers;
  else if (filter === 'audio' || filter === 'link') shownVisual = [];

  const showAudio = filter === 'all' || filter === 'audio';
  const showLinks = filter === 'link';

  const lightboxIndex = lightboxItem
    ? shownVisual.findIndex((x) => x.id === lightboxItem.id)
    : -1;

  const filterTabs = [
    { id: 'all', label: 'All', count: items.visual.length + items.audio.length },
    { id: 'photo', label: 'Photos', count: items.photos.length },
    { id: 'video', label: 'Videos', count: items.videos.length },
    { id: 'audio', label: 'Audio', count: items.audio.length },
    { id: 'sticker', label: 'Stickers', count: items.stickers.length },
    { id: 'link', label: 'Links', count: items.links.length },
  ].filter((t) => t.id === 'all' || t.count > 0);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-ig-bg text-ig-text-primary">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-ig-border px-2.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ig-text-primary hover:bg-ig-surface-hover"
            aria-label="Back to chat"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-ig-text-primary">{meta.title}</h2>
            <p className="truncate text-[11px] text-ig-text-tertiary">
              {totalMediaCount.toLocaleString()} {totalMediaCount === 1 ? 'item' : 'items'} in this chat
            </p>
          </div>
        </div>

        {onOpenAi && (
          <button
            type="button"
            onClick={onOpenAi}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-ig-border bg-ig-surface px-3 text-xs font-semibold text-ig-text-primary transition-colors hover:border-accent hover:bg-ig-surface-hover"
            aria-label="Open Mathi AI for this chat"
          >
            <MathiAiRing size={16} />
            <span>Mathi AI</span>
          </button>
        )}
      </header>

      {/* Profile summary + Media / Info segmented toggle */}
      <div className="shrink-0 border-b border-ig-border px-4 pb-3 pt-4">
        <div className="flex items-center gap-3.5">
          <div className={`emoji-font flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-xl font-bold text-white ${avatarGradientFor(meta.title)}`}>
            {avatarInitial(meta.title)}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-bold text-ig-text-primary">{meta.title}</h3>
            <p className="mt-0.5 text-xs text-ig-text-secondary">
              {meta.messageCount.toLocaleString()} messages · {items.photos.length} photos · {items.videos.length} videos
            </p>
          </div>
        </div>

        <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-xl bg-ig-surface p-1">
          <button
            type="button"
            onClick={() => setSection('media')}
            className={`min-h-9 rounded-lg text-xs font-semibold transition-colors ${
              section === 'media'
                ? 'bg-ig-bg text-ig-text-primary shadow-sm'
                : 'text-ig-text-secondary hover:text-ig-text-primary'
            }`}
          >
            Media ({items.visual.length + items.audio.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('info')}
            className={`min-h-9 rounded-lg text-xs font-semibold transition-colors ${
              section === 'info'
                ? 'bg-ig-bg text-ig-text-primary shadow-sm'
                : 'text-ig-text-secondary hover:text-ig-text-primary'
            }`}
          >
            Chat Info
          </button>
        </div>
      </div>

      {section === 'info' ? (
        <div className="gpu-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          <div className="mx-auto flex max-w-lg flex-col gap-3">
            <div className="rounded-2xl border border-ig-border bg-ig-surface p-4">
              <h4 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ig-text-secondary">
                <MessageSquare size={14} className="text-accent" />
                Chat details
              </h4>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-[11px] text-ig-text-tertiary">Messages</p>
                  <p className="font-semibold text-ig-text-primary">{meta.messageCount.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-[11px] text-ig-text-tertiary">Photos & Videos</p>
                  <p className="font-semibold text-ig-text-primary">
                    {(items.photos.length + items.videos.length).toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-ig-text-tertiary">Voice notes</p>
                  <p className="font-semibold text-ig-text-primary">{items.audio.length.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-[11px] text-ig-text-tertiary">Shared links</p>
                  <p className="font-semibold text-ig-text-primary">{items.links.length.toLocaleString()}</p>
                </div>
              </div>
              {meta.firstTs && meta.lastTs && (
                <p className="mt-3 flex items-center gap-1.5 border-t border-ig-border pt-3 text-xs text-ig-text-secondary">
                  <Calendar size={13} className="text-ig-text-tertiary" />
                  {formatShortDate(meta.firstTs)} — {formatShortDate(meta.lastTs)}
                </p>
              )}
            </div>

            {meta.participants.length > 0 && (
              <div className="rounded-2xl border border-ig-border bg-ig-surface p-4">
                <h4 className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ig-text-secondary">
                  <Users size={14} className="text-accent" />
                  Participants ({meta.participants.length})
                </h4>
                <ul className="flex flex-col gap-2">
                  {meta.participants.map((person) => (
                    <li key={person} className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className={`emoji-font flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ${avatarGradientFor(person)}`}>
                          {avatarInitial(person)}
                        </span>
                        <span className="truncate text-sm text-ig-text-primary">{person}</span>
                      </div>
                      {person === meta.you && (
                        <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
                          You
                        </span>
                      )}
                    </li>
                  ))}
                </ul>

                {meta.participants.length > 1 && onSetYou && (
                  <label className="relative mt-3 flex min-h-10 w-full cursor-pointer items-center justify-between rounded-xl border border-ig-border bg-ig-bg px-3 text-xs text-ig-text-primary">
                    <span>
                      Perspective: <strong>{youKnown ? meta.you : 'Select yourself'}</strong>
                    </span>
                    <ChevronDown size={14} className="text-ig-text-tertiary" />
                    <select
                      value={youKnown ? meta.you : ''}
                      onChange={(e) => onSetYou(e.target.value)}
                      className="absolute inset-0 h-full w-full cursor-pointer appearance-none text-base opacity-0"
                      aria-label="Which participant are you?"
                    >
                      {!youKnown && <option value="">—</option>}
                      {meta.participants.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}

            <div className="rounded-2xl border border-ig-border bg-ig-surface p-2">
              {onToggleTimestamps && (
                <button
                  type="button"
                  onClick={onToggleTimestamps}
                  className="flex min-h-11 w-full items-center justify-between rounded-xl px-3 text-sm text-ig-text-primary hover:bg-ig-surface-hover"
                >
                  <span className="flex items-center gap-2.5">
                    <Clock size={16} className="text-ig-text-secondary" />
                    Show timestamps
                  </span>
                  <span className={`text-xs font-semibold ${showTimestamps ? 'text-accent' : 'text-ig-text-tertiary'}`}>
                    {showTimestamps ? 'On' : 'Off'}
                  </span>
                </button>
              )}
              {onToggleInverted && (
                <button
                  type="button"
                  onClick={onToggleInverted}
                  className="flex min-h-11 w-full items-center justify-between rounded-xl px-3 text-sm text-ig-text-primary hover:bg-ig-surface-hover"
                >
                  <span className="flex items-center gap-2.5">
                    <ArrowRightLeft size={16} className="text-ig-text-secondary" />
                    Swap bubble sides
                  </span>
                  <span className={`text-xs font-semibold ${invertedView ? 'text-accent' : 'text-ig-text-tertiary'}`}>
                    {invertedView ? 'On' : 'Off'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {filterTabs.length > 1 && (
            <div className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-ig-border px-3 py-2">
              {filterTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilter(t.id)}
                  className={`flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-medium transition-colors ${
                    filter === t.id
                      ? 'bg-ig-text-primary text-ig-bg'
                      : 'border border-ig-border bg-ig-surface text-ig-text-secondary hover:text-ig-text-primary'
                  }`}
                >
                  <span>{t.label}</span>
                  <span className="opacity-70">{t.count}</span>
                </button>
              ))}
            </div>
          )}

          <div className="gpu-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]">
            {totalMediaCount === 0 && (
              <div className="flex flex-col items-center justify-center gap-2 p-10 text-center text-ig-text-tertiary">
                <ImageIcon size={32} />
                <p className="text-sm font-medium text-ig-text-primary">No media in this chat</p>
                <p className="max-w-xs text-xs">
                  Photos, videos, stickers, voice notes, and shared links from this conversation appear here.
                </p>
              </div>
            )}

            {shownVisual.length > 0 && (
              <div className="grid grid-cols-3 gap-0.5 bg-ig-bg sm:gap-1" aria-label="Chat media grid">
                {shownVisual.map((item) => (
                  <GridCell key={item.id} item={item} onSelect={setLightboxItem} />
                ))}
              </div>
            )}

            {showAudio && items.audio.length > 0 && (
              <div className="flex flex-col gap-2 p-3">
                {filter === 'all' && shownVisual.length > 0 && (
                  <h4 className="px-1 pt-2 text-xs font-semibold uppercase tracking-wide text-ig-text-secondary">
                    Voice notes ({items.audio.length})
                  </h4>
                )}
                {items.audio.map((item) => (
                  <AudioRow key={item.id} item={item} />
                ))}
              </div>
            )}

            {showLinks && items.links.length > 0 && (
              <div className="flex flex-col gap-2 p-3">
                {items.links.map((item) => {
                  const href = safeHref(item.link);
                  return (
                    <div
                      key={item.id}
                      className="flex items-start gap-3 rounded-2xl border border-ig-border bg-ig-surface px-3.5 py-3"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
                        <ExternalLink size={15} />
                      </span>
                      <div className="min-w-0 flex-1">
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="line-clamp-2 text-sm font-medium text-ig-text-primary hover:text-accent hover:underline"
                          >
                            {item.text}
                          </a>
                        ) : (
                          <p className="line-clamp-2 text-sm text-ig-text-primary">{item.text}</p>
                        )}
                        <p className="mt-0.5 truncate text-[11px] text-ig-text-tertiary">
                          {item.sender} · {formatDateTime(item.timestamp)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {lightboxItem && lightboxIndex >= 0 && (
        <MediaLightbox
          items={shownVisual}
          startIndex={lightboxIndex}
          onClose={() => setLightboxItem(null)}
        />
      )}
    </div>
  );
}
