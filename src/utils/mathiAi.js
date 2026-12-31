/**
 * Mathi AI (parody of Meta AI) multi-router keyless fallback client.
 *
 * Chains free OpenAI-compatible endpoints so rate limits (429), downtime,
 * CORS errors, or empty responses automatically fall back to the next router:
 *   1. Kilo AI Gateway (`https://ai-gateway.kilo.ai/api/v1` + fallback host)
 *   2. LLM7.io (`https://api.llm7.io/v1`)
 *   3. GPT4Free Public (`https://g4f.space/api/auto`)
 *   4. Pollinations.ai via G4F proxy (`https://g4f.space/api/pollinations`)
 *
 * Also loads standalone `/PROMPT.md` with `cache: 'no-store'` and forwards
 * it seamlessly in the system prompt alongside the app's grounding rules.
 * Never returns mock/fake AI responses.
 */

export const AUTO_MODEL_MODE = 'auto';

export const FREE_AI_CHAIN = [
  {
    id: 'kilo-primary',
    provider: 'Kilo AI',
    url: 'https://ai-gateway.kilo.ai/api/v1/chat/completions',
    dummyKey: '',
    model: 'kilo-auto/free',
    supportsUserKey: true,
  },
  {
    id: 'kilo-secondary',
    provider: 'Kilo AI',
    url: 'https://api.kilo.ai/api/gateway/chat/completions',
    dummyKey: '',
    model: 'kilo-auto/free',
    supportsUserKey: true,
  },
  {
    id: 'llm7-gpt-oss',
    provider: 'LLM7.io',
    url: 'https://api.llm7.io/v1/chat/completions',
    dummyKey: 'unused',
    model: 'gpt-oss-120b',
  },
  {
    id: 'llm7-codestral',
    provider: 'LLM7.io',
    url: 'https://api.llm7.io/v1/chat/completions',
    dummyKey: 'unused',
    model: 'codestral',
  },
  {
    id: 'llm7-qwen',
    provider: 'LLM7.io',
    url: 'https://api.llm7.io/v1/chat/completions',
    dummyKey: 'unused',
    model: 'qwen',
  },
  {
    id: 'llm7-deepseek',
    provider: 'LLM7.io',
    url: 'https://api.llm7.io/v1/chat/completions',
    dummyKey: 'unused',
    model: 'deepseek',
  },
  {
    id: 'g4f-auto',
    provider: 'GPT4Free Auto',
    url: 'https://g4f.space/api/auto/chat/completions',
    dummyKey: 'secret',
    model: 'gpt-oss-120b',
  },
  {
    id: 'g4f-pollinations-openai',
    provider: 'Pollinations (G4F)',
    url: 'https://g4f.space/api/pollinations/chat/completions',
    dummyKey: 'none',
    model: 'openai',
  },
  {
    id: 'g4f-pollinations-qwen',
    provider: 'Pollinations (G4F)',
    url: 'https://g4f.space/api/pollinations/chat/completions',
    dummyKey: 'none',
    model: 'qwen-coder',
  },
  {
    id: 'g4f-pollinations-deepseek',
    provider: 'Pollinations (G4F)',
    url: 'https://g4f.space/api/pollinations/chat/completions',
    dummyKey: 'none',
    model: 'deepseek',
  },
];

export const DEFAULT_MODEL_LABEL = 'Kilo Auto + Free Chain';
const MATHI_SETTINGS_KEY = 'rishikesh_files_mathi_ai_settings';

const BASE_MATHI_PROMPT = [
  'You are Mathi AI — a witty, playful, and genuinely helpful parody of Meta AI living inside THE_RISHIKESH_FILES.',
  'Keep replies crisp, warm, and easy to scan on a mobile screen.',
  'When chat excerpts are supplied, answer strictly from those real messages and honestly say when something is not shown in the excerpts.',
].join('\n');

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her',
  'was', 'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man',
  'new', 'now', 'old', 'see', 'two', 'way', 'who', 'did', 'its', 'let', 'put',
  'say', 'she', 'too', 'use', 'this', 'that', 'with', 'have', 'from', 'they',
  'will', 'would', 'there', 'their', 'what', 'about', 'which', 'when', 'make',
  'like', 'time', 'just', 'know', 'take', 'into', 'your', 'some', 'them',
  'then', 'than', 'been', 'were', 'also', 'chat', 'tell', 'give', 'show',
  'find', 'list', 'please', 'does', 'could', 'should', 'much', 'many', 'any',
]);

