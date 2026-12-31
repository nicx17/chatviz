import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Loader2,
  AlertCircle,
  List,
  BookOpen,
  Search,
  BookmarkCheck,
  Sparkles,
  Brain,
} from 'lucide-react';

function renderActionIcon(type) {
  switch (type) {
    case 'list_chats':
      return <List size={13} className="shrink-0 text-accent" aria-hidden="true" />;
    case 'read_chat':
      return <BookOpen size={13} className="shrink-0 text-accent" aria-hidden="true" />;
    case 'search_chats':
      return <Search size={13} className="shrink-0 text-accent" aria-hidden="true" />;
    case 'save_summary':
      return <BookmarkCheck size={13} className="shrink-0 text-emerald-500" aria-hidden="true" />;
    case 'read_summaries':
      return <Brain size={13} className="shrink-0 text-violet-400" aria-hidden="true" />;
    default:
      return <Sparkles size={13} className="shrink-0 text-accent" aria-hidden="true" />;
  }
}

function renderStatusIcon(status) {
  if (status === 'running') {
    return <Loader2 size={14} className="shrink-0 animate-spin text-accent" aria-hidden="true" />;
  }
  if (status === 'error') {
    return <AlertCircle size={14} className="shrink-0 text-danger" aria-hidden="true" />;
  }
  return <CheckCircle2 size={14} className="shrink-0 text-emerald-500" aria-hidden="true" />;
}

/**
 * AI Studio-style collapsible step & phase progress box.
 * Expands live while Mathi AI runs XML steps, and collapses cleanly once finished.
 */
export default function MathiStepBox({
  steps = [],
  isRunning = false,
  activePhaseLabel = '',
  defaultOpen = false,
}) {
  const [open, setOpen] = useState(defaultOpen || isRunning);
  const effectiveOpen = isRunning ? true : open;

  if (!Array.isArray(steps) || (steps.length === 0 && !isRunning)) {
    return null;
  }

  const completedCount = steps.filter((s) => s.status === 'done').length;
  const errorCount = steps.filter((s) => s.status === 'error').length;
  const summaryCount = steps.filter((s) => s.type === 'save_summary' && s.status === 'done').length;

  let headerText;
  if (isRunning) {
    headerText = activePhaseLabel || 'Running steps…';
  } else {
    const parts = [`${completedCount} step${completedCount === 1 ? '' : 's'} completed`];
    if (summaryCount > 0) {
      parts.push(`${summaryCount} summar${summaryCount === 1 ? 'y' : 'ies'} saved`);
    }
    if (errorCount > 0) {
      parts.push(`${errorCount} issue${errorCount === 1 ? '' : 's'}`);
    }
    headerText = parts.join(' · ');
  }

  return (
    <div className="mb-1.5 w-full max-w-[92%] overflow-hidden rounded-2xl border border-ig-border bg-ig-surface/80 text-xs">
      <button
        type="button"
        onClick={() => {
          if (!isRunning) setOpen((v) => !v);
        }}
        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
          isRunning ? 'cursor-default' : 'hover:bg-ig-surface-hover'
        }`}
        aria-expanded={effectiveOpen}
      >
        <span className="flex min-w-0 items-center gap-2">
          {isRunning ? (
            <Loader2 size={14} className="shrink-0 animate-spin text-accent" aria-hidden="true" />
          ) : (
            <CheckCircle2 size={14} className="shrink-0 text-emerald-500" aria-hidden="true" />
          )}
          <span className="truncate font-semibold text-ig-text-primary">{headerText}</span>
        </span>
        {!isRunning && (
          <span className="flex shrink-0 items-center gap-1 text-[10px] font-medium text-ig-text-tertiary">
            <span>{effectiveOpen ? 'Hide' : 'Show'}</span>
            {effectiveOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </span>
        )}
      </button>

      {effectiveOpen && (
        <ol className="flex flex-col gap-1.5 border-t border-ig-border/70 px-3 py-2.5">
          {steps.map((step) => {
            const labelClass = step.status === 'error'
              ? 'text-danger'
              : 'text-ig-text-primary';
            return (
              <li key={step.id} className="flex items-start gap-2">
                <span className="mt-0.5 shrink-0">{renderStatusIcon(step.status)}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {renderActionIcon(step.type)}
                    {step.phase && (
                      <span className="rounded bg-ig-bg px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-ig-text-tertiary">
                        {step.phase}
                      </span>
                    )}
                    <span className={`font-medium leading-snug ${labelClass}`}>
                      {step.label}
                    </span>
                  </div>
                  {step.detail && (
                    <p className="mt-0.5 text-[11px] leading-snug text-ig-text-tertiary">
                      {step.detail}
                    </p>
                  )}
                  {step.summaryText && (
                    <blockquote className="mt-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-1.5 text-[11px] leading-relaxed text-ig-text-secondary">
                      {step.summaryText}
                    </blockquote>
                  )}
                </div>
              </li>
            );
          })}
          {isRunning && steps.length === 0 && (
            <li className="flex items-center gap-2 text-[11px] text-ig-text-tertiary">
              <Sparkles size={12} className="shrink-0 text-accent" aria-hidden="true" />
              <span>Planning step-by-step response…</span>
            </li>
          )}
        </ol>
      )}
    </div>
  );
}
