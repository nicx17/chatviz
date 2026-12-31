import { useState, useRef, useEffect, useCallback } from 'react';
import {
  X,
  ArrowLeft,
  Send,
  Settings,
  Trash2,
  Square,
  Copy,
  Check,
  AlertCircle,
  RefreshCw,
  FileText,
  ShieldAlert,
  BookmarkCheck,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import MathiAiRing from './MathiAiRing.jsx';
import MathiStepBox from './MathiStepBox.jsx';
import {
  AUTO_MODEL_MODE,
  DEFAULT_MODEL_LABEL,
  buildChatContext,
  composeMathiSystemPrompt,
  askMathiAi,
  loadPromptMd,
  fetchLlm7Models,
  readMathiSettings,
  writeMathiSettings,
} from '../utils/mathiAi.js';
import {
  MATHI_AGENT_PROTOCOL_PROMPT,
  parseAgentActions,
  detectPendingAgentTag,
  stripAgentXml,
  readSavedSummaries,
  saveSummaryEntry,
  deleteSummaryEntry,
  clearSavedSummaries,
  formatSummariesForPrompt,
  formatChatsCatalogForPrompt,
  executeListChats,
  executeReadChat,
  executeSearchChats,
} from '../utils/mathiAgent.js';

const MAX_AGENT_STEPS = 8;

const CHAT_STARTER_PROMPTS = [
  'Read & save a summary of this chat',
  'Search this chat for plans & dates',
  'Read the first 100 messages step by step',
  'List all other chats in the archive',
];

const STANDALONE_STARTER_PROMPTS = [
  'List all chats and summarize the archive',
  'Search all chats for Rishikesh plans',
  'Read the top chat step by step and save a summary',
  'Check saved chat summaries',
];

const QUICK_MODELS = [
  { id: AUTO_MODEL_MODE, label: 'Auto (Kilo first)' },
  { id: 'kilo-auto/free', label: 'kilo-auto/free' },
  { id: 'gpt-oss-120b', label: 'gpt-oss-120b' },
  { id: 'codestral', label: 'codestral' },
  { id: 'qwen', label: 'qwen' },
  { id: 'deepseek', label: 'deepseek' },
  { id: 'openai', label: 'openai (G4F)' },
  { id: 'qwen-coder', label: 'qwen-coder' },
];

function labelForPendingTag(tag) {
  switch (tag) {
    case 'list_chats':
      return 'Preparing to list archive chats…';
    case 'read_chat':
      return 'Choosing chat range to read…';
    case 'search_chats':
      return 'Preparing multi-chat search…';
    case 'save_summary':
      return 'Writing summary to memory…';
    case 'read_summaries':
      return 'Checking saved summaries…';
    case 'phase':
      return 'Planning next phase…';
    default:
      return 'Working on next step…';
  }
}

/**
 * Mathi AI (parody of Meta AI) interface with step-by-step XML agent actions,
 * real-time token streaming, AI Studio-style phase progress box, and persistent
 * summary memory across turns.
 */
export default function AskAiSheet({
  meta = null,
  messages = null,
  history,
  onHistoryChange,
  onClose,
  variant = 'sheet',
  availableChats = [],
  onLoadChatMessages = null,
}) {
  const isChatScoped = Boolean(meta && Array.isArray(messages));
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [attemptLabel, setAttemptLabel] = useState('');
  const [liveSteps, setLiveSteps] = useState([]);
  const [streamingText, setStreamingText] = useState('');
  const [activePhaseLabel, setActivePhaseLabel] = useState('');
  const [error, setError] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryDrawerOpen, setMemoryDrawerOpen] = useState(false);
  const [savedSummaries, setSavedSummaries] = useState(readSavedSummaries);
  const [settings, setSettings] = useState(readMathiSettings);
  const [copiedId, setCopiedId] = useState(null);
  const [lastScope, setLastScope] = useState(null);
  const [promptInfo, setPromptInfo] = useState({ text: '', loaded: false, checked: false });
  const [liveModels, setLiveModels] = useState([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState(null);
  const abortRef = useRef(null);
  const listEndRef = useRef(null);

  const refreshPromptMd = useCallback(async () => {
    const res = await loadPromptMd();
    setPromptInfo({ text: res.text, loaded: res.loaded, checked: true });
    return res.text;
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadPromptMd().then((res) => {
      if (!cancelled) {
        setPromptInfo({ text: res.text, loaded: res.loaded, checked: true });
      }
    }).catch(() => {
      if (!cancelled) {
        setPromptInfo({ text: '', loaded: false, checked: true });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history.length, loading, liveSteps.length, streamingText]);

  useEffect(() => () => {
    abortRef.current?.abort();
  }, []);

  const updateSettings = useCallback((patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      writeMathiSettings(next);
      return next;
    });
  }, []);

  const handleLoadLiveModels = useCallback(async () => {
    setLoadingModels(true);
    setModelsError(null);
    try {
      const ids = await fetchLlm7Models();
      setLiveModels(ids.slice(0, 16));
      if (ids.length === 0) setModelsError('No active models returned by LLM7.io.');
    } catch (err) {
      setModelsError(err?.message || 'Could not query LLM7.io models.');
    } finally {
      setLoadingModels(false);
    }
  }, []);

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setAttemptLabel('');
    setStreamingText('');
    setActivePhaseLabel('');
  }, []);

  const handleSend = useCallback(async (rawText) => {
    const prompt = (rawText ?? input).trim();
    if (!prompt || loading) return;

    setError(null);
    setInput('');
    setLiveSteps([]);
    setStreamingText('');
    setActivePhaseLabel('Starting…');

    const userMsg = { id: `u-${Date.now()}`, role: 'user', text: prompt };
    const nextHistory = [...history, userMsg];
    onHistoryChange(nextHistory);

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setAttemptLabel('Loading PROMPT.md…');

    const accumulatedSteps = [];
    const pushStep = (step) => {
      accumulatedSteps.push(step);
      setLiveSteps([...accumulatedSteps]);
    };
    const patchStep = (stepId, patch) => {
      const idx = accumulatedSteps.findIndex((s) => s.id === stepId);
      if (idx !== -1) {
        accumulatedSteps[idx] = { ...accumulatedSteps[idx], ...patch };
        setLiveSteps([...accumulatedSteps]);
      }
    };

    try {
      const latestPromptRes = await loadPromptMd(controller.signal);
      setPromptInfo({ text: latestPromptRes.text, loaded: latestPromptRes.loaded, checked: true });

      let chatContext = '';
      if (isChatScoped) {
        const ctx = buildChatContext(meta, messages, prompt, 8000);
        chatContext = ctx.contextText;
        setLastScope({ includedCount: ctx.includedCount, totalCount: ctx.totalCount });
      } else {
        setLastScope(null);
      }

      const chatsCatalog = formatChatsCatalogForPrompt(availableChats, isChatScoped ? meta : null);
      let currentSummaries = readSavedSummaries();
      setSavedSummaries(currentSummaries);

      const recentTurns = nextHistory
        .slice(-10)
        .map((item) => ({
          role: item.role,
          content: item.text,
        }));

      const loopMessages = [...recentTurns];
      let finalReplyMeta = { model: '', provider: '', fallbackUsed: false };
      let finalDisplayText = '';
      let summariesSavedCount = 0;
      let stepSeq = 0;

      for (let round = 1; round <= MAX_AGENT_STEPS; round++) {
        if (controller.signal.aborted) {
          throw new DOMException('Cancelled', 'AbortError');
        }

        const systemMessage = {
          role: 'system',
          content: composeMathiSystemPrompt({
            promptMdText: latestPromptRes.text,
            agentPrompt: MATHI_AGENT_PROTOCOL_PROMPT,
            chatsCatalog,
            summariesContext: formatSummariesForPrompt(currentSummaries),
            chatContext,
          }),
        };

        const phaseLabel = round === 1 ? 'Phase 1 · Thinking' : `Phase ${round} · Analyzing results`;
        setActivePhaseLabel(phaseLabel);
        setStreamingText('');

        const reply = await askMathiAi({
          messages: [systemMessage, ...loopMessages],
          preferredModel: settings.preferredModel,
          apiKey: settings.apiKey,
          signal: controller.signal,
          onAttempt: ({ provider, model, index, total }) => {
            setAttemptLabel(`Trying ${model} · ${provider} (${index}/${total})…`);
          },
          onToken: (partialFull) => {
            const visible = stripAgentXml(partialFull, { isStreaming: true });
            setStreamingText(visible);
            const pendingTag = detectPendingAgentTag(partialFull);
            if (pendingTag) {
              setActivePhaseLabel(labelForPendingTag(pendingTag));
            } else if (visible) {
              setActivePhaseLabel(round === 1 ? 'Streaming answer…' : `Phase ${round} · Streaming…`);
            }
          },
        });

        finalReplyMeta = {
          model: reply.model,
          provider: reply.provider,
          fallbackUsed: reply.fallbackUsed,
        };

        const actions = parseAgentActions(reply.text);
        const visibleText = stripAgentXml(reply.text, { isStreaming: false });

        if (actions.length === 0) {
          finalDisplayText = visibleText || reply.text.trim();
          setStreamingText(finalDisplayText);
          break;
        }

        const toolResults = [];
        let currentPhaseTitle = `Phase ${round}`;
        let needsFollowUpRound = false;

        for (const action of actions) {
          if (controller.signal.aborted) {
            throw new DOMException('Cancelled', 'AbortError');
          }

          if (action.type === 'phase') {
            currentPhaseTitle = action.title;
            setActivePhaseLabel(action.title);
            continue;
          }

          stepSeq += 1;
          const stepId = `step-${Date.now()}-${stepSeq}`;

          if (action.type === 'list_chats') {
            pushStep({
              id: stepId,
              phase: currentPhaseTitle,
              type: 'list_chats',
              label: 'Listing archive chats…',
              detail: '',
              status: 'running',
            });
            const res = executeListChats(availableChats);
            patchStep(stepId, {
              label: res.label,
              detail: res.detail,
              status: res.ok ? 'done' : 'error',
            });
            toolResults.push(res.resultXml);
            needsFollowUpRound = true;
          } else if (action.type === 'read_chat') {
            const target = action.name || action.id || meta?.title || 'chat';
            const rangeNote = action.from || action.to ? ` (${action.from || 1}–${action.to || '…'})` : '';
            setActivePhaseLabel(`Reading "${target}"${rangeNote}…`);
            pushStep({
              id: stepId,
              phase: currentPhaseTitle,
              type: 'read_chat',
              label: `Reading "${target}"${rangeNote}`,
              detail: 'Loading real messages…',
              status: 'running',
            });
            try {
              const res = await executeReadChat({
                action,
                availableChats,
                loadChatMessages: onLoadChatMessages,
                activeMeta: isChatScoped ? meta : null,
                activeMessages: isChatScoped ? messages : null,
              });
              patchStep(stepId, {
                label: res.label,
                detail: res.detail,
                status: res.ok ? 'done' : 'error',
              });
              toolResults.push(res.resultXml);
            } catch (toolErr) {
              patchStep(stepId, {
                label: `Failed reading "${target}"`,
                detail: toolErr?.message || 'Error loading chat',
                status: 'error',
              });
              toolResults.push(`<tool_result tool="read_chat" error="load_failed">${toolErr?.message || 'Could not load chat.'}</tool_result>`);
            }
            needsFollowUpRound = true;
          } else if (action.type === 'search_chats') {
            const scopeDesc = action.chats?.length ? action.chats.join(', ') : 'all chats';
            setActivePhaseLabel(`Searching "${action.query}" in ${scopeDesc}…`);
            pushStep({
              id: stepId,
              phase: currentPhaseTitle,
              type: 'search_chats',
              label: `Searching "${action.query}"`,
              detail: `Scanning ${scopeDesc}…`,
              status: 'running',
            });
            try {
              const res = await executeSearchChats({
                action,
                availableChats,
                loadChatMessages: onLoadChatMessages,
                activeMeta: isChatScoped ? meta : null,
                activeMessages: isChatScoped ? messages : null,
                signal: controller.signal,
                onProgress: (curr, total, chatName) => {
                  const progressMsg = `Scanning ${curr}/${total}: ${chatName}`;
                  setActivePhaseLabel(progressMsg);
                  patchStep(stepId, { detail: progressMsg });
                },
              });
              patchStep(stepId, {
                label: res.label,
                detail: res.detail,
                status: res.ok ? 'done' : 'error',
              });
              toolResults.push(res.resultXml);
            } catch (toolErr) {
              if (toolErr?.name === 'AbortError') throw toolErr;
              patchStep(stepId, {
                label: `Search failed: "${action.query}"`,
                detail: toolErr?.message || 'Search error',
                status: 'error',
              });
              toolResults.push(`<tool_result tool="search_chats" error="search_failed">${toolErr?.message || 'Search failed.'}</tool_result>`);
            }
            needsFollowUpRound = true;
          } else if (action.type === 'save_summary') {
            pushStep({
              id: stepId,
              phase: currentPhaseTitle,
              type: 'save_summary',
              label: `Saving summary · ${action.chat}${action.range && action.range !== 'overall' ? ` (${action.range})` : ''}`,
              detail: 'Stored in AI memory context',
              summaryText: action.text,
              status: 'running',
            });
            const saved = saveSummaryEntry({
              chatId: action.chatId || '',
              chatTitle: action.chat,
              range: action.range,
              text: action.text,
            });
            currentSummaries = saved.summaries;
            setSavedSummaries(currentSummaries);
            if (saved.entry) {
              summariesSavedCount += 1;
              patchStep(stepId, {
                label: `Saved summary · ${saved.entry.chatTitle}${saved.entry.range !== 'overall' ? ` (${saved.entry.range})` : ''}`,
                detail: 'Kept in memory for future turns',
                status: 'done',
              });
              toolResults.push(`<tool_result tool="save_summary" status="saved" chat="${saved.entry.chatTitle}" range="${saved.entry.range}">Summary saved to memory.</tool_result>`);
            } else {
              patchStep(stepId, {
                label: 'Empty summary ignored',
                detail: 'No text provided',
                status: 'error',
              });
            }
            if (!visibleText) needsFollowUpRound = true;
          } else if (action.type === 'read_summaries') {
            const filter = (action.chat || '').trim().toLowerCase();
            const matches = filter
              ? currentSummaries.filter((s) => s.chatTitle.toLowerCase().includes(filter))
              : currentSummaries;
            pushStep({
              id: stepId,
              phase: currentPhaseTitle,
              type: 'read_summaries',
              label: `Checked saved summaries (${matches.length})`,
              detail: filter ? `Filter: "${action.chat}"` : 'Loaded cached summary memory',
              status: 'done',
            });
            const xmlBody = matches.length > 0
              ? matches.map((s) => `<summary chat="${s.chatTitle}" range="${s.range}">${s.text}</summary>`).join('\n')
              : 'No saved summaries yet.';
            toolResults.push(`<tool_result tool="read_summaries" count="${matches.length}">\n${xmlBody}\n</tool_result>`);
            needsFollowUpRound = true;
          }
        }

        if (!needsFollowUpRound) {
          finalDisplayText = visibleText || 'Done — summary saved to memory.';
          setStreamingText(finalDisplayText);
          break;
        }

        if (round === MAX_AGENT_STEPS) {
          finalDisplayText = visibleText || 'I reached the maximum number of steps for this turn. Here is what I gathered so far — ask me to continue if you want me to read more!';
          setStreamingText(finalDisplayText);
          break;
        }

        loopMessages.push({ role: 'assistant', content: reply.text });
        loopMessages.push({
          role: 'user',
          content: [
            toolResults.join('\n\n'),
            'Continue to the next step if needed (e.g., read another range, save a <save_summary>, or search further). Otherwise write a clear final answer for the user with no tool XML tags.',
          ].join('\n\n'),
        });
      }

      onHistoryChange([
        ...nextHistory,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: finalDisplayText,
          model: finalReplyMeta.model,
          provider: finalReplyMeta.provider,
          fallbackUsed: finalReplyMeta.fallbackUsed,
          steps: accumulatedSteps,
          summariesSavedCount,
        },
      ]);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Failed to get a response from Mathi AI.');
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
      setAttemptLabel('');
      setStreamingText('');
      setActivePhaseLabel('');
      setLiveSteps([]);
    }
  }, [
    input,
    loading,
    history,
    onHistoryChange,
    isChatScoped,
    meta,
    messages,
    availableChats,
    onLoadChatMessages,
    settings.preferredModel,
    settings.apiKey,
  ]);

  const handleCopy = useCallback((id, text) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    }).catch(() => {});
  }, []);

  const handleDeleteSummary = useCallback((id) => {
    setSavedSummaries(deleteSummaryEntry(id));
  }, []);

  const handleClearSummaries = useCallback(() => {
    setSavedSummaries(clearSavedSummaries());
  }, []);

  const activeModelBadge = settings.preferredModel && settings.preferredModel !== AUTO_MODEL_MODE
    ? settings.preferredModel
    : DEFAULT_MODEL_LABEL;

  const starterPrompts = isChatScoped ? CHAT_STARTER_PROMPTS : STANDALONE_STARTER_PROMPTS;
  const isPane = variant === 'pane';

  const body = (
    <div
      className={
        isPane
          ? 'flex h-full min-h-0 w-full flex-1 flex-col bg-ig-bg text-ig-text-primary'
          : 'flex h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-ig-border bg-ig-bg text-ig-text-primary shadow-2xl md:h-full md:max-w-md md:rounded-none md:border-l md:border-t-0'
      }
    >
      {!isPane && (
        <div className="flex justify-center pt-2 md:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-ig-border-light" />
        </div>
      )}

      {/* Header */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-ig-border px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {isPane && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ig-text-primary hover:bg-ig-surface-hover md:hidden"
              aria-label="Back to messages"
            >
              <ArrowLeft size={20} />
            </button>
          )}
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ig-surface ring-1 ring-ig-border/60">
            <MathiAiRing size={26} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-sm font-bold text-ig-text-primary">MATHI AI</h2>
              <span className="shrink-0 rounded-full bg-accent/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-accent">
                Free
              </span>
            </div>
            <p className="truncate text-[11px] text-ig-text-tertiary">
              {isChatScoped ? `${meta.title} · ${activeModelBadge}` : `${availableChats.length} chats · ${activeModelBadge}`}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setMemoryDrawerOpen((v) => !v)}
            className={`flex h-9 items-center gap-1 rounded-full px-2 text-[11px] font-semibold transition-colors ${
              memoryDrawerOpen
                ? 'bg-emerald-500/15 text-emerald-500'
                : 'text-ig-text-secondary hover:bg-ig-surface-hover'
            }`}
            aria-label="Saved chat summaries memory"
            title="Saved summaries kept in AI context"
          >
            <BookmarkCheck size={15} />
            {savedSummaries.length > 0 && <span>{savedSummaries.length}</span>}
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              settingsOpen ? 'bg-accent/15 text-accent' : 'text-ig-text-secondary hover:bg-ig-surface-hover'
            }`}
            aria-label="Mathi AI settings"
            title="Models, PROMPT.md & optional key"
          >
            <Settings size={17} />
          </button>
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => {
                handleStop();
                onHistoryChange([]);
                setError(null);
                setLastScope(null);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full text-ig-text-secondary hover:bg-ig-surface-hover"
              aria-label="Clear Mathi AI conversation"
              title="Clear conversation"
            >
              <Trash2 size={16} />
            </button>
          )}
          {!isPane && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-full text-ig-text-secondary hover:bg-ig-surface-hover"
              aria-label="Close Mathi AI"
            >
              <X size={19} />
            </button>
          )}
        </div>
      </header>

      {/* Collapsible Saved Summaries Memory drawer */}
      {memoryDrawerOpen && (
        <div className="gpu-scroll max-h-60 shrink-0 overflow-y-auto border-b border-ig-border bg-ig-surface px-4 py-3 text-xs">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold text-ig-text-primary">
              <BookmarkCheck size={14} className="text-emerald-500" />
              Saved summaries in AI context ({savedSummaries.length})
            </span>
            {savedSummaries.length > 0 && (
              <button
                type="button"
                onClick={handleClearSummaries}
                className="text-[11px] font-semibold text-danger hover:underline"
              >
                Clear all
              </button>
            )}
          </div>
          {savedSummaries.length === 0 ? (
            <p className="text-[11px] leading-relaxed text-ig-text-tertiary">
              When Mathi AI reads chats step by step, it saves summaries here so future questions can reuse them without re-reading the same messages.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {savedSummaries.map((s) => (
                <li
                  key={s.id}
                  className="rounded-xl border border-ig-border bg-ig-bg p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-ig-text-primary">
                      {s.chatTitle}
                      {s.range && s.range !== 'overall' ? ` · #${s.range}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteSummary(s.id)}
                      className="shrink-0 text-ig-text-tertiary hover:text-danger"
                      aria-label={`Remove summary for ${s.chatTitle}`}
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-ig-text-secondary">
                    {s.text}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Collapsible router / PROMPT.md settings */}
      {settingsOpen && (
        <div className="gpu-scroll max-h-72 shrink-0 overflow-y-auto border-b border-ig-border bg-ig-surface px-4 py-3 text-xs">
          <div className="flex flex-col gap-3">
            {/* PROMPT.md live status */}
            <div className="flex items-start justify-between gap-2 rounded-xl border border-ig-border bg-ig-bg p-2.5">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 font-semibold text-ig-text-primary">
                  <FileText size={13} className="shrink-0 text-accent" />
                  <span>PROMPT.md</span>
                </p>
                <p className="mt-0.5 text-[11px] text-ig-text-tertiary">
                  {promptInfo.checked && promptInfo.loaded
                    ? `Active (${promptInfo.text.length.toLocaleString()} chars forwarded automatically).`
                    : 'Using built-in Mathi AI prompt. Add PROMPT.md in root to customize.'}
                </p>
              </div>
              <button
                type="button"
                onClick={refreshPromptMd}
                className="flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-ig-border px-2 text-[11px] font-medium text-ig-text-secondary hover:text-ig-text-primary"
                aria-label="Reload PROMPT.md"
              >
                <RefreshCw size={11} />
                Reload
              </button>
            </div>

            {/* Preferred model + fallback chain */}
            <div className="flex flex-col gap-1.5">
              <span className="font-semibold text-ig-text-secondary">
                Preferred model (auto-falls back across all free routers)
              </span>
              <input
                type="text"
                value={settings.preferredModel}
                onChange={(e) => updateSettings({ preferredModel: e.target.value })}
                placeholder={AUTO_MODEL_MODE}
                className="min-h-9 rounded-lg border border-ig-border bg-ig-bg px-2.5 text-xs text-ig-text-primary focus:border-accent focus:outline-none"
                aria-label="Preferred AI model"
              />
              <div className="flex flex-wrap gap-1.5">
                {QUICK_MODELS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => updateSettings({ preferredModel: m.id })}
                    className={`min-h-7 rounded-full border px-2.5 text-[10px] font-medium transition-colors ${
                      settings.preferredModel === m.id
                        ? 'border-accent bg-accent/15 text-accent'
                        : 'border-ig-border bg-ig-bg text-ig-text-secondary hover:text-ig-text-primary'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Live LLM7 model discovery */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-ig-text-tertiary">
                  Chain: Kilo AI → LLM7.io → G4F Auto → Pollinations
                </span>
                <button
                  type="button"
                  onClick={handleLoadLiveModels}
                  disabled={loadingModels}
                  className="shrink-0 text-[11px] font-semibold text-accent hover:underline disabled:opacity-50"
                >
                  {loadingModels ? 'Checking…' : 'Live LLM7 models'}
                </button>
              </div>
              {modelsError && <p className="text-[11px] text-danger">{modelsError}</p>}
              {liveModels.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {liveModels.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => updateSettings({ preferredModel: id })}
                      className="rounded-md border border-ig-border bg-ig-bg px-2 py-0.5 text-[10px] text-ig-text-secondary hover:border-accent hover:text-ig-text-primary"
                    >
                      {id}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Optional Kilo key */}
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-ig-text-secondary">
                Optional Kilo API key (local only; LLM7 & G4F are keyless)
              </span>
              <input
                type="password"
                value={settings.apiKey}
                onChange={(e) => updateSettings({ apiKey: e.target.value })}
                placeholder="Only needed if Kilo gateway requires auth"
                className="min-h-9 rounded-lg border border-ig-border bg-ig-bg px-2.5 text-xs text-ig-text-primary focus:border-accent focus:outline-none"
              />
            </label>

            {/* Privacy note */}
            <p className="flex items-start gap-1.5 text-[11px] leading-snug text-ig-text-tertiary">
              <ShieldAlert size={13} className="mt-0.5 shrink-0 text-warn" />
              <span>
                Free public routers may log traffic and silently trim long contexts. Avoid sending passwords or sensitive secrets.
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Compact memory indicator strip when summaries exist */}
      {!memoryDrawerOpen && savedSummaries.length > 0 && (
        <button
          type="button"
          onClick={() => setMemoryDrawerOpen(true)}
          className="flex shrink-0 items-center justify-between gap-2 border-b border-ig-border/60 bg-emerald-500/5 px-4 py-1.5 text-[11px] font-medium text-emerald-600 transition-colors hover:bg-emerald-500/10 dark:text-emerald-400"
        >
          <span className="flex items-center gap-1.5 truncate">
            <BookmarkCheck size={13} className="shrink-0" />
            <span className="truncate">
              {savedSummaries.length} saved summar{savedSummaries.length === 1 ? 'y' : 'ies'} in context
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-0.5 text-[10px]">
            View
            {memoryDrawerOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
        </button>
      )}

      {/* Messages area */}
      <div className="gpu-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        {isChatScoped && lastScope && (
          <p className="mb-3 text-center text-[11px] text-ig-text-tertiary">
            Loaded {lastScope.includedCount.toLocaleString()} of {lastScope.totalCount.toLocaleString()} messages (+ step-by-step full search)
          </p>
        )}

        {history.length === 0 && !loading ? (
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-ig-surface shadow-sm ring-1 ring-ig-border/60">
              <MathiAiRing size={44} />
            </div>
            <div>
              <p className="text-base font-bold text-ig-text-primary">
                {isChatScoped ? `Ask Mathi AI about ${meta.title}` : 'Ask Mathi AI anything'}
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-ig-text-secondary">
                {isChatScoped
                  ? `Streams answers live, reads ranges step by step, searches across ${availableChats.length} chats, and saves summaries into memory.`
                  : `Can browse all ${availableChats.length} loaded chats step by step, search full archives, stream replies live, and keep summaries in context.`}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {starterPrompts.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleSend(chip)}
                  className="min-h-9 rounded-full border border-ig-border bg-ig-surface px-3.5 py-1.5 text-xs font-medium text-ig-text-primary transition-colors hover:border-accent hover:bg-ig-surface-hover"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-2xl flex-col gap-3">
            {history.map((item) => (
              <div
                key={item.id}
                className={`flex flex-col ${item.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                {item.role === 'assistant' && Array.isArray(item.steps) && item.steps.length > 0 && (
                  <MathiStepBox steps={item.steps} isRunning={false} />
                )}
                <div
                  className={`max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    item.role === 'user'
                      ? 'bg-accent-solid text-white'
                      : 'border border-ig-border bg-ig-surface text-ig-text-primary'
                  }`}
                >
                  {item.text}
                </div>
                {item.role === 'assistant' && (
                  <div className="mt-1 flex flex-wrap items-center gap-2 px-1 text-[10px] text-ig-text-tertiary">
                    {(item.model || item.provider) && (
                      <span>
                        {[item.model, item.provider].filter(Boolean).join(' · ')}
                        {item.fallbackUsed ? ' (fallback)' : ''}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleCopy(item.id, item.text)}
                      className="flex items-center gap-1 hover:text-ig-text-primary"
                      aria-label="Copy response"
                    >
                      {copiedId === item.id ? <Check size={11} /> : <Copy size={11} />}
                      <span>{copiedId === item.id ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}
              </div>
            ))}

            {/* Live step tracker + real-time streaming response */}
            {loading && (
              <div className="flex flex-col items-start">
                <MathiStepBox
                  steps={liveSteps}
                  isRunning
                  activePhaseLabel={activePhaseLabel || attemptLabel || 'Thinking…'}
                  defaultOpen
                />
                {streamingText ? (
                  <div className="max-w-[88%] whitespace-pre-wrap break-words rounded-2xl border border-ig-border bg-ig-surface px-3.5 py-2.5 text-sm leading-relaxed text-ig-text-primary">
                    {streamingText}
                    <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-xs bg-accent align-middle" aria-hidden="true" />
                  </div>
                ) : (
                  <div className="mt-1 flex items-center gap-2 px-1 text-xs text-ig-text-secondary">
                    <MathiAiRing size={16} className="animate-spin" />
                    <span className="truncate">{attemptLabel || activePhaseLabel || 'Thinking…'}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="mx-auto mt-3 flex max-w-2xl items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-xs text-danger">
            <AlertCircle size={15} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div ref={listEndRef} />
      </div>

      {/* Input bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="flex shrink-0 items-center gap-2 border-t border-ig-border bg-ig-bg px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={isChatScoped ? 'Ask Mathi AI about this chat or all chats…' : 'Message Mathi AI or ask to search chats…'}
          className="min-h-11 flex-1 rounded-full border border-ig-border bg-ig-surface px-4 text-sm text-ig-text-primary placeholder:text-ig-text-tertiary focus:border-accent focus:outline-none"
          aria-label="Message Mathi AI"
        />
        {loading ? (
          <button
            type="button"
            onClick={handleStop}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ig-surface-elevated text-ig-text-primary hover:bg-ig-surface-hover"
            aria-label="Stop generating"
          >
            <Square size={16} />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-solid text-white transition-opacity disabled:opacity-40"
            aria-label="Send message to Mathi AI"
          >
            <Send size={17} />
          </button>
        )}
      </form>
    </div>
  );

  if (isPane) return body;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-xs md:flex-row md:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={isChatScoped ? `Mathi AI for ${meta.title}` : 'Mathi AI'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {body}
    </div>
  );
}
