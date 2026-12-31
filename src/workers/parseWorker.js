/**
 * Web Worker for off-main-thread parsing and streaming remote bundle imports.
 *
 * Bundled inline (`?worker&inline`) so it runs from a blob: URL and inherits
 * the page's Content-Security-Policy.
 *
 * Input:
 *   - { files: Array<{ name, relativePath?, blob }> }
 *   - { url: string }
 *   - { cancel: true }
 * Output:
 *   - { progress } | { autoStatus } | { partial: true, ... }
 *   - { done: true, ... } | { chats, feedMedia, feedTotalCount }
 *   - { error, isCorsOrNetwork?, isAborted? }
 */

import { parseImportBundle } from '../parsers/index.js';
import { loadCompiledBundleFromUrl } from '../utils/remoteBundleLoader.js';

let activeController = null;

self.onmessage = async (e) => {
  const { files, url, cancel } = e.data || {};

  if (cancel) {
    activeController?.abort();
    activeController = null;
    return;
  }

  if (url) {
    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;
    try {
      const result = await loadCompiledBundleFromUrl(url, {
        signal: controller.signal,
        onProgress: (progress) => self.postMessage({ progress }),
        onStatus: (autoStatus) => self.postMessage({ autoStatus }),
        onStage: (payload) => self.postMessage({ partial: true, ...payload }),
      });
      if (activeController === controller) activeController = null;
      self.postMessage({ done: true, ...result });
    } catch (err) {
      if (activeController === controller) activeController = null;
      const isAborted = err?.name === 'AbortError';
      self.postMessage({
        error: isAborted ? 'Cancelled.' : (err?.message || 'Failed to load remote file.'),
        isCorsOrNetwork: Boolean(err?.isCorsOrNetwork),
        isAborted,
      });
    }
    return;
  }

  try {
    const result = await parseImportBundle(files, {
      onProgress: (progress) => self.postMessage({ progress }),
      onStage: (payload) => self.postMessage({ partial: true, ...payload }),
    });
    if (result.progressive) {
      self.postMessage({ done: true, ...result });
    } else {
      self.postMessage(result);
    }
  } catch (err) {
    self.postMessage({ error: err.message || 'Failed to parse the file.' });
  }
};
