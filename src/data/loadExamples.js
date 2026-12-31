/**
 * Auto-discovers example bundles placed in the root `FILES/` folder at build
 * time:
 *   - `FILES/index.json` (tiny manifest referencing `FILES/1_part*.json` chunks
 *     and direct media under `FILES/1/` — instant page load, lazy chunk fetch)
 *   - `FILES/0.json` through `FILES/9.json` (small self-contained bundles)
 */

import { isCompiledBundle, parseCompiledBundle } from '../utils/bundleFormat.js';
import { isSplitIndex, normalizeSplitIndex } from './splitBundle.js';

const SPLIT_INDEX_MODULES = import.meta.glob('/FILES/index.json', {
  eager: true,
  import: 'default',
});

const FILE_MODULES = import.meta.glob('/FILES/[0-9].json', {
  eager: true,
  import: 'default',
});

/**
 * Returns the normalized `FILES/index.json` split-archive manifest if present.
 */
export function loadSplitIndex() {
  const entries = Object.values(SPLIT_INDEX_MODULES);
  if (entries.length === 0) return null;
  const data = entries[0];
  if (!isSplitIndex(data)) return null;
  const normalized = normalizeSplitIndex(data);
  if (normalized.chats.length === 0 && normalized.feedMedia.length === 0) return null;
  return normalized;
}

/**
 * Returns metadata + parsed payload for every valid `FILES/0.json`..`9.json`.
 */
export function loadCompiledExamples() {
  return Object.entries(FILE_MODULES)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([path, data]) => {
      if (!isCompiledBundle(data)) return null;
      const parsed = parseCompiledBundle(data);
      if (parsed.chats.length === 0 && parsed.feedMedia.length === 0) return null;
      const fileName = path.split('/').pop() || path;
      const totalMessages = parsed.chats.reduce((sum, c) => sum + c.messages.length, 0);
      const label = parsed.label
        || (parsed.chats.length === 1 ? parsed.chats[0].title : `${fileName} (${parsed.chats.length} chats)`);
      return {
        id: `example-file-${fileName}`,
        fileName,
        label,
        chatCount: parsed.chats.length,
        messageCount: totalMessages,
        feedCount: parsed.feedMedia.length,
        chats: parsed.chats,
        feedMedia: parsed.feedMedia,
      };
    })
    .filter(Boolean);
}
