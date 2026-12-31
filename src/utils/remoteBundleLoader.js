import { streamCompiledBundleFromStream } from './bundleFormat.js';

const HEADER_TIMEOUT_MS = 15000;

function formatMb(bytes) {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

function normalizeRemoteBundleUrl(url) {
  const trimmed = String(url || '').trim();
  // HuggingFace `/blob/` serves an HTML viewer; `/resolve/` serves the raw CORS-enabled JSON file.
  if (/^https?:\/\/huggingface\.co\/datasets\/[^/]+\/[^/]+\/blob\//i.test(trimmed)) {
    return trimmed.replace(/\/blob\//i, '/resolve/');
  }
  return trimmed;
}

function looksLikeHtml(bytes) {
  if (!bytes || bytes.byteLength === 0) return false;
  const sample = new TextDecoder().decode(bytes.subarray(0, 256)).replace(/^\uFEFF/, '').trimStart().toLowerCase();
  return sample.startsWith('<!doctype html') || sample.startsWith('<html');
}

async function fetchDirectResponse(requestUrl, parentSignal) {
  const timeoutController = new AbortController();
  const onParentAbort = () => timeoutController.abort();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, HEADER_TIMEOUT_MS);
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const response = await fetch(requestUrl, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
      signal: timeoutController.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    if (!response.body) {
      throw new Error('Streaming unsupported');
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      throw new Error('Server returned HTML instead of JSON');
    }
    return response;
  } catch (err) {
    if (parentSignal?.aborted) {
      throw new DOMException('Download cancelled', 'AbortError');
    }
    if (timedOut) {
      throw new Error('timed out', { cause: err });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

/**
 * Fetches and streams a remote compiled THE_RISHIKESH_FILES JSON bundle
 * directly over CORS (no proxy needed).
 */
export async function loadCompiledBundleFromUrl(
  url,
  { onProgress, onStatus, onStage, signal } = {},
) {
  if (!url) {
    throw new Error('Missing bundle URL.');
  }

  const requestUrl = normalizeRemoteBundleUrl(url);
  const chosenName = 'Direct';
  let chosenResponse;
  let firstChunk;

  onStatus?.({
    phase: 'loading_files',
    bytesRead: 0,
    totalBytes: 0,
    percent: 0,
    label: 'Loading files…',
  });

  try {
    const response = await fetchDirectResponse(requestUrl, signal);
    const tempReader = response.body.getReader();
    const first = await tempReader.read();
    if (first.done || !first.value || first.value.byteLength === 0) {
      tempReader.releaseLock();
      throw new Error('empty response');
    }
    if (looksLikeHtml(first.value)) {
      await tempReader.cancel().catch(() => {});
      throw new Error('Server returned HTML instead of JSON');
    }
    chosenResponse = response;
    firstChunk = { reader: tempReader, value: first.value };
  } catch (err) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    const reason = err instanceof TypeError ? 'CORS/network error' : (err?.message || 'failed');
    const wrapped = new Error(`Could not download the file directly. (${reason})`);
    wrapped.isCorsOrNetwork = true;
    throw wrapped;
  }

  const contentLength = Number.parseInt(chosenResponse.headers.get('content-length') || '0', 10);
  const totalBytes = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : 0;

  let sawChats = false;
  let lastBytes = 0;

  const emitProgress = (label) => {
    const pct = totalBytes > 0 ? Math.min(99, Math.round((lastBytes / totalBytes) * 100)) : 0;
    onProgress?.(label);
    if (!sawChats) {
      const sizeText = totalBytes > 0
        ? `${formatMb(lastBytes)} / ${formatMb(totalBytes)} (${pct}%)`
        : formatMb(lastBytes);
      onStatus?.({
        phase: 'loading_chats',
        bytesRead: lastBytes,
        totalBytes,
        percent: pct,
        label: `Loading chats… ${sizeText}`,
      });
    }
  };

  const wrappedOnStage = (payload) => {
    if (payload.bytesRead) lastBytes = payload.bytesRead;
    if (payload.stage === 'chats') {
      sawChats = true;
      onStatus?.({
        phase: 'streaming_media',
        bytesRead: payload.bytesRead || lastBytes,
        totalBytes: payload.totalBytes || totalBytes,
        percent: totalBytes > 0 ? Math.min(99, Math.round(((payload.bytesRead || lastBytes) / totalBytes) * 100)) : 0,
        label: 'Chats ready! Loading media…',
      });
    }
    onStage?.(payload);
  };

  const streamReader = firstChunk.reader;
  let queuedFirst = firstChunk.value;

  const meteredStream = new ReadableStream({
    async pull(controller) {
      if (signal?.aborted) {
        await streamReader.cancel().catch(() => {});
        controller.error(new DOMException('Download cancelled', 'AbortError'));
        return;
      }

      if (queuedFirst) {
        const chunk = queuedFirst;
        queuedFirst = null;
        lastBytes += chunk.byteLength;
        const pct = totalBytes > 0 ? Math.min(99, Math.round((lastBytes / totalBytes) * 100)) : 0;
        const sizeText = totalBytes > 0
          ? `${formatMb(lastBytes)} / ${formatMb(totalBytes)} (${pct}%)`
          : formatMb(lastBytes);
        onStatus?.({
          phase: 'loading_files',
          bytesRead: lastBytes,
          totalBytes,
          percent: pct,
          label: `Loading files… ${sizeText}`,
        });
        controller.enqueue(chunk);
        return;
      }

      try {
        const { done, value } = await streamReader.read();
        if (done) {
          controller.close();
          return;
        }
        lastBytes += value.byteLength;
        if (!sawChats) {
          const pct = totalBytes > 0 ? Math.min(99, Math.round((lastBytes / totalBytes) * 100)) : 0;
          const sizeText = totalBytes > 0
            ? `${formatMb(lastBytes)} / ${formatMb(totalBytes)} (${pct}%)`
            : formatMb(lastBytes);
          onStatus?.({
            phase: lastBytes < 65536 ? 'loading_files' : 'loading_chats',
            bytesRead: lastBytes,
            totalBytes,
            percent: pct,
            label: lastBytes < 65536
              ? `Loading files… ${sizeText}`
              : `Loading chats… ${sizeText}`,
          });
        }
        controller.enqueue(value);
      } catch (err) {
        controller.error(err);
      }
    },
    cancel(reason) {
      return streamReader.cancel(reason);
    },
  });

  const result = await streamCompiledBundleFromStream(
    meteredStream,
    totalBytes,
    emitProgress,
    wrappedOnStage,
    signal,
  );

  return {
    ...result,
    progressive: true,
    chats: [],
    feedMedia: [],
    feedTotalCount: result.totalFeed || 0,
    source: chosenName,
  };
}
