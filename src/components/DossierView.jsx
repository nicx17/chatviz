import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  Sparkles,
  Heart,
  Flame,
  ShieldAlert,
  MessageSquareText,
  Search,
  Sun,
  Moon,
  Lock,
  Unlock,
  Languages,
  Filter,
  ArrowRight,
  ArrowUpRight,
  UserCheck,
  Users,
  ChevronDown,
  X,
  KeyRound,
  Bike,
  CameraOff,
  Drama,
} from 'lucide-react';
import FloatingSwitchPill from './FloatingSwitchPill.jsx';
import {
  DOSSIER_TABS,
  DOSSIER_CAST,
  DATING_EVENTS,
  BEEF_CASES,
  SUS_FILES,
  CHAT_RECEIPTS,
} from '../data/dossierData.js';

const PAYWALL_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const THEME_KEY = 'rf_theme';

const ICON_MAP = {
  sparkles: Sparkles,
  heart: Heart,
  flame: Flame,
  'shield-alert': ShieldAlert,
  'message-square-text': MessageSquareText,
  'key-round': KeyRound,
  'venetian-mask': Drama,
  bike: Bike,
  'camera-off': CameraOff,
};

function readDossierDarkPref() {
  try {
    return window.localStorage.getItem(THEME_KEY) !== 'light';
  } catch {
    return true;
  }
}

function parsePercentFromText(text) {
  if (!text) return null;
  const m = String(text).match(/(\d{1,3})\s*%/);
  if (!m) return null;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
}

