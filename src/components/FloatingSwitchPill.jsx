import { Loader2, MessageCircle, AlertCircle, Sparkles } from 'lucide-react';

/**
 * Shared hovering pill CTA used to switch smoothly between the Interactive
 * Dossier ("See full chats") and the chat viewer ("Summary"). Shows live
 * download/media progress when passed loading props.
 */
export default function FloatingSwitchPill({
  label,
  onClick,
  id,
  variant = 'chats', // 'chats' | 'summary'
  isLoading = false,
  isError = false,
  progressPercent = null,
  statusText = null,
  bottomOffsetClass = 'bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))]',
}) {
  let icon = <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />;
  if (isLoading) {
    icon = <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />;
  } else if (isError) {
    icon = <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />;
  } else if (variant === 'summary') {
    icon = <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }

  return (
    <div className={`pointer-events-none fixed inset-x-0 ${bottomOffsetClass} z-40 flex justify-center px-4 lg:inset-x-auto lg:bottom-6 lg:right-6 lg:justify-end lg:px-0`}>
      <button
        type="button"
        onClick={onClick}
        id={id}
        className="pointer-events-auto relative flex min-h-12 items-center gap-2.5 overflow-hidden rounded-full border border-white/20 bg-gradient-to-r from-violet-600 via-fuchsia-600 to-rose-500 px-5 py-2.5 text-sm font-bold text-white shadow-[0_10px_30px_rgba(124,58,237,0.45)] transition hover:brightness-110 active:scale-95"
        aria-live="polite"
      >
        {icon}
        <span className="whitespace-nowrap">{label}</span>
        {statusText && (
          <span className="shrink-0 rounded-full bg-black/25 px-2 py-0.5 text-[11px] font-extrabold tabular-nums">
            {statusText}
          </span>
        )}
        {isLoading && (
          <span
            className="absolute bottom-0 left-0 h-[3px] bg-white/80 transition-[width] duration-200"
            style={{ width: `${progressPercent !== null ? Math.max(8, progressPercent) : 35}%` }}
            aria-hidden="true"
          />
        )}
      </button>
    </div>
  );
}
