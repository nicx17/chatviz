/**
 * Deterministic avatar styling for chat participants and lookup for the
 * account owner's exported profile photo (Instagram exports do not include
 * other participants' profile pictures).
 */

const AVATAR_GRADIENTS = [
  'bg-gradient-to-br from-rose-500 to-orange-500',
  'bg-gradient-to-br from-violet-500 to-fuchsia-500',
  'bg-gradient-to-br from-sky-500 to-indigo-500',
  'bg-gradient-to-br from-emerald-500 to-teal-500',
  'bg-gradient-to-br from-amber-500 to-pink-500',
  'bg-gradient-to-br from-cyan-500 to-blue-600',
  'bg-gradient-to-br from-pink-500 to-rose-600',
  'bg-gradient-to-br from-indigo-500 to-purple-600',
];

function hashName(name) {
  let hash = 0;
  const text = String(name || '');
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) - hash) + text.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/**
 * Returns a consistent Tailwind gradient class for any participant/chat name.
 */
export function avatarGradientFor(name) {
  return AVATAR_GRADIENTS[hashName(name) % AVATAR_GRADIENTS.length];
}

/**
 * Extracts a clean display initial (handles emoji / surrogate pairs safely).
 */
export function avatarInitial(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return '?';
  const [first] = Array.from(trimmed);
  return first.toUpperCase();
}

/**
 * Finds the account owner's real profile photo inside non-chat feed media.
 */
export function findOwnerProfileBlob(feedMedia) {
  if (!Array.isArray(feedMedia)) return null;
  const found = feedMedia.find((item) => item.category === 'profile' && item.kind === 'image' && item.blob);
  return found?.blob ?? null;
}

/**
 * Finds the account owner's direct profile photo URL for split bundles.
 */
export function findOwnerProfileUrl(feedMedia) {
  if (!Array.isArray(feedMedia)) return null;
  const found = feedMedia.find((item) => item.category === 'profile' && item.kind === 'image' && item.url);
  return found?.url ?? null;
}
