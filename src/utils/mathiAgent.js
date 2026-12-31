/**
 * Agentic XML step protocol, chat tools, and persistent summary memory for Mathi AI.
 *
 * Designed to work reliably with keyless OpenAI-compatible routers where strict
 * JSON `tool_calls` schemas are frequently unsupported or dropped.
 */

const SUMMARIES_STORAGE_KEY = 'rishikesh_files_mathi_summaries';
const MAX_SAVED_SUMMARIES = 40;

const KNOWN_ACTION_TAGS = [
  'phase',
  'list_chats',
  'read_chat',
  'search_chats',
  'save_summary',
  'read_summaries',
];

const ALL_PROTOCOL_TAGS = [...KNOWN_ACTION_TAGS, 'tool_result'];

export const MATHI_AGENT_PROTOCOL_PROMPT = [
  'AGENTIC STEP-BY-STEP PROTOCOL (XML tags):',
  'You can inspect the loaded chat archive step-by-step using these XML tags. The app detects them, executes them against the REAL chats, displays live phases/steps to the user, and replies with <tool_result ...>...</tool_result>.',
  '',
  'Available tags:',
  '1. <phase title="Short label" />',
  '   Optional label announcing the current phase before or with a tool tag.',
  '2. <list_chats />',
  '   Returns all available chats with ID, title, message count, date range, and lock status.',
  '3. <read_chat name="Exact or partial title" from="1" to="100" />',
  '   Reads messages from one chat in 1-based chronological index range (default 1-100). You can also pass id="..." or startDate="YYYY-MM-DD" endDate="YYYY-MM-DD".',
  '4. <search_chats query="keyword or phrase" chats="optional comma-separated names" limit="30" />',
  '   Searches across one chat, multiple chats, or ALL chats when `chats` is omitted.',
  '5. <save_summary chat="Chat title" range="1-100 or overall">concise summary of what you read</save_summary>',
  '   Saves a summary into persistent memory so you and future turns can read it later without re-reading the same messages.',
  '6. <read_summaries chat="optional chat title" />',
  '   Returns previously saved summaries from memory.',
  '',
  'Rules:',
  '- To browse, read chat-by-chat, or search full chats, emit the needed XML tag(s) cleanly and wait for <tool_result> (do not guess or invent message contents).',
  '- After reading a chat or a chunk of messages, emit <save_summary chat="..." range="...">...</save_summary> to capture the key points in memory.',
  '- Check the Saved Summaries section first when relevant so you avoid re-reading already summarized ranges unless the user asks for exact quotes or deeper detail.',
  '- When you have gathered enough real information, reply directly to the user with your final answer and NO tool XML tags (except optional <save_summary> if saving a final recap).',
].join('\n');

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseAttributes(attrString) {
  const attrs = {};
  const source = String(attrString || '');
  const attrRegex = /([a-zA-Z_][a-zA-Z0-9_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match = attrRegex.exec(source);
  while (match) {
    const key = match[1].toLowerCase();
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeXmlEntities(rawVal).trim();
    match = attrRegex.exec(source);
  }
  return attrs;
}

function parsePositiveInt(value, fallback = null) {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number.parseInt(String(value).trim(), 10);
  if (!Number.isFinite(num) || num < 1) return fallback;
  return num;
}

function formatDateShort(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

function formatMsgTimestamp(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('en-US', {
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

function describeSingleMessage(msg) {
  const parts = [];
  const text = (msg?.content || '').replace(/\s+/g, ' ').trim();
  if (text) parts.push(text.slice(0, 320));
  if (msg?.isUnsent) parts.push('[unsent]');
  if (msg?.photos?.length) parts.push(msg.photos.length > 1 ? `[${msg.photos.length} photos]` : '[photo]');
  if (msg?.videos?.length) parts.push(msg.videos.length > 1 ? `[${msg.videos.length} videos]` : '[video]');
  if (msg?.audioFiles?.length) parts.push('[voice note]');
  if (msg?.sticker) parts.push('[sticker]');
  if (msg?.share?.link || msg?.share?.text || msg?.share?.shareText) {
    parts.push(`[shared: ${(msg.share.text || msg.share.shareText || msg.share.link || '').slice(0, 100)}]`);
  }
  if (msg?.isCall) parts.push('[call]');
  if (parts.length === 0) return '';
  const sender = msg.sender || 'Unknown';
  const when = formatMsgTimestamp(msg.timestamp);
  return when ? `[${when}] ${sender}: ${parts.join(' ')}` : `${sender}: ${parts.join(' ')}`;
}

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Parses XML-like action tags emitted by Mathi AI in source order.
 */
export function parseAgentActions(rawText) {
  const text = String(rawText || '');
  if (!text.includes('<')) return [];

  const tagGroup = KNOWN_ACTION_TAGS.join('|');
  const pattern = new RegExp(
    `<(${tagGroup})(?=\\s|\\/|>)([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/\\1>)`,
    'gi',
  );

  const actions = [];
  let match = pattern.exec(text);
  while (match) {
    const tag = match[1].toLowerCase();
    const attrs = parseAttributes(match[2]);
    const body = decodeXmlEntities((match[3] || '').trim());
    const raw = match[0];

    if (tag === 'phase') {
      const title = attrs.title || attrs.label || body || 'Working…';
      actions.push({ type: 'phase', title, raw });
    } else if (tag === 'list_chats') {
      actions.push({ type: 'list_chats', raw });
    } else if (tag === 'read_chat') {
      actions.push({
        type: 'read_chat',
        name: attrs.name || attrs.chat || attrs.title || body || '',
        id: attrs.id || attrs.chat_id || '',
        from: parsePositiveInt(attrs.from ?? attrs.start, null),
        to: parsePositiveInt(attrs.to ?? attrs.end, null),
        startDate: attrs.startdate || attrs.start_date || attrs.since || '',
        endDate: attrs.enddate || attrs.end_date || attrs.until || '',
        raw,
      });
    } else if (tag === 'search_chats') {
      const chatsRaw = attrs.chats || attrs.chat || attrs.in || '';
      const chats = chatsRaw
        ? chatsRaw.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      actions.push({
        type: 'search_chats',
        query: attrs.query || attrs.q || attrs.term || body || '',
        chats,
        limit: Math.min(60, parsePositiveInt(attrs.limit, 25) || 25),
        raw,
      });
    } else if (tag === 'save_summary') {
      actions.push({
        type: 'save_summary',
        chat: attrs.chat || attrs.name || attrs.title || 'General',
        chatId: attrs.id || attrs.chat_id || '',
        range: attrs.range || attrs.scope || 'overall',
        text: body || attrs.text || '',
        raw,
      });
    } else if (tag === 'read_summaries') {
      actions.push({
        type: 'read_summaries',
        chat: attrs.chat || attrs.name || attrs.title || '',
        raw,
      });
    }

    match = pattern.exec(text);
  }

  return actions;
}

/**
 * Detects whether a partially streamed reply is currently inside an unclosed
 * agent XML tag so the UI can show a clean live status instead of raw markup.
 */
export function detectPendingAgentTag(rawText) {
  const text = String(rawText || '');
  const lastLt = text.lastIndexOf('<');
  if (lastLt === -1) return null;
  const tail = text.slice(lastLt);
  for (const tag of ALL_PROTOCOL_TAGS) {
    const startRe = new RegExp(`^<${tag}(?:\\s|\\/|>)`, 'i');
    const partialPrefix = `<${tag}`.slice(0, Math.min(tail.length, tag.length + 1));
    if (tail.length <= tag.length + 1 && `<${tag}`.startsWith(tail.toLowerCase())) {
      return tag;
    }
    if (startRe.test(tail)) {
      const selfClosed = /\/>/.test(tail);
      const closedPair = new RegExp(`<\\/${tag}>`, 'i').test(tail);
      if (!selfClosed && !closedPair) return tag;
    }
    if (partialPrefix === tail.toLowerCase()) {
      return tag;
    }
  }
  return null;
}

/**
 * Removes agent XML tags from text for clean user display.
 * When `isStreaming` is true, also trims trailing incomplete known agent tags.
 */
export function stripAgentXml(rawText, { isStreaming = false } = {}) {
  let cleaned = String(rawText || '');
  if (!cleaned) return '';

  const tagGroup = ALL_PROTOCOL_TAGS.join('|');
  const fullPairOrSelf = new RegExp(
    `<(${tagGroup})(?=\\s|\\/|>)[^>]*?(?:\\/>|>[\\s\\S]*?<\\/\\1>)`,
    'gi',
  );
  cleaned = cleaned.replace(fullPairOrSelf, '');

  if (isStreaming) {
    const lastLt = cleaned.lastIndexOf('<');
    if (lastLt !== -1) {
      const tail = cleaned.slice(lastLt);
      const lowerTail = tail.toLowerCase();
      const matchesKnownStart = ALL_PROTOCOL_TAGS.some((tag) => {
        const prefix = `<${tag}`;
        return prefix.startsWith(lowerTail) || new RegExp(`^<${tag}(?:\\s|\\/|>)`, 'i').test(tail);
      });
      if (matchesKnownStart) {
        cleaned = cleaned.slice(0, lastLt);
      }
    }
  }

  return cleaned
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------------------------------------------------------------------------
// Persistent summary memory (localStorage)
// ---------------------------------------------------------------------------

export function readSavedSummaries() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(SUMMARIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.text === 'string' && item.text.trim());
  } catch {
    return [];
  }
}

function writeSavedSummaries(list) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SUMMARIES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function saveSummaryEntry({ chatId = '', chatTitle = 'General', range = 'overall', text = '' }) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return { entry: null, summaries: readSavedSummaries() };

  const cleanTitle = String(chatTitle || 'General').trim() || 'General';
  const cleanRange = String(range || 'overall').trim() || 'overall';
  const normKey = `${normalizeText(cleanTitle)}::${normalizeText(cleanRange)}`;

  const existing = readSavedSummaries();
  const now = Date.now();
  const entry = {
    id: `sum-${now}-${Math.random().toString(36).slice(2, 6)}`,
    chatId: String(chatId || ''),
    chatTitle: cleanTitle,
    range: cleanRange,
    text: cleanText.slice(0, 1200),
    updatedAt: now,
  };

  const filtered = existing.filter((item) => {
    const itemKey = `${normalizeText(item.chatTitle)}::${normalizeText(item.range)}`;
    return itemKey !== normKey;
  });

  const next = [entry, ...filtered].slice(0, MAX_SAVED_SUMMARIES);
  writeSavedSummaries(next);
  return { entry, summaries: next };
}

export function deleteSummaryEntry(id) {
  const next = readSavedSummaries().filter((item) => item.id !== id);
  writeSavedSummaries(next);
  return next;
}

export function clearSavedSummaries() {
  writeSavedSummaries([]);
  return [];
}

export function formatSummariesForPrompt(summaries, maxChars = 4000) {
  if (!Array.isArray(summaries) || summaries.length === 0) return '';
  const lines = [];
  let used = 0;
  for (const s of summaries) {
    const line = `<summary chat="${s.chatTitle}" range="${s.range || 'overall'}">${s.text}</summary>`;
    if (used + line.length + 1 > maxChars) break;
    lines.push(line);
    used += line.length + 1;
  }
  if (lines.length === 0) return '';
  return `Saved Summaries in Memory (${lines.length} cached; reuse them to avoid re-reading already covered ranges):\n${lines.join('\n')}`;
}

// ---------------------------------------------------------------------------
// Chat directory formatting & matching
// ---------------------------------------------------------------------------

export function formatChatsCatalogForPrompt(availableChats, activeMeta = null, maxChars = 3500) {
  const list = Array.isArray(availableChats) ? availableChats : [];
  if (list.length === 0 && !activeMeta) {
    return 'Available chats: 0 chats loaded in the archive yet.';
  }

  const lines = [`Available chats in archive: ${list.length}`];
  if (activeMeta?.title) {
    lines.push(`Currently open chat: "${activeMeta.title}" (${(activeMeta.messageCount || 0).toLocaleString()} msgs)`);
  }

  let used = lines.join('\n').length;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const parts = [`- "${c.title || 'Untitled'}"`];
    if (c.messageCount !== undefined) parts.push(`${Number(c.messageCount || 0).toLocaleString()} msgs`);
    if (c.firstTs && c.lastTs) {
      parts.push(`${formatDateShort(c.firstTs)}–${formatDateShort(c.lastTs)}`);
    }
    if (c.censored) parts.push('[LOCKED/CENSORED]');
    const line = parts.join(' · ');
    if (used + line.length + 1 > maxChars) {
      lines.push(`...and ${list.length - i} more chats (call <list_chats /> to view full list).`);
      break;
    }
    lines.push(line);
    used += line.length + 1;
  }

  return lines.join('\n');
}

export function matchChatByNameOrId(query, availableChats, id = '') {
  const list = Array.isArray(availableChats) ? availableChats : [];
  if (list.length === 0) return { chat: null, candidates: [] };

  if (id) {
    const byId = list.find((c) => c.id === id);
    if (byId) return { chat: byId, candidates: [] };
  }

  const qRaw = String(query || '').trim();
  if (!qRaw) return { chat: null, candidates: [] };
  const qLower = qRaw.toLowerCase();
  const qNorm = normalizeText(qRaw);

  const exact = list.find((c) => (c.title || '').toLowerCase() === qLower);
  if (exact) return { chat: exact, candidates: [] };

  const normExact = list.find((c) => normalizeText(c.title) === qNorm);
  if (normExact) return { chat: normExact, candidates: [] };

  const partial = list.filter((c) => {
    const titleLower = (c.title || '').toLowerCase();
    const titleNorm = normalizeText(c.title);
    return titleLower.includes(qLower) || (qNorm && titleNorm.includes(qNorm));
  });

  if (partial.length === 1) return { chat: partial[0], candidates: [] };
  if (partial.length > 1) return { chat: partial[0], candidates: partial.slice(0, 6) };

  // Fallback token overlap match
  const tokens = qNorm.split(' ').filter((t) => t.length >= 2);
  if (tokens.length > 0) {
    const scored = list
      .map((c) => {
        const titleNorm = normalizeText(c.title);
        let hits = 0;
        for (const t of tokens) {
          if (titleNorm.includes(t)) hits += 1;
        }
        return { chat: c, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits);
    if (scored.length > 0) {
      return { chat: scored[0].chat, candidates: scored.slice(0, 5).map((x) => x.chat) };
    }
  }

  return { chat: null, candidates: [] };
}

// ---------------------------------------------------------------------------
// Tool executors
// ---------------------------------------------------------------------------

export function executeListChats(availableChats) {
  const list = Array.isArray(availableChats) ? availableChats : [];
  if (list.length === 0) {
    return {
      ok: true,
      label: 'Listed chats',
      detail: 'No chats loaded in archive',
      resultXml: '<tool_result tool="list_chats" total="0">No chats are currently loaded.</tool_result>',
    };
  }

  const lines = list.map((c, idx) => {
    const range = c.firstTs && c.lastTs ? ` | ${formatDateShort(c.firstTs)} to ${formatDateShort(c.lastTs)}` : '';
    const lockFlag = c.censored ? ' | LOCKED/CENSORED' : '';
    return `${idx + 1}. id="${c.id}" name="${c.title || 'Untitled'}" | ${Number(c.messageCount || 0).toLocaleString()} msgs${range}${lockFlag}`;
  });

  return {
    ok: true,
    label: `Listed ${list.length} chats`,
    detail: `Returned directory of ${list.length} archive chats`,
    resultXml: `<tool_result tool="list_chats" total="${list.length}">\n${lines.join('\n')}\n</tool_result>`,
  };
}

async function resolveChatPayload({ chatEntry, activeMeta, activeMessages, loadChatMessages }) {
  if (activeMeta && Array.isArray(activeMessages) && chatEntry.id === activeMeta.id) {
    return { meta: activeMeta, messages: activeMessages, censored: false };
  }
  if (chatEntry.censored) {
    return { meta: chatEntry, messages: [], censored: true };
  }
  if (typeof loadChatMessages !== 'function') {
    throw new Error('Chat loader is not available in this view.');
  }
  const loaded = await loadChatMessages(chatEntry.id);
  if (!loaded) {
    throw new Error(`Could not load "${chatEntry.title}".`);
  }
  return loaded;
}

function parseDateBoundary(str, endOfDay = false) {
  if (!str) return null;
  const parsed = Date.parse(endOfDay ? `${str}T23:59:59.999` : `${str}T00:00:00.000`);
  if (!Number.isFinite(parsed)) return null;
  return parsed;
}

export async function executeReadChat({
  action,
  availableChats,
  loadChatMessages,
  activeMeta = null,
  activeMessages = null,
  maxChars = 9000,
}) {
  const targetQuery = action.name || action.id || activeMeta?.title || '';
  let chatEntry;
  let candidates = [];

  if (!action.name && !action.id && activeMeta) {
    chatEntry = activeMeta;
  } else {
    const matched = matchChatByNameOrId(action.name, availableChats, action.id);
    ({ chat: chatEntry, candidates } = matched);
  }

  if (!chatEntry) {
    return {
      ok: false,
      label: `Chat not found: "${targetQuery}"`,
      detail: 'Try <list_chats /> to see exact names',
      resultXml: `<tool_result tool="read_chat" error="not_found">No chat matched "${targetQuery}". Call <list_chats /> to inspect exact chat names.</tool_result>`,
    };
  }

  const payload = await resolveChatPayload({ chatEntry, activeMeta, activeMessages, loadChatMessages });
  if (payload.censored) {
    return {
      ok: true,
      label: `Skipped locked chat "${chatEntry.title}"`,
      detail: `Locked/censored (${Number(chatEntry.messageCount || 0).toLocaleString()} msgs)`,
      resultXml: `<tool_result tool="read_chat" chat="${chatEntry.title}" locked="true">This chat is locked/censored (${Number(chatEntry.messageCount || 0).toLocaleString()} messages) and its message contents cannot be read.</tool_result>`,
    };
  }

  const allMessages = Array.isArray(payload.messages) ? payload.messages : [];
  const startTs = parseDateBoundary(action.startDate, false);
  const endTs = parseDateBoundary(action.endDate, true);

  let indexed = [];
  for (let i = 0; i < allMessages.length; i++) {
    const m = allMessages[i];
    if (!m || m.type === 'System' || m.type === 'Reaction') continue;
    if (startTs !== null && (!m.timestamp || m.timestamp < startTs)) continue;
    if (endTs !== null && (!m.timestamp || m.timestamp > endTs)) continue;
    indexed.push({ index1: i + 1, msg: m });
  }

  if (action.from !== null || action.to !== null) {
    const startIdx = action.from || 1;
    const endIdx = action.to || Math.min(allMessages.length, startIdx + 99);
    indexed = indexed.filter((item) => item.index1 >= startIdx && item.index1 <= endIdx);
  } else if (startTs === null && endTs === null && indexed.length > 120) {
    // Default slice: first 100 readable messages if no range specified
    indexed = indexed.slice(0, 100);
  }

  const lines = [];
  let usedChars = 0;
  let firstReadIdx = null;
  let lastReadIdx = null;
  let truncated = false;

  for (const item of indexed) {
    const desc = describeSingleMessage(item.msg);
    if (!desc) continue;
    const line = `#${item.index1} ${desc}`;
    if (usedChars + line.length + 1 > maxChars) {
      truncated = true;
      break;
    }
    lines.push(line);
    usedChars += line.length + 1;
    if (firstReadIdx === null) firstReadIdx = item.index1;
    lastReadIdx = item.index1;
  }

  const rangeStr = firstReadIdx !== null && lastReadIdx !== null ? `${firstReadIdx}-${lastReadIdx}` : 'empty';
  const noteParts = [];
  if (candidates.length > 1) {
    noteParts.push(`Matched "${chatEntry.title}" (other similar: ${candidates.slice(1).map((c) => c.title).join(', ')}).`);
  }
  if (truncated) {
    noteParts.push(`Output capped at char budget. Continue with <read_chat name="${chatEntry.title}" from="${lastReadIdx + 1}" to="${lastReadIdx + 100}" />.`);
  }

  return {
    ok: true,
    chatId: chatEntry.id,
    chatTitle: chatEntry.title,
    readRange: rangeStr,
    label: `Read "${chatEntry.title}" (${rangeStr})`,
    detail: `Loaded ${lines.length} of ${allMessages.length.toLocaleString()} msgs${truncated ? ' · more available' : ''}`,
    resultXml: [
      `<tool_result tool="read_chat" chat="${chatEntry.title}" total_messages="${allMessages.length}" range="${rangeStr}" returned="${lines.length}" truncated="${truncated}">`,
      noteParts.length > 0 ? noteParts.join(' ') : null,
      lines.length > 0 ? lines.join('\n') : '(No readable messages in that range.)',
      '</tool_result>',
    ].filter(Boolean).join('\n'),
  };
}

export async function executeSearchChats({
  action,
  availableChats,
  loadChatMessages,
  activeMeta = null,
  activeMessages = null,
  onProgress,
  signal,
  maxChars = 9000,
}) {
  const query = String(action.query || '').trim();
  if (!query) {
    return {
      ok: false,
      label: 'Search missing query',
      detail: 'No query provided',
      resultXml: '<tool_result tool="search_chats" error="missing_query">Provide query="..." to search chats.</tool_result>',
    };
  }

  let list = [];
  if (Array.isArray(availableChats) && availableChats.length > 0) {
    list = availableChats;
  } else if (activeMeta) {
    list = [activeMeta];
  }

  let targets = list;
  const unresolvedNames = [];

  if (action.chats && action.chats.length > 0) {
    targets = [];
    const seen = new Set();
    for (const rawName of action.chats) {
      const { chat } = matchChatByNameOrId(rawName, list);
      if (chat && !seen.has(chat.id)) {
        seen.add(chat.id);
        targets.push(chat);
      } else if (!chat) {
        unresolvedNames.push(rawName);
      }
    }
  }

  if (targets.length === 0) {
    return {
      ok: false,
      label: `Search found no matching chats`,
      detail: unresolvedNames.length > 0 ? `Unknown: ${unresolvedNames.join(', ')}` : 'No chats available',
      resultXml: `<tool_result tool="search_chats" query="${query}" hits="0">No chats matched filter: ${unresolvedNames.join(', ') || 'none'}.</tool_result>`,
    };
  }

  const qLower = query.toLowerCase();
  const terms = normalizeText(query).split(' ').filter((t) => t.length >= 2);
  const hits = [];
  const skippedLocked = [];
  let scannedCount = 0;

  for (let i = 0; i < targets.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    const chatEntry = targets[i];
    onProgress?.(i + 1, targets.length, chatEntry.title || 'Chat');

    if (chatEntry.censored) {
      skippedLocked.push(chatEntry.title);
      continue;
    }

    let payload;
    try {
      payload = await resolveChatPayload({ chatEntry, activeMeta, activeMessages, loadChatMessages });
    } catch {
      continue;
    }

    if (!payload || payload.censored || !Array.isArray(payload.messages)) continue;
    scannedCount += 1;

    const msgs = payload.messages;
    let chatHits = 0;
    for (let mIdx = 0; mIdx < msgs.length; mIdx++) {
      const m = msgs[mIdx];
      if (!m || m.type === 'System' || m.type === 'Reaction') continue;
      const content = (m.content || '').toLowerCase();
      if (!content) continue;
      const sender = (m.sender || '').toLowerCase();
      const exactMatch = content.includes(qLower) || sender.includes(qLower);
      let multiMatch = false;
      if (!exactMatch && terms.length >= 2) {
        multiMatch = terms.every((t) => content.includes(t) || sender.includes(t));
      }
      if (exactMatch || multiMatch) {
        const desc = describeSingleMessage(m);
        if (desc) {
          hits.push({
            chatTitle: chatEntry.title,
            index1: mIdx + 1,
            timestamp: m.timestamp || 0,
            exact: exactMatch,
            line: `[${chatEntry.title} #${mIdx + 1}] ${desc}`,
          });
          chatHits += 1;
          if (chatHits >= 12) break;
        }
      }
    }
  }

  hits.sort((a, b) => {
    if (a.exact !== b.exact) return a.exact ? -1 : 1;
    return b.timestamp - a.timestamp;
  });

  const maxHits = Math.min(action.limit || 25, hits.length);
  const outLines = [];
  let used = 0;
  for (let i = 0; i < maxHits; i++) {
    const { line } = hits[i];
    if (used + line.length + 1 > maxChars) break;
    outLines.push(line);
    used += line.length + 1;
  }

  const notes = [];
  if (skippedLocked.length > 0) notes.push(`Skipped locked chats: ${skippedLocked.join(', ')}.`);
  if (unresolvedNames.length > 0) notes.push(`Unmatched chat filters: ${unresolvedNames.join(', ')}.`);

  const scopeLabel = action.chats?.length ? action.chats.join(', ') : `all ${scannedCount} chats`;
  return {
    ok: true,
    label: `Searched "${query}" in ${scopeLabel}`,
    detail: `Found ${hits.length} hit${hits.length === 1 ? '' : 's'} across ${scannedCount} chat${scannedCount === 1 ? '' : 's'}${outLines.length < hits.length ? ` (showing top ${outLines.length})` : ''}`,
    resultXml: [
      `<tool_result tool="search_chats" query="${query}" scanned_chats="${scannedCount}" total_hits="${hits.length}" shown="${outLines.length}">`,
      notes.length > 0 ? notes.join(' ') : null,
      outLines.length > 0 ? outLines.join('\n') : '(No matching messages found.)',
      '</tool_result>',
    ].filter(Boolean).join('\n'),
  };
}
