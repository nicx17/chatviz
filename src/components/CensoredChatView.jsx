import { useMemo } from 'react';
import { ArrowLeft, Lock, ExternalLink } from 'lucide-react';
import { avatarGradientFor, avatarInitial } from '../utils/avatar.js';

const RICKROLL_URL = 'https://www.youtube.com/watch?v=xvFZjo5PgG0';

const SAMPLE_LINES = [
  'bro you wont believe what happened last night',
  'wait seriously?? tell me everything right now',
  'delete this after you read it pls',
  'no way he actually said that in front of everyone',
  'check the photo i sent you earlier',
  'promise me you wont tell anyone about rishikesh',
  'meet me at the same spot after 9pm',
  'i still cant stop laughing at that video',
  'did you hear what happened at the river',
  'nah this is actually crazy keep it secret',
  'hold on let me send the screenshot',
  'everyone is asking where we went yesterday',
  'okay fine ill tell you but only this once',
  'dont mention my name if they ask',
  'that was literally the wildest trip ever',
  'wait are you sure nobody else saw it',
  'call me when youre alone',
  'bro check your messages right now',
];

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function hashTitle(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function generateCensoredBubbles(seedKey, count = 28) {
  const rand = seededRand(hashTitle(seedKey));
  const out = [];
  for (let i = 0; i < count; i++) {
    const isSent = rand() > 0.48;
    const text = SAMPLE_LINES[Math.floor(rand() * SAMPLE_LINES.length)];
    const extraWords = rand() > 0.65 ? ` ${SAMPLE_LINES[Math.floor(rand() * SAMPLE_LINES.length)]}` : '';
    const fullText = `${text}${extraWords}`;
    const widthPct = 42 + Math.floor(rand() * 34);
    const hasRedactedBar = rand() > 0.55;
    out.push({ id: i, isSent, text: fullText, widthPct, hasRedactedBar });
  }
  return out;
}

/**
 * Full-pane view displayed when opening one of the censored placeholder chats
 * included in the specific censored export bundle.
 */
export default function CensoredChatView({ meta, onBack, showBackAlways = false }) {
  const bubbles = useMemo(
    () => generateCensoredBubbles(meta.id || meta.title || 'censored', 30),
    [meta.id, meta.title],
  );

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-ig-bg">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-ig-border bg-ig-bg px-2 py-2 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ig-text-primary hover:bg-ig-surface-hover ${
              showBackAlways ? '' : 'md:hidden'
            }`}
            aria-label="Back to messages"
          >
            <ArrowLeft size={20} />
          </button>

          <div className={`emoji-font flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white ${avatarGradientFor(meta.title)}`}>
            {avatarInitial(meta.title)}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold text-ig-text-primary">
              {meta.title}
            </h2>
            <p className="truncate text-[11px] text-ig-text-tertiary">
              {meta.messageCount.toLocaleString()} messages · Censored
            </p>
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-1 rounded-full border border-danger/40 bg-danger/10 px-2.5 py-1 text-[11px] font-semibold text-danger">
          <Lock size={12} aria-hidden="true" />
          Locked
        </span>
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {/* Blurred censored messages background */}
        <div
          className="pointer-events-none flex h-full flex-col justify-center gap-2.5 overflow-hidden px-4 py-6 select-none"
          aria-hidden="true"
        >
          {bubbles.map((b) => (
            <div
              key={b.id}
              className={`flex w-full ${b.isSent ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`rounded-2xl px-3.5 py-2.5 text-sm leading-snug blur-[6px] opacity-65 ${
                  b.isSent
                    ? 'bg-accent-solid/80 text-white'
                    : 'border border-ig-border bg-ig-bubble-received text-ig-text-primary'
                }`}
                style={{ maxWidth: `${b.widthPct}%` }}
              >
                {b.hasRedactedBar ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="block h-3 w-40 max-w-full rounded bg-current opacity-60" />
                    <span className="block h-3 w-28 max-w-full rounded bg-current opacity-40" />
                  </div>
                ) : (
                  <span>{b.text}</span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Overlay prompt */}
        <div className="absolute inset-0 flex items-center justify-center bg-ig-bg/55 p-4 backdrop-blur-[2px]">
          <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-ig-border bg-ig-surface/95 p-6 text-center shadow-2xl">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl ig-gradient text-white shadow-lg">
              <Lock size={26} aria-hidden="true" />
            </div>

            <div className="space-y-1.5">
              <h3 className="text-lg font-bold text-ig-text-primary">
                Pay ₹5,000 to see censored chats
              </h3>
              <p className="text-xs leading-relaxed text-ig-text-secondary">
                {meta.title}&rsquo;s chat ({meta.messageCount.toLocaleString()} messages) has been censored in this export.
              </p>
            </div>

            <a
              href={RICKROLL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent-solid px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
              id={`btn-pay-censored-${meta.id}`}
            >
              <span>Pay 5000 Rs</span>
              <ExternalLink size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
