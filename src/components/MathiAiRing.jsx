import { useId } from 'react';

/**
 * Meta AI-inspired gradient ring glyph for MATHI AI (parody of Meta AI).
 * Uses a unique SVG gradient ID per instance so hidden responsive copies
 * never blank out visible rings elsewhere in the DOM.
 */
export default function MathiAiRing({ size = 20, className = '' }) {
  const reactId = useId();
  const gradId = `mathi-ai-ring-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`block shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="2"
          y1="2"
          x2="22"
          y2="22"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#0095F6" />
          <stop offset="50%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#EC4899" />
        </linearGradient>
      </defs>
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="#0095F6"
        strokeOpacity="0.22"
        strokeWidth="3.4"
      />
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke={`url(#${gradId})`}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <circle
        cx="12"
        cy="12"
        r="5.5"
        stroke={`url(#${gradId})`}
        strokeOpacity="0.45"
        strokeWidth="1.25"
      />
    </svg>
  );
}