export function readMathiSettings() {
  try {
    const raw = window.localStorage.getItem(MATHI_SETTINGS_KEY);
    if (!raw) return { preferredModel: AUTO_MODEL_MODE, apiKey: '' };
    const parsed = JSON.parse(raw);
    return {
      preferredModel: typeof parsed?.preferredModel === 'string' && parsed.preferredModel.trim()
        ? parsed.preferredModel.trim()
        : AUTO_MODEL_MODE,
      apiKey: typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '',
    };
  } catch {
    return { preferredModel: AUTO_MODEL_MODE, apiKey: '' };
  }
}

export function writeMathiSettings({ preferredModel, apiKey }) {
  try {
    const payload = {
      preferredModel: (preferredModel || '').trim() || AUTO_MODEL_MODE,
      apiKey: (apiKey || '').trim(),
    };
    window.localStorage.setItem(MATHI_SETTINGS_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

/**
 * Loads standalone `/PROMPT.md` with `cache: 'no-store'` so edits to the
 * root `PROMPT.md` file are forwarded seamlessly without stale caching.
 */
export async function loadPromptMd(signal) {
  try {
    const response = await fetch('./PROMPT.md', { cache: 'no-store', signal });
    if (!response.ok) return { text: '', loaded: false };
    const raw = await response.text();
    const cleaned = raw.replace(/<!--[\s\S]*?-->/g, '').trim();
    return { text: cleaned, loaded: cleaned.length > 0 };
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    return { text: '', loaded: false };
  }
}

/**
 * Queries live active model IDs on LLM7.io (`GET /v1/models`).
 */
export async function fetchLlm7Models(signal) {
  const response = await fetch('https://api.llm7.io/v1/models', { signal });
  if (!response.ok) {
    throw new Error(`Could not fetch LLM7 models (${response.status}).`);
  }
  const data = await response.json();
  const list = Array.isArray(data?.data) ? data.data : [];
  return list
    .map((item) => (typeof item?.id === 'string' ? item.id.trim() : ''))
    .filter(Boolean);
}

/**
 * Combines the built-in Mathi AI grounding prompt, live standalone `PROMPT.md`,
 * and optional real chat excerpts into a single clean system message.
 */
export function composeMathiSystemPrompt({
  promptMdText = '',
  chatContext = '',
  agentPrompt = '',
  chatsCatalog = '',
  summariesContext = '',
} = {}) {
  const sections = [BASE_MATHI_PROMPT];
  const custom = (promptMdText || '').trim();
  if (custom) {
    sections.push(`Standalone instructions from PROMPT.md:\n${custom}`);
  }
  const agent = (agentPrompt || '').trim();
  if (agent) {
    sections.push(agent);
  }
  const catalog = (chatsCatalog || '').trim();
  if (catalog) {
    sections.push(catalog);
  }
  const summaries = (summariesContext || '').trim();
  if (summaries) {
    sections.push(summaries);
  }
  const context = (chatContext || '').trim();
  if (context) {
    sections.push(context);
  }
  return sections.join('\n\n');
}

function formatMsgDate(ts) {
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

function describeMessage(msg) {
  const parts = [];
  const text = (msg.content || '').replace(/\s+/g, ' ').trim();
  if (text) parts.push(text.slice(0, 320));
  if (msg.isUnsent) parts.push('[unsent message]');
  if (msg.photos?.length) parts.push(msg.photos.length > 1 ? `[${msg.photos.length} photos]` : '[photo]');
  if (msg.videos?.length) parts.push(msg.videos.length > 1 ? `[${msg.videos.length} videos]` : '[video]');
  if (msg.audioFiles?.length) parts.push('[voice note]');
  if (msg.sticker) parts.push('[sticker]');
  if (msg.share?.link || msg.share?.text || msg.share?.shareText) {
    parts.push(`[shared link: ${(msg.share.text || msg.share.shareText || msg.share.link || '').slice(0, 120)}]`);
  }
  if (msg.isCall) parts.push('[call]');
  if (parts.length === 0) return '';
  const sender = msg.sender || 'Unknown';
  const when = formatMsgDate(msg.timestamp);
  return when ? `[${when}] ${sender}: ${parts.join(' ')}` : `${sender}: ${parts.join(' ')}`;
}

function extractKeywords(text) {
  const words = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return [...new Set(words)].slice(0, 10);
}

/**
 * Builds a compact, token-safe context string (default 12k chars so keyless
 * gateways with 8k-32k silent context caps don't truncate important hits).
 */
export function buildChatContext(meta, messages, question = '', maxChars = 12000) {
  const safeMessages = Array.isArray(messages) ? messages : [];
  const totalCount = safeMessages.length;
  const senderCounts = new Map();
  let photoCount = 0;
  let videoCount = 0;
  let audioCount = 0;

  for (const m of safeMessages) {
    if (m.type === 'System' || m.type === 'Reaction') continue;
    const who = m.sender || 'Unknown';
    senderCounts.set(who, (senderCounts.get(who) || 0) + 1);
    photoCount += m.photos?.length || 0;
    videoCount += m.videos?.length || 0;
    audioCount += m.audioFiles?.length || 0;
  }

  const rankedSenders = [...senderCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => `${name} (${count.toLocaleString()} msgs)`)
    .join(', ');

  const firstTs = meta?.firstTs ?? safeMessages[0]?.timestamp ?? null;
  const lastTs = meta?.lastTs ?? safeMessages[totalCount - 1]?.timestamp ?? null;
  const headerLines = [
    `Chat title: ${meta?.title || 'Untitled chat'}`,
    `Participants: ${(meta?.participants || []).join(', ') || 'Unknown'}`,
    meta?.you ? `User ("you"): ${meta.you}` : null,
    `Total messages in chat: ${totalCount.toLocaleString()}`,
    rankedSenders ? `Message counts: ${rankedSenders}` : null,
    firstTs && lastTs ? `Date range: ${formatMsgDate(firstTs)} to ${formatMsgDate(lastTs)}` : null,
    `Media totals: ${photoCount} photos, ${videoCount} videos, ${audioCount} voice notes`,
  ].filter(Boolean);

  const header = headerLines.join('\n');
  const budget = Math.max(2000, maxChars - header.length - 200);

  const keywords = extractKeywords(question);
  const keywordRanked = [];
  const chosenSet = new Set();
  const chosenEntries = [];
  let usedChars = 0;

  const tryAddIndex = (idx, maxAllowed = budget) => {
    if (chosenSet.has(idx)) return false;
    const m = safeMessages[idx];
    if (!m || m.type === 'System' || m.type === 'Reaction') return false;
    const line = describeMessage(m);
    if (!line) return false;
    const cost = line.length + 1;
    if (usedChars + cost > maxAllowed) return false;
    chosenSet.add(idx);
    chosenEntries.push({ idx, line });
    usedChars += cost;
    return true;
  };

  // Reserve up to 50% of budget for exact keyword matches so old hits stay in context
  if (keywords.length > 0) {
    for (let i = 0; i < safeMessages.length; i++) {
      const m = safeMessages[i];
      if (m.type === 'System' || m.type === 'Reaction') continue;
      const lower = (m.content || '').toLowerCase();
      if (!lower) continue;
      let score = 0;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += 1;
      }
      if (score > 0) keywordRanked.push({ idx: i, score });
    }
    keywordRanked.sort((a, b) => b.score - a.score || b.idx - a.idx);
    const keywordBudget = Math.floor(budget * 0.5);
    for (const hit of keywordRanked.slice(0, 80)) {
      tryAddIndex(hit.idx, keywordBudget);
    }
  }

  for (let i = totalCount - 1; i >= Math.max(0, totalCount - 120); i--) {
    tryAddIndex(i, budget);
  }

  if (usedChars < budget && totalCount > 120) {
    const step = Math.max(1, Math.floor((totalCount - 120) / 40));
    for (let i = totalCount - 121; i >= 0; i -= step) {
      tryAddIndex(i, budget);
    }
  }

  chosenEntries.sort((a, b) => a.idx - b.idx);
  const lines = chosenEntries.map((entry) => entry.line);

  const contextText = `${header}\n\nSelected conversation excerpts (${lines.length} of ${totalCount} messages, chronological):\n${lines.join('\n')}`;
  return {
    contextText,
    includedCount: lines.length,
    totalCount,
  };
}

function extractReplyText(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : (part?.text || '')))
      .join('')
      .trim();
  }
  return '';
}