function QuoteBubble({ quote, showTranslations, isDark }) {
  const isRight = quote.side === 'right';
  const leftBubble = isDark
    ? 'bg-[#1f1f2b] text-slate-100 border border-white/5'
    : 'bg-slate-100 text-slate-800 border border-slate-200/80';
  let translationClass = 'border-white/20 text-violet-100';
  if (!isRight) {
    translationClass = isDark ? 'border-white/10 text-slate-400' : 'border-slate-200 text-slate-500';
  }

  return (
    <div className={`flex flex-col ${isRight ? 'items-end' : 'items-start'}`}>
      <span className={`mb-1 px-1 text-[11px] font-semibold ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
        {quote.sender}
      </span>
      <div
        className={`max-w-[94%] px-3.5 py-2.5 text-[13.5px] leading-relaxed sm:max-w-[85%] sm:text-xs ${
          isRight
            ? 'rounded-[18px_18px_4px_18px] bg-gradient-to-br from-indigo-500 to-violet-500 text-white shadow-sm shadow-violet-600/15'
            : `rounded-[18px_18px_18px_4px] ${leftBubble}`
        }`}
      >
        <div>“{quote.raw}”</div>
        {showTranslations && quote.en && (
          <div className={`mt-1.5 border-t pt-1.5 text-xs italic sm:text-[11px] ${translationClass}`}>
            EN: {quote.en}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Native React port of the uploaded Interactive Dossier HTML (100% CSP-safe,
 * zero external CDN scripts) with a hovering "See full chats" pill that shows
 * live loading progress while the full export loads in the background.
 */
export default function DossierView({
  autoLoadPhase = 'idle',
  autoLoadStatus = null,
  bgProgress = null,
  chatCount = 0,
  onSeeFullChats,
}) {
  const [isDark, setIsDark] = useState(readDossierDarkPref);
  const [activeTab, setActiveTab] = useState('brief');
  const [showTranslations, setShowTranslations] = useState(true);
  const [datingFilter, setDatingFilter] = useState('All');
  const [beefFilter, setBeefFilter] = useState('All');
  const [chatTagFilter, setChatTagFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [expandedDating, setExpandedDating] = useState(() => new Set(['arc-meenu-script', 'arc-flirting']));
  const [expandedBeef, setExpandedBeef] = useState(() => new Set(['beef-adarsh']));
  const [expandedChats, setExpandedChats] = useState(() => new Set(['chat-sreelu']));
  const [allChatsExpanded, setAllChatsExpanded] = useState(false);
  const [scrollPct, setScrollPct] = useState(0);
  const [flashId, setFlashId] = useState(null);

  const scrollContainerRef = useRef(null);
  const mobileSearchInputRef = useRef(null);

  useEffect(() => {
    if (mobileSearchOpen) {
      const id = setTimeout(() => mobileSearchInputRef.current?.focus(), 40);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [mobileSearchOpen]);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(THEME_KEY, next ? 'dark' : 'light');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleScroll = useCallback((e) => {
    const el = e.currentTarget;
    const max = el.scrollHeight - el.clientHeight;
    setScrollPct(max > 0 ? Math.min(100, (el.scrollTop / max) * 100) : 0);
  }, []);

  const switchTab = useCallback((tabId) => {
    setSearchQuery('');
    setActiveTab(tabId);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const jumpTo = useCallback((tabId, targetId) => {
    setSearchQuery('');
    setActiveTab(tabId);
    if (tabId === 'dating') {
      setDatingFilter('All');
      setExpandedDating((prev) => new Set(prev).add(targetId));
    } else if (tabId === 'beef') {
      setBeefFilter('All');
      setExpandedBeef((prev) => new Set(prev).add(targetId));
    } else if (tabId === 'chats') {
      setChatTagFilter('All');
      setExpandedChats((prev) => new Set(prev).add(targetId));
    }
    setTimeout(() => {
      const target = document.getElementById(`dossier-${targetId}`);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setFlashId(targetId);
        setTimeout(() => setFlashId((cur) => (cur === targetId ? null : cur)), 2000);
      }
    }, 60);
  }, []);

  const toggleSet = (setter, id) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const searchHits = useMemo(() => {
    if (!trimmedQuery) return [];
    const hits = [];

    for (const ev of DATING_EVENTS) {
      const hay = `${ev.arc} ${ev.title} ${ev.summary} ${ev.chat} ${ev.quotes.map((x) => `${x.raw} ${x.en}`).join(' ')}`.toLowerCase();
      if (hay.includes(trimmedQuery)) {
        hits.push({ section: 'Dating & Flirting', tab: 'dating', id: ev.id, title: ev.title, date: ev.date, summary: ev.summary, quote: ev.quotes[0] });
      }
    }
    for (const c of BEEF_CASES) {
      const hay = `${c.tag} ${c.title} ${c.hook} ${c.chats} ${c.quotes.map((x) => `${x.raw} ${x.en}`).join(' ')}`.toLowerCase();
      if (hay.includes(trimmedQuery)) {
        hits.push({ section: 'Conflicts & Beef', tab: 'beef', id: c.id, title: c.title, date: c.date, summary: c.hook, quote: c.quotes[0] });
      }
    }
    for (const s of SUS_FILES) {
      const hay = `${s.badge} ${s.title} ${s.summary} ${(s.pills || []).join(' ')} ${s.quotes.map((x) => `${x.raw} ${x.en}`).join(' ')}`.toLowerCase();
      if (hay.includes(trimmedQuery)) {
        hits.push({ section: 'Secrets & Sus', tab: 'sus', id: s.id, title: s.title, date: s.date, summary: s.summary, quote: s.quotes[0] });
      }
    }
    for (const ch of CHAT_RECEIPTS) {
      const hay = `${ch.name} ${ch.preview} ${ch.items.map((x) => `${x.title} ${x.raw} ${x.en}`).join(' ')}`.toLowerCase();
      if (hay.includes(trimmedQuery)) {
        hits.push({ section: 'Chat Receipts', tab: 'chats', id: ch.id, title: ch.name, date: `${ch.items.length} receipts`, summary: ch.preview, quote: { sender: ch.name, side: 'left', raw: ch.items[0].raw, en: ch.items[0].en } });
      }
    }
    return hits;
  }, [trimmedQuery]);

  // Compute live loading state for the hovering "See full chats" pill
  const isInitialLoading = autoLoadPhase === 'loading';
  const isLoadError = autoLoadPhase === 'error';
  const isBgLoading = !isInitialLoading && Boolean(bgProgress);
  const rawPct = autoLoadStatus?.percent > 0
    ? Math.min(99, Math.round(autoLoadStatus.percent))
    : parsePercentFromText(bgProgress || autoLoadStatus?.label);

  let pillStatusText = null;
  if (isInitialLoading) {
    pillStatusText = rawPct !== null ? `${rawPct}%` : 'Loading…';
  } else if (isLoadError) {
    pillStatusText = 'Retry';
  } else if (isBgLoading) {
    pillStatusText = rawPct !== null ? `Media ${rawPct}%` : 'Syncing…';
  } else if (chatCount > 0) {
    pillStatusText = `${chatCount}`;
  }

  const activeTabObj = DOSSIER_TABS.find((t) => t.id === activeTab);

  // Scoped theme classes so the dossier's own toggle works cleanly regardless of app theme
  const shellBg = isDark ? 'bg-[#09090d] text-slate-100' : 'bg-slate-50 text-slate-900';
  const headerBg = isDark ? 'bg-[#09090d]/90 border-white/10' : 'bg-white/90 border-slate-200/80';
  const sidebarBg = isDark ? 'bg-[#111118]/95 border-white/10' : 'bg-white/95 border-slate-200';
  const cardBg = isDark ? 'bg-[#111118] border-white/10' : 'bg-white border-slate-200';
  const subSurface = isDark ? 'bg-[#171720] border-white/10' : 'bg-slate-100 border-slate-200';
  const divider = isDark ? 'border-white/5' : 'border-slate-100';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const subtleBg = isDark ? 'bg-[#09090d]/50 border-white/5' : 'bg-slate-50/70 border-slate-100';
  const chipInactive = isDark ? 'bg-[#111118] text-slate-300 border-white/10' : 'bg-white text-slate-600 border-slate-200';
  const iconBtnBg = isDark ? 'bg-white/5 text-slate-300 hover:text-white' : 'bg-slate-100/80 text-slate-600 hover:text-slate-900';

  const datingList = datingFilter === 'All' ? DATING_EVENTS : DATING_EVENTS.filter((e) => e.arc === datingFilter);
  const beefList = beefFilter === 'All' ? BEEF_CASES : BEEF_CASES.filter((c) => c.tag === beefFilter);
  const chatsList = chatTagFilter === 'All' ? CHAT_RECEIPTS : CHAT_RECEIPTS.filter((c) => c.tags.includes(chatTagFilter));

  const dotColors = {
    violet: 'bg-violet-500 ring-violet-500/25',
    fuchsia: 'bg-fuchsia-500 ring-fuchsia-500/25',
    rose: 'bg-rose-500 ring-rose-500/25',
    sky: 'bg-sky-500 ring-sky-500/25',
  };
  const badgeColors = {
    violet: isDark ? 'bg-violet-500/15 text-violet-300' : 'bg-violet-500/15 text-violet-600',
    fuchsia: isDark ? 'bg-fuchsia-500/15 text-fuchsia-300' : 'bg-fuchsia-500/15 text-fuchsia-600',
    rose: isDark ? 'bg-rose-500/15 text-rose-300' : 'bg-rose-500/15 text-rose-600',
    sky: isDark ? 'bg-sky-500/15 text-sky-300' : 'bg-sky-500/15 text-sky-600',
  };
  const susAccentMap = {
    amber: isDark ? 'bg-amber-500/15 text-amber-400 border-amber-500/20' : 'bg-amber-500/15 text-amber-600 border-amber-500/20',
    violet: isDark ? 'bg-violet-500/15 text-violet-400 border-violet-500/20' : 'bg-violet-500/15 text-violet-600 border-violet-500/20',
    rose: isDark ? 'bg-rose-500/15 text-rose-400 border-rose-500/20' : 'bg-rose-500/15 text-rose-600 border-rose-500/20',
    sky: isDark ? 'bg-sky-500/15 text-sky-400 border-sky-500/20' : 'bg-sky-500/15 text-sky-600 border-sky-500/20',
  };
  const chatTagColors = {
    Dating: isDark ? 'bg-rose-500/15 text-rose-400' : 'bg-rose-500/15 text-rose-600',
    Beef: isDark ? 'bg-amber-500/15 text-amber-400' : 'bg-amber-500/15 text-amber-600',
    Sus: isDark ? 'bg-red-500/15 text-red-400' : 'bg-red-500/15 text-red-600',
  };

  return (
    <div
      ref={scrollContainerRef}
      onScroll={handleScroll}
      className={`h-full w-full overflow-x-hidden overflow-y-auto antialiased selection:bg-violet-500/30 ${shellBg}`}
    >
      {/* Top Reading Progress Bar */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] bg-transparent">
        <div
          className="h-full bg-gradient-to-r from-violet-500 via-rose-500 to-amber-500 transition-[width] duration-100"
          style={{ width: `${scrollPct}%` }}
        />
      </div>

      {/* Mobile Top Header */}
      <header className={`sticky top-0 z-40 border-b backdrop-blur-xl lg:hidden ${headerBg}`}>
        <div className="flex h-14 items-center justify-between gap-2 px-3.5">
          <button
            type="button"
            onClick={() => switchTab('brief')}
            className="flex min-h-[44px] min-w-0 items-center gap-2.5 text-left"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-rose-500 text-sm font-extrabold text-white shadow-md shadow-violet-500/20">
              ✘
            </span>
            <div className="min-w-0">
              <div className="truncate text-xs font-extrabold uppercase leading-none tracking-wider">Rishikesh Files</div>
              <div className={`mt-0.5 truncate text-[11px] font-medium ${muted}`}>
                {trimmedQuery ? `Search: “${searchQuery}”` : (activeTabObj?.fullLabel || 'Executive Brief')}
              </div>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaywallOpen(true)}
              className="flex h-9 items-center gap-1 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 px-2.5 text-[11px] font-extrabold tracking-wide text-white shadow-md shadow-rose-500/20 transition active:scale-95"
            >
              <Lock className="h-3 w-3" />
              <span>SHOW ALL</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileSearchOpen(true)}
              aria-label="Search dossier"
              className={`flex h-9 w-9 items-center justify-center rounded-xl transition active:scale-95 ${iconBtnBg}`}
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className={`flex h-9 w-9 items-center justify-center rounded-xl transition active:scale-95 ${iconBtnBg}`}
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <div className="min-h-full lg:flex">
        {/* Desktop Sidebar */}
        <aside className={`z-30 hidden border-r backdrop-blur-xl lg:fixed lg:inset-y-0 lg:flex lg:w-72 lg:flex-col ${sidebarBg}`}>
          <div className={`border-b p-5 ${isDark ? 'border-white/10' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 via-fuchsia-600 to-rose-500 text-lg font-extrabold text-white shadow-lg shadow-violet-500/25">
                  ✘
                </div>
                <div>
                  <h1 className="text-sm font-extrabold uppercase tracking-wider">The Rishikesh Files</h1>
                  <div className={`mt-0.5 flex items-center gap-1.5 text-[11px] ${muted}`}>
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                    <span>Rishikesh Edition • 171 Chats</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                title="Toggle theme"
                aria-label="Toggle theme"
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${muted} ${isDark ? 'hover:bg-white/10 hover:text-white' : 'hover:bg-slate-100 hover:text-slate-900'}`}
              >
                {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>

            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search quotes, names, tea..."
                className={`w-full rounded-xl border py-2 pl-9 pr-8 text-xs placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/60 ${subSurface}`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <nav className="scrollbar-none flex-1 space-y-1 overflow-y-auto p-3">
            {DOSSIER_TABS.map((t) => {
              const Icon = ICON_MAP[t.icon];
              const isActive = activeTab === t.id && !trimmedQuery;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => switchTab(t.id)}
                  className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition ${
                    isActive
                      ? 'bg-violet-600 text-white shadow-md shadow-violet-600/20'
                      : `${isDark ? 'text-slate-300 hover:bg-white/5' : 'text-slate-600 hover:bg-slate-100'}`
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`h-4 w-4 ${isActive ? 'text-white' : t.color}`} />
                    <span>{t.fullLabel}</span>
                  </span>
                    {(() => {
                      let inactiveCountCls = isDark ? 'bg-white/5 text-slate-400' : 'bg-slate-100 text-slate-500';
                      if (isActive) inactiveCountCls = 'bg-white/20 text-white';
                      return (
                        <span className={`rounded-full px-2 py-0.5 text-[10px] ${inactiveCountCls}`}>
                          {t.count}
                        </span>
                      );
                    })()}
                </button>
              );
            })}
          </nav>

          <div className="space-y-2 px-4 pb-3">
            <button
              type="button"
              onClick={() => setPaywallOpen(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 px-4 py-2.5 text-xs font-extrabold tracking-wide text-white shadow-lg shadow-rose-500/20 transition hover:opacity-95"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>SHOW ALL CENSORED CHATS</span>
            </button>
          </div>

          <div className={`space-y-3 border-t p-4 ${isDark ? 'border-white/10' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between">
              <span className={`flex items-center gap-1.5 text-xs font-medium ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                <Languages className="h-3.5 w-3.5 text-violet-500" />
                English Translations
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={showTranslations}
                onClick={() => setShowTranslations((v) => !v)}
                className={`relative h-5 w-10 rounded-full transition-colors ${
                  showTranslations ? 'bg-violet-600' : `${isDark ? 'bg-slate-700' : 'bg-slate-300'}`
                }`}
              >
                <span className={`block h-4 w-4 rounded-full bg-white shadow transition-transform ${showTranslations ? 'translate-x-5' : 'translate-x-0.5'}`} />
              </button>
            </div>
            <div className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
              Strictly Rishikesh’s verified archive • 40,685 typed messages scanned.
            </div>
          </div>
        </aside>

        {/* Main Content Column */}
        <main className="flex-1 pb-[calc(9rem+env(safe-area-inset-bottom,0px))] lg:pb-24 lg:pl-72">
          <div className="mx-auto max-w-4xl px-3.5 pt-3.5 sm:px-6 lg:px-8 lg:pt-8">
            {/* Mobile Translations Toggle Strip */}
            <div className={`mb-3.5 flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 lg:hidden ${cardBg}`}>
              <span className={`flex items-center gap-1.5 text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                <Languages className="h-3.5 w-3.5 text-violet-500" />
                Manglish → English
              </span>
              <button
                type="button"
                onClick={() => setShowTranslations((v) => !v)}
                className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${
                  showTranslations
                    ? 'bg-violet-600 text-white'
                    : `${isDark ? 'bg-white/10 text-slate-300' : 'bg-slate-200 text-slate-600'}`
                }`}
              >
                {showTranslations ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* Active Filter Banner */}
            {trimmedQuery && (
              <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-violet-500/30 bg-violet-500/10 px-3.5 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <Filter className="h-3.5 w-3.5 shrink-0 text-violet-500" />
                  <span className={`truncate font-medium ${isDark ? 'text-violet-300' : 'text-violet-700'}`}>
                    Showing receipts matching “{searchQuery.trim()}”
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="shrink-0 rounded-lg bg-violet-600 px-3 py-1.5 font-semibold text-white transition hover:bg-violet-500"
                >
                  Reset
                </button>
              </div>
            )}

            {/* Search Results View */}
            {trimmedQuery ? (
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">Matching Receipts</h2>
                  <span className={`rounded-full bg-violet-500/15 px-2.5 py-1 text-xs font-semibold ${isDark ? 'text-violet-300' : 'text-violet-600'}`}>
                    {searchHits.length} {searchHits.length === 1 ? 'match' : 'matches'}
                  </span>
                </div>
                {searchHits.length === 0 ? (
                  <div className={`rounded-2xl border p-8 text-center ${cardBg}`}>
                    <p className="text-sm font-semibold">No receipts matched “{searchQuery}”</p>
                    <p className="mt-1 text-xs text-slate-400">Try searching for Dhana, Meenakshi, revaa, playboy, or Adarsh.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {searchHits.map((h) => (
                      <div key={`${h.tab}-${h.id}`} className={`space-y-2.5 rounded-2xl border p-4 shadow-sm ${cardBg}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${isDark ? 'text-violet-300' : 'text-violet-600'}`}>
                            {h.section}
                          </span>
                          <button
                            type="button"
                            onClick={() => jumpTo(h.tab, h.id)}
                            className={`flex items-center gap-1 text-xs font-bold hover:underline ${isDark ? 'text-violet-400' : 'text-violet-600'}`}
                          >
                            <span>View in Section</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div>
                          <div className="text-sm font-bold">
                            {h.title} <span className="text-xs font-normal text-slate-400">• {h.date}</span>
                          </div>
                          <p className={`mt-1 text-[13px] sm:text-xs ${muted}`}>{h.summary}</p>
                        </div>
                        {h.quote && <QuoteBubble quote={h.quote} showTranslations={showTranslations} isDark={isDark} />}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <>
                {/* TAB 1: BRIEF */}
                {activeTab === 'brief' && (
                  <section className="space-y-5 sm:space-y-6">
                    <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-slate-900 via-[#111118] to-violet-950 p-5 text-white shadow-xl sm:p-7">
                      <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-violet-600/20 blur-3xl" />
                      <div className="pointer-events-none absolute -bottom-12 -left-10 h-40 w-40 rounded-full bg-rose-500/20 blur-3xl" />
                      <div className="relative">
                        <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-violet-200">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
                          Rishikesh Archive • @_rrishikeshh_
                        </div>
                        <h2 className="mt-3 text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
                          171 Chats. 40,685 Messages.<br className="hidden sm:inline" /> All Eyes on ✘.
                        </h2>
                        <p className="mt-2.5 max-w-2xl text-[13.5px] leading-relaxed text-slate-300 sm:text-sm">
                          Filtered strictly to <strong className="text-white">Rishikesh (✘)</strong>—mapping his scripted girlfriend alibi, flirting on the side, playboy callouts, account gaslighting, and burner-account receipts.
                        </p>

                        <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-4">
                          <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-center sm:text-left">
                            <div className="text-lg font-extrabold text-white sm:text-2xl">171</div>
                            <div className="text-[11px] font-medium text-slate-400">Chats Scanned</div>
                          </div>
                          <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-center sm:text-left">
                            <div className="text-lg font-extrabold text-rose-400 sm:text-2xl">4+</div>
                            <div className="text-[11px] font-medium text-slate-400">Flirt / GF Arcs</div>
                          </div>
                          <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-center sm:text-left">
                            <div className="text-lg font-extrabold text-amber-400 sm:text-2xl">15</div>
                            <div className="text-[11px] font-medium text-slate-400">Key Threads</div>
                          </div>
                        </div>

                        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
                          <button
                            type="button"
                            onClick={() => switchTab('dating')}
                            className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl bg-violet-600 px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-violet-600/25 transition hover:bg-violet-500 active:scale-[0.98] sm:flex-none"
                          >
                            <span>Start Reading Timeline</span>
                            <ArrowRight className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaywallOpen(true)}
                            className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl border border-amber-400/40 bg-white/10 px-5 py-2.5 text-xs font-extrabold text-amber-200 transition hover:bg-white/15 active:scale-[0.98] sm:flex-none"
                          >
                            <Lock className="h-3.5 w-3.5 text-amber-400" />
                            <span>SHOW ALL (Censored)</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Top 3 Plot Twists */}
                    <div>
                      <div className="mb-2.5 flex items-center justify-between">
                        <h3 className={`text-xs font-bold uppercase tracking-wider ${muted}`}>Start Here — Biggest Plot Twists</h3>
                        <span className="text-[11px] text-slate-400 sm:hidden">Swipe →</span>
                        <span className="hidden text-[11px] text-slate-400 sm:inline">Tap to jump</span>
                      </div>
                      <div className="scrollbar-none -mx-3.5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3.5 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:px-0">
                        <button
                          type="button"
                          onClick={() => jumpTo('dating', 'arc-meenu-script')}
                          className={`group w-[82vw] max-w-[300px] shrink-0 snap-center rounded-2xl border p-4 text-left shadow-sm transition hover:border-violet-500/50 sm:w-auto sm:max-w-none ${cardBg}`}
                        >
                          <div className="flex items-center justify-between">
                            <span className={`rounded-full bg-violet-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${isDark ? 'text-violet-400' : 'text-violet-600'}`}>
                              Plot Twist #1
                            </span>
                            <ArrowUpRight className="h-4 w-4 text-slate-400 transition group-hover:text-violet-400" />
                          </div>
                          <div className="mt-2.5 text-sm font-bold leading-snug">The Scripted Girlfriend Alibi</div>
                          <p className={`mt-1.5 text-[13px] leading-relaxed sm:text-xs ${muted}`}>
                            Coached Sreelu word-for-word on a Nesto date story so Krish would believe Meenakshi was his GF.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => jumpTo('beef', 'beef-adarsh')}
                          className={`group w-[82vw] max-w-[300px] shrink-0 snap-center rounded-2xl border p-4 text-left shadow-sm transition hover:border-amber-500/50 sm:w-auto sm:max-w-none ${cardBg}`}
                        >
                          <div className="flex items-center justify-between">
                            <span className={`rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
                              Plot Twist #2
                            </span>
                            <ArrowUpRight className="h-4 w-4 text-slate-400 transition group-hover:text-amber-400" />
                          </div>
                          <div className="mt-2.5 text-sm font-bold leading-snug">The 26-Minute Gaslight</div>
                          <p className={`mt-1.5 text-[13px] leading-relaxed sm:text-xs ${muted}`}>
                            Bragged about being inside Adarsh’s Insta at 19:37—then denied it and offered to “hack/trace” the culprit at 20:03.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => jumpTo('dating', 'arc-flirting')}
                          className={`group w-[82vw] max-w-[300px] shrink-0 snap-center rounded-2xl border p-4 text-left shadow-sm transition hover:border-rose-500/50 sm:w-auto sm:max-w-none ${cardBg}`}
                        >
                          <div className="flex items-center justify-between">
                            <span className={`rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${isDark ? 'text-rose-400' : 'text-rose-600'}`}>
                              Plot Twist #3
                            </span>
                            <ArrowUpRight className="h-4 w-4 text-slate-400 transition group-hover:text-rose-400" />
                          </div>
                          <div className="mt-2.5 text-sm font-bold leading-snug">Flirting on the Side & “PLAYBOY”</div>
                          <p className={`mt-1.5 text-[13px] leading-relaxed sm:text-xs ${muted}`}>
                            Slid into revaa’s DMs, confessed to Sreelakshmi, and got roasted by cousin Vaiga as an “Onnonora playboy.”
                          </p>
                        </button>
                      </div>
                    </div>

                    {/* Subject Profile + Cast Filter */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className={`rounded-2xl border p-4 sm:p-5 ${cardBg}`}>
                        <div className={`flex items-center gap-2 text-xs font-bold uppercase tracking-wider ${muted}`}>
                          <UserCheck className="h-4 w-4 text-violet-500" />
                          Subject Profile
                        </div>
                        <div className="mt-3 space-y-2.5 text-[13px] sm:text-xs">
                          <div className={`flex justify-between gap-2 border-b py-1.5 ${divider}`}>
                            <span className={muted}>Name & Handle</span>
                            <span className="text-right font-semibold">Rishikesh (✘) • @_rrishikeshh_</span>
                          </div>
                          <div className={`flex justify-between gap-2 border-b py-1.5 ${divider}`}>
                            <span className={muted}>School & Grade</span>
                            <span className="text-right font-semibold">MESC • Class 8A (b. 2012)</span>
                          </div>
                          <div className={`flex justify-between gap-2 border-b py-1.5 ${divider}`}>
                            <span className={muted}>Location</span>
                            <span className="text-right font-semibold">Ponnani / Changaramkulam</span>
                          </div>
                          <div className={`flex justify-between gap-2 border-b py-1.5 ${divider}`}>
                            <span className={muted}>Activities</span>
                            <span className="text-right font-semibold">Video Editing, Kalari, Drama</span>
                          </div>
                          <div className="flex justify-between gap-2 py-1.5">
                            <span className={muted}>Status (Dec 5)</span>
                            <span className="text-right font-semibold text-rose-500">Devices restricted by parents</span>
                          </div>
                        </div>
                      </div>

                      <div className={`rounded-2xl border p-4 sm:p-5 ${cardBg}`}>
                        <div className={`flex items-center gap-2 text-xs font-bold uppercase tracking-wider ${muted}`}>
                          <Users className="h-4 w-4 text-rose-500" />
                          Tap a Name to Filter Receipts
                        </div>
                        <p className={`mt-2 text-[13px] sm:text-xs ${muted}`}>
                          Tap anyone linked to Rishikesh’s drama to pull every matching quote:
                        </p>
                        <div className="scrollbar-none mt-3.5 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap">
                          {DOSSIER_CAST.map((c) => (
                            <button
                              key={c.name}
                              type="button"
                              onClick={() => {
                                setSearchQuery(c.name);
                                scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className={`group flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition hover:bg-violet-600 hover:text-white active:scale-95 ${
                                isDark ? 'border-white/5 bg-[#171720]' : 'border-slate-200/80 bg-slate-100'
                              }`}
                            >
                              <span>{c.name}</span>
                              <span className="text-[10px] font-normal text-slate-400 group-hover:text-violet-100">• {c.role}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {/* TAB 2: DATING */}
                {activeTab === 'dating' && (
                  <section className="space-y-4 sm:space-y-5">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-rose-500">Section 02</span>
                      <h2 className="mt-0.5 text-xl font-extrabold tracking-tight sm:text-2xl">Dating, Crushes & Flirting</h2>
                      <p className={`mt-1 text-[13px] sm:text-xs ${muted}`}>Tap any card to open exact DM bubbles & translations.</p>
                    </div>

                    <div className="scrollbar-none flex gap-2 overflow-x-auto pb-1">
                      {['All', 'Meenakshi', 'Flirting', 'Sreelakshmi', 'Dhana'].map((arc) => {
                        const active = datingFilter === arc;
                        return (
                          <button
                            key={arc}
                            type="button"
                            onClick={() => setDatingFilter(arc)}
                            className={`min-h-[36px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                              active ? 'bg-rose-500 text-white shadow-sm shadow-rose-500/25' : `border hover:border-rose-500/40 ${chipInactive}`
                            }`}
                          >
                            {arc}
                          </button>
                        );
                      })}
                    </div>

                    <div className={`relative space-y-3.5 border-l-2 pl-4 sm:pl-6 ${isDark ? 'border-white/10' : 'border-slate-200'}`}>
                      {datingList.map((ev) => {
                        const isOpen = expandedDating.has(ev.id);
                        return (
                          <article
                            key={ev.id}
                            id={`dossier-${ev.id}`}
                            className={`relative rounded-2xl transition-shadow ${flashId === ev.id ? 'ring-2 ring-violet-500 ring-offset-2 ring-offset-transparent' : ''}`}
                          >
                            <span className={`absolute -left-[1.37rem] top-5 h-3 w-3 rounded-full ring-4 sm:-left-[1.87rem] ${dotColors[ev.color] || dotColors.rose}`} />
                            <div className={`overflow-hidden rounded-2xl border shadow-sm ${cardBg}`}>
                              <button
                                type="button"
                                onClick={() => toggleSet(setExpandedDating, ev.id)}
                                className="flex w-full items-start justify-between gap-3 p-4 text-left"
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                    <span className={`text-[11px] font-bold ${muted}`}>{ev.date}</span>
                                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${badgeColors[ev.color]}`}>
                                      {ev.badge}
                                    </span>
                                    <span className="text-[11px] text-slate-400">• {ev.chat}</span>
                                  </div>
                                  <h3 className="mt-1.5 text-[15px] font-bold leading-snug sm:text-base">{ev.title}</h3>
                                  <p className={`mt-1 text-[13px] leading-relaxed sm:text-xs ${muted}`}>{ev.summary}</p>
                                </div>
                                <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 ${isDark ? 'bg-white/5' : 'bg-slate-100'}`}>
                                  <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                                </div>
                              </button>
                              {isOpen && (
                                <div className={`space-y-2.5 border-t px-3.5 pb-4 pt-2.5 sm:px-4 ${subtleBg}`}>
                                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Verified DM Receipts</div>
                                  {ev.quotes.map((q, idx) => (
                                    <QuoteBubble key={idx} quote={q} showTranslations={showTranslations} isDark={isDark} />
                                  ))}
                                </div>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>

                    <div className="flex justify-end pt-2">
                      <button
                        type="button"
                        onClick={() => switchTab('beef')}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-amber-500 px-5 py-3 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400"
                      >
                        <span>Next: Conflicts & Backstabbing</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </section>
                )}

                {/* TAB 3: BEEF */}
                {activeTab === 'beef' && (
                  <section className="space-y-4 sm:space-y-5">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-amber-500">Section 03</span>
                      <h2 className="mt-0.5 text-xl font-extrabold tracking-tight sm:text-2xl">Conflicts, Beef & Backstabbing</h2>
                      <p className={`mt-1 text-[13px] sm:text-xs ${muted}`}>Rishikesh’s gaslighting, snitching, page turf wars, and leaked chats.</p>
                    </div>

                    <div className="scrollbar-none flex gap-2 overflow-x-auto pb-1">
                      {['All', 'Gaslighting', 'Chat Leak', 'Power Struggle', 'Snitching', 'Threats', 'Evidence Scrub'].map((tag) => {
                        const active = beefFilter === tag;
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setBeefFilter(tag)}
                            className={`min-h-[36px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                              active ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/25' : `border hover:border-amber-500/40 ${chipInactive}`
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 gap-3.5 sm:gap-4 md:grid-cols-2">
                      {beefList.map((c) => {
                        const isOpen = expandedBeef.has(c.id);
                        return (
                          <article
                            key={c.id}
                            id={`dossier-${c.id}`}
                            className={`flex flex-col overflow-hidden rounded-2xl border shadow-sm ${cardBg} ${flashId === c.id ? 'ring-2 ring-violet-500' : ''}`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleSet(setExpandedBeef, c.id)}
                              className="flex-1 p-4 text-left"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className={`rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
                                  {c.tag}
                                </span>
                                <span className="text-[11px] text-slate-400">{c.date}</span>
                              </div>
                              <h3 className="mt-2.5 text-[15px] font-bold leading-snug sm:text-base">{c.title}</h3>
                              <p className={`mt-1.5 text-[13px] leading-relaxed sm:text-xs ${muted}`}>{c.hook}</p>
                              <div className={`mt-3 flex items-center justify-between text-xs font-semibold sm:text-[11px] ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
                                <span className="truncate pr-2 font-normal text-slate-400">Source: {c.chats}</span>
                                <span className="inline-flex shrink-0 items-center gap-1">
                                  {isOpen ? 'Hide Receipt' : 'Open Receipt'}
                                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                                </span>
                              </div>
                            </button>
                            {isOpen && (
                              <div className={`space-y-2.5 border-t px-3.5 pb-4 pt-3 sm:px-4 ${subtleBg}`}>
                                {c.quotes.map((q, idx) => (
                                  <QuoteBubble key={idx} quote={q} showTranslations={showTranslations} isDark={isDark} />
                                ))}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>

                    <div className="flex justify-end pt-2">
                      <button
                        type="button"
                        onClick={() => switchTab('sus')}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-rose-600 px-5 py-3 text-xs font-bold text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-500"
                      >
                        <span>Next: Secrets & Red Flags</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </section>
                )}

                {/* TAB 4: SUS */}
                {activeTab === 'sus' && (
                  <section className="space-y-4 sm:space-y-5">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-red-500">Section 04</span>
                      <h2 className="mt-0.5 text-xl font-extrabold tracking-tight sm:text-2xl">Secrets, Red Flags & Sus Behavior</h2>
                      <p className={`mt-1 text-[13px] sm:text-xs ${muted}`}>Fake accounts, password sharing, underage riding, and staged leaks.</p>
                    </div>

                    <div className="grid grid-cols-1 gap-3.5 sm:gap-4 md:grid-cols-2">
                      {SUS_FILES.map((s, idx) => {
                        const Icon = ICON_MAP[s.icon];
                        return (
                          <article
                            key={s.id}
                            id={`dossier-${s.id}`}
                            className={`space-y-3.5 rounded-2xl border p-4 shadow-sm sm:p-5 ${idx === 0 ? 'md:col-span-2' : ''} ${cardBg}`}
                          >
                            <div className="flex items-center gap-2.5">
                              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${susAccentMap[s.accent]}`}>
                                <Icon className="h-4 w-4" />
                              </div>
                              <div>
                                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${susAccentMap[s.accent]}`}>
                                  {s.badge}
                                </span>
                                <div className="mt-0.5 text-[11px] text-slate-400">{s.date}</div>
                              </div>
                            </div>
                            <div>
                              <h3 className="text-[15px] font-bold leading-snug sm:text-base">{s.title}</h3>
                              <p className={`mt-1.5 text-[13px] leading-relaxed sm:text-xs ${muted}`}>{s.summary}</p>
                            </div>
                            {s.pills && (
                              <div className="flex flex-wrap gap-1.5">
                                {s.pills.map((p) => (
                                  <span
                                    key={p}
                                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium sm:text-[11px] ${
                                      isDark ? 'border-white/5 bg-[#171720]' : 'border-slate-200/80 bg-slate-100'
                                    }`}
                                  >
                                    {p}
                                  </span>
                                ))}
                              </div>
                            )}
                            {s.stats && (
                              <div className="space-y-2.5 pt-1">
                                {s.stats.map((st) => (
                                  <div key={st.label}>
                                    <div className="mb-1 flex justify-between gap-2 text-xs">
                                      <span className={`font-medium ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>{st.label}</span>
                                      <span className="shrink-0 font-bold text-rose-500">{st.value}</span>
                                    </div>
                                    <div className={`h-1.5 overflow-hidden rounded-full ${isDark ? 'bg-white/10' : 'bg-slate-100'}`}>
                                      <div className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500" style={{ width: `${st.pct}%` }} />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className={`space-y-2.5 border-t pt-2 ${divider}`}>
                              {s.quotes.map((q, qIdx) => (
                                <QuoteBubble key={qIdx} quote={q} showTranslations={showTranslations} isDark={isDark} />
                              ))}
                            </div>
                          </article>
                        );
                      })}
                    </div>

                    <div className="flex justify-end pt-2">
                      <button
                        type="button"
                        onClick={() => switchTab('chats')}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-violet-600 px-5 py-3 text-xs font-bold text-white shadow-lg shadow-violet-600/20 transition hover:bg-violet-500"
                      >
                        <span>Open Chat Receipts</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </section>
                )}

                {/* TAB 5: CHATS */}
                {activeTab === 'chats' && (
                  <section className="space-y-4">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                      <div>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-violet-500">Section 05</span>
                        <h2 className="mt-0.5 text-xl font-extrabold tracking-tight sm:text-2xl">Chat-by-Chat Receipts</h2>
                        <p className={`mt-1 text-[13px] sm:text-xs ${muted}`}>15 noteworthy Rishikesh threads with exact quotes & translations.</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const next = !allChatsExpanded;
                            setAllChatsExpanded(next);
                            setExpandedChats(next ? new Set(CHAT_RECEIPTS.map((c) => c.id)) : new Set());
                          }}
                          className={`min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${cardBg}`}
                        >
                          {allChatsExpanded ? 'Collapse All' : 'Expand All'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaywallOpen(true)}
                          className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm transition active:scale-95"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          <span>SHOW ALL</span>
                        </button>
                      </div>
                    </div>

                    <div className="scrollbar-none flex gap-2 overflow-x-auto pb-1">
                      {['All', 'Dating', 'Beef', 'Sus'].map((tag) => {
                        const active = chatTagFilter === tag;
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setChatTagFilter(tag)}
                            className={`min-h-[36px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                              active ? 'bg-violet-600 text-white shadow-sm shadow-violet-600/25' : `border hover:border-violet-500/40 ${chipInactive}`
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-3">
                      {chatsList.map((chat) => {
                        const isOpen = expandedChats.has(chat.id);
                        return (
                          <article
                            key={chat.id}
                            id={`dossier-${chat.id}`}
                            className={`overflow-hidden rounded-2xl border shadow-sm ${cardBg} ${flashId === chat.id ? 'ring-2 ring-violet-500' : ''}`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleSet(setExpandedChats, chat.id)}
                              className="flex w-full items-center justify-between gap-3 p-4 text-left"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <h3 className="truncate text-[15px] font-bold sm:text-base">{chat.name}</h3>
                                  {chat.tags.map((t) => (
                                    <span key={t} className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${chatTagColors[t]}`}>
                                      {t}
                                    </span>
                                  ))}
                                </div>
                                <p className={`mt-1 line-clamp-2 text-[13px] sm:text-xs ${muted}`}>{chat.preview}</p>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="hidden text-[11px] font-semibold text-slate-400 sm:inline">
                                  {chat.items.length} {chat.items.length === 1 ? 'receipt' : 'receipts'}
                                </span>
                                <div className={`flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 ${isDark ? 'bg-white/5' : 'bg-slate-100'}`}>
                                  <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                                </div>
                              </div>
                            </button>
                            {isOpen && (
                              <div className={`space-y-3 border-t px-3.5 pb-4 pt-3 sm:px-4 ${subtleBg}`}>
                                {chat.items.map((it, idx) => (
                                  <div
                                    key={idx}
                                    className={`space-y-2 rounded-xl border p-3.5 ${isDark ? 'border-white/5 bg-[#111118]' : 'border-slate-200/80 bg-white'}`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-xs font-bold">{it.title}</span>
                                      <span className="shrink-0 text-[11px] font-medium text-slate-400">{it.date}</span>
                                    </div>
                                    <div className={`rounded-xl px-3 py-2.5 text-[13.5px] leading-relaxed sm:text-xs ${isDark ? 'bg-[#171720] text-slate-100' : 'bg-slate-100 text-slate-800'}`}>
                                      “{it.raw}”
                                    </div>
                                    {showTranslations && (
                                      <div className={`pl-1 text-xs italic sm:text-[11px] ${muted}`}>
                                        EN: {it.en}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>

                    {/* Censored Teaser Banner */}
                    <div className="space-y-3 rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-rose-500/10 to-violet-500/10 p-5 text-center">
                      <div className={`inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider ${isDark ? 'text-amber-300' : 'text-amber-600'}`}>
                        <Lock className="h-3 w-3" />
                        14 Redacted Threads Hidden
                      </div>
                      <div className="text-base font-extrabold">Want to see the Censored Chats?</div>
                      <p className={`mx-auto max-w-md text-xs ${muted}`}>
                        Some chats were censored from the public preview. Unlock the complete uncensored Rishikesh archive below.
                      </p>
                      <button
                        type="button"
                        onClick={() => setPaywallOpen(true)}
                        className="min-h-[44px] rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 px-6 py-2.5 text-xs font-extrabold tracking-wide text-white shadow-lg shadow-rose-500/25 transition active:scale-95"
                      >
                        SHOW ALL CENSORED CHATS →
                      </button>
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Hovering "See full chats" Pill Button (mobile bottom above nav, desktop bottom-right) */}
      <FloatingSwitchPill
        label="See full chats"
        onClick={onSeeFullChats}
        id="btn-see-full-chats"
        variant="chats"
        isLoading={isInitialLoading || isBgLoading}
        isError={isLoadError}
        progressPercent={rawPct}
        statusText={pillStatusText}
      />

      {/* Mobile Bottom Navigation Bar */}
      <nav className={`fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-6px_24px_rgba(0,0,0,0.2)] backdrop-blur-xl lg:hidden ${isDark ? 'border-white/10 bg-[#111118]/95' : 'border-slate-200 bg-white/95'}`}>
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5 px-1">
          {DOSSIER_TABS.map((t) => {
            const Icon = ICON_MAP[t.icon];
            const active = activeTab === t.id && !trimmedQuery;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl transition active:scale-95 ${
                  active ? `${isDark ? 'text-violet-400' : 'text-violet-600'}` : muted
                }`}
              >
                <div className={`flex h-7 w-11 items-center justify-center rounded-full transition ${active ? 'bg-violet-500/15' : ''}`}>
                  <Icon className="h-[18px] w-[18px]" />
                </div>
                <span className="text-[10px] font-bold tracking-tight">{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile Bottom-Sheet Search Modal */}
      {mobileSearchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSearchOpen(false);
          }}
        >
          <div className={`w-full rounded-t-3xl border-t p-4 pb-8 shadow-2xl sm:max-w-lg sm:rounded-3xl sm:border sm:pb-5 ${cardBg}`}>
            <div className={`mx-auto mb-3 h-1 w-10 rounded-full sm:hidden ${isDark ? 'bg-white/20' : 'bg-slate-300'}`} />
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={mobileSearchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Dhana, revaa, playboy, Adarsh..."
                  className={`w-full rounded-2xl border py-3 pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500 ${subSurface}`}
                />
              </div>
              <button
                type="button"
                onClick={() => setMobileSearchOpen(false)}
                className={`min-h-[44px] px-3.5 text-xs font-bold ${isDark ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'}`}
              >
                Done
              </button>
            </div>
            <div className="mt-3.5 flex flex-wrap gap-2">
              <span className="w-full text-[11px] text-slate-400">Quick searches:</span>
              {['Dhana', 'Meenakshi', 'revaa', 'playboy', 'Adarsh', 'Distant'].map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    setSearchQuery(term);
                    setMobileSearchOpen(false);
                  }}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium hover:bg-violet-500/20 ${isDark ? 'bg-white/5' : 'bg-slate-100'}`}
                >
                  {term === 'Distant' ? 'Distant frnd' : term}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Fake ₹5,000 Paywall Modal */}
      {paywallOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 backdrop-blur-md sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPaywallOpen(false);
          }}
        >
          <div className={`w-full overflow-hidden rounded-t-3xl border-t border-amber-500/30 shadow-2xl sm:max-w-md sm:rounded-3xl sm:border ${isDark ? 'bg-[#111118]' : 'bg-white'}`}>
            <div className="space-y-4 p-5 pb-7 sm:p-6">
              <div className={`mx-auto h-1 w-10 rounded-full sm:hidden ${isDark ? 'bg-white/20' : 'bg-slate-300'}`} />

              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-rose-500 text-white shadow-lg shadow-rose-500/25">
                    <Lock className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-500">VIP Classified Access</span>
                    <h3 className="text-lg font-extrabold leading-tight">Unlock Censored Chats</h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPaywallOpen(false)}
                  aria-label="Close paywall"
                  className={`flex h-9 w-9 items-center justify-center rounded-xl ${iconBtnBg}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className={`relative space-y-2 overflow-hidden rounded-2xl border p-3.5 ${isDark ? 'border-white/10 bg-[#09090d]' : 'border-slate-200 bg-slate-100'}`}>
                <div className="flex items-center justify-between text-[11px] font-bold text-rose-500">
                  <span>● CENSORED PREVIEW</span>
                  <span>14 LOCKED CHATS</span>
                </div>
                <div className={`pointer-events-none select-none space-y-1.5 text-xs blur-[4px] ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                  <p>[2026-12-06] ✘: Eda ith aarodum parayaruth, full scene aavum...</p>
                  <p>[2026-12-11] ✘: Deleted voice notes + hidden DMs archive...</p>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-500/10 to-rose-500/10 p-4">
                <div>
                  <div className={`text-xs font-bold ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>Full Uncensored Dossier</div>
                  <div className={`text-[11px] ${muted}`}>Instant access • All censored chats</div>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-extrabold leading-none text-amber-500">₹5,000</div>
                  <div className="mt-0.5 text-[10px] text-slate-400">One-time fee</div>
                </div>
              </div>

              <a
                href={PAYWALL_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 px-5 py-3 text-sm font-extrabold text-white shadow-xl shadow-rose-500/25 transition hover:opacity-95 active:scale-[0.98]"
              >
                <Unlock className="h-4 w-4" />
                <span>Pay ₹5,000 to See Censored Chats</span>
              </a>

              <button
                type="button"
                onClick={() => setPaywallOpen(false)}
                className={`w-full py-2 text-xs font-semibold transition ${isDark ? 'text-slate-400 hover:text-slate-200' : 'text-slate-400 hover:text-slate-600'}`}
              >
                Maybe later, take me back
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