function buildOrderedChain(preferredModel) {
  const trimmed = (preferredModel || '').trim();
  if (!trimmed || trimmed === AUTO_MODEL_MODE) {
    return FREE_AI_CHAIN;
  }

  const exactMatches = FREE_AI_CHAIN.filter((ep) => ep.model.toLowerCase() === trimmed.toLowerCase());
  const others = FREE_AI_CHAIN.filter((ep) => ep.model.toLowerCase() !== trimmed.toLowerCase());
  if (exactMatches.length > 0) {
    return [...exactMatches, ...others];
  }

  // Try custom model ID on LLM7 first, then fall back across the full chain
  const customFirst = {
    id: `custom-llm7-${trimmed}`,
    provider: 'LLM7.io',
    url: 'https://api.llm7.io/v1/chat/completions',
    dummyKey: 'unused',
    model: trimmed,
  };
  return [customFirst, ...FREE_AI_CHAIN];
}

function extractDeltaText(chunk) {
  const delta = chunk?.choices?.[0]?.delta?.content;
  if (typeof delta === 'string') return delta;
  if (Array.isArray(delta)) {
    return delta
      .map((part) => (typeof part === 'string' ? part : (part?.text || '')))
      .join('');
  }
  const msgContent = chunk?.choices?.[0]?.message?.content;
  if (typeof msgContent === 'string') return msgContent;
  const legacyText = chunk?.choices?.[0]?.text;
  if (typeof legacyText === 'string') return legacyText;
  return '';
}

async function readSseStream(response, onToken) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let reportedModel = '';

  const processLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line || line.startsWith(':')) return;
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    try {
      const parsed = JSON.parse(payload);
      if (parsed?.model && !reportedModel) reportedModel = parsed.model;
      const delta = extractDeltaText(parsed);
      if (delta) {
        fullText += delta;
        onToken?.(fullText, delta);
      }
    } catch {
      // Ignore partial or non-JSON keepalive lines
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      processLine(line);
    }
  }
  if (buffer.trim()) {
    processLine(buffer);
  }

  return { text: fullText.trim(), model: reportedModel };
}

/**
 * Walks the free keyless AI router chain automatically on rate limits,
 * server errors, auth walls, empty replies, or network/CORS failures.
 * Streams tokens in real time when `onToken` is provided, with seamless
 * fallback to non-streaming JSON if a provider doesn't support SSE.
 */
export async function askMathiAi({
  messages,
  preferredModel = AUTO_MODEL_MODE,
  apiKey = '',
  signal,
  onAttempt,
  onToken,
}) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error('No messages to send to Mathi AI.');
  }

  const chain = buildOrderedChain(preferredModel);
  const trimmedUserKey = (apiKey || '').trim();
  const attemptedErrors = [];
  const wantsStream = typeof onToken === 'function';

  const requestOnce = async (ep, headers, useStream) => {
    const response = await fetch(ep.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: ep.model,
        messages,
        temperature: 0.5,
        ...(useStream ? { stream: true } : {}),
      }),
      signal,
    });

    if (!response.ok) {
      let detail = '';
      try {
        const errJson = await response.json();
        detail = errJson?.error?.message || errJson?.message || '';
      } catch {
        // Ignore non-JSON error bodies
      }
      return {
        ok: false,
        status: response.status,
        error: `HTTP ${response.status}${detail ? ` - ${detail}` : ''}`,
      };
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (useStream && response.body && !contentType.includes('application/json')) {
      const streamed = await readSseStream(response, onToken);
      if (streamed.text) {
        return { ok: true, text: streamed.text, model: streamed.model || ep.model };
      }
      return { ok: false, status: 200, error: 'empty stream response' };
    }

    const rawText = await response.text();
    if (useStream && rawText.trimStart().startsWith('data:')) {
      let acc = '';
      let { model } = ep;
      for (const rawLine of rawText.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload);
          if (parsed?.model) ({ model } = parsed);
          const delta = extractDeltaText(parsed);
          if (delta) acc += delta;
        } catch {
          // Ignore malformed SSE line
        }
      }
      const trimmed = acc.trim();
      if (trimmed) {
        onToken?.(trimmed, trimmed);
        return { ok: true, text: trimmed, model };
      }
      return { ok: false, status: 200, error: 'empty SSE response' };
    }

    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      return { ok: false, status: 200, error: 'invalid JSON response' };
    }

    const text = extractReplyText(data);
    if (!text) {
      return { ok: false, status: 200, error: 'empty response' };
    }
    onToken?.(text, text);
    return { ok: true, text, model: data?.model || ep.model };
  };

  for (let i = 0; i < chain.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    const ep = chain[i];
    onAttempt?.({
      provider: ep.provider,
      model: ep.model,
      index: i + 1,
      total: chain.length,
    });

    const headers = {
      'Content-Type': 'application/json',
    };
    const token = ep.supportsUserKey && trimmedUserKey ? trimmedUserKey : ep.dummyKey;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      let res = await requestOnce(ep, headers, wantsStream);
      // If streaming failed on a model/gateway quirk before returning content, retry non-streaming once.
      if (!res.ok && wantsStream && (res.status === 400 || res.status === 422 || res.error.includes('empty'))) {
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        res = await requestOnce(ep, headers, false);
      }

      if (!res.ok) {
        attemptedErrors.push(`${ep.provider} (${ep.model}): ${res.error}`);
        continue;
      }

      return {
        text: res.text,
        model: res.model,
        provider: ep.provider,
        endpoint: ep.url,
        fallbackUsed: i > 0,
      };
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      const reason = err instanceof TypeError ? 'network/CORS error' : (err?.message || 'failed');
      attemptedErrors.push(`${ep.provider} (${ep.model}): ${reason}`);
    }
  }

  const lastReason = attemptedErrors[attemptedErrors.length - 1] || 'unknown error';
  throw new Error(
    `All ${chain.length} free AI router endpoints were unavailable or rate-limited. Last error: ${lastReason}`,
  );
}
