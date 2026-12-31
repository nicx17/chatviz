/**
 * Client-side media compression helpers for compiled JSON exports.
 * Supports target max file size (KB) and custom compression percentage for
 * both images (canvas binary search) and videos (MediaRecorder WebM transcode).
 */

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|bmp|avif)$/i;
const VIDEO_EXT_RE = /\.(mp4|mov|webm|m4v|mkv)$/i;

let cachedWebpSupport = null;

function canEncodeWebp() {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  if (typeof document === 'undefined') {
    cachedWebpSupport = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    cachedWebpSupport = canvas.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

function getPreferredVideoMime() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob || null), mime, quality);
    } catch {
      resolve(null);
    }
  });
}

async function decodeImageSource(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // Ignore close errors
          }
        },
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err || new Error('Failed to decode image'));
    };
    img.src = url;
  });
}

function isCompressibleImage(blob, name = '') {
  if (!(blob instanceof Blob) || blob.size === 0) return false;
  const type = (blob.type || '').toLowerCase();
  if (type === 'image/gif' || type === 'image/svg+xml') return false;
  if (type.startsWith('image/')) return true;
  if (/\.(gif|svg)$/i.test(name)) return false;
  return IMAGE_EXT_RE.test(name);
}

function isCompressibleVideo(blob, name = '') {
  if (!(blob instanceof Blob) || blob.size === 0) return false;
  const type = (blob.type || '').toLowerCase();
  if (type.startsWith('video/')) return true;
  return VIDEO_EXT_RE.test(name);
}

function normalizeSetting(setting) {
  if (!setting || typeof setting !== 'object') return { mode: 'original' };
  const mode = setting.mode === 'size' || setting.mode === 'percent' ? setting.mode : 'original';
  if (mode === 'size') {
    const maxKb = Number(setting.maxKb);
    if (!Number.isFinite(maxKb) || maxKb <= 0) return { mode: 'original' };
    return { mode: 'size', maxKb: Math.max(10, Math.round(maxKb)) };
  }
  if (mode === 'percent') {
    const percent = Number(setting.percent);
    if (!Number.isFinite(percent) || percent <= 0) return { mode: 'original' };
    return { mode: 'percent', percent: clamp(Math.round(percent), 5, 95) };
  }
  return { mode: 'original' };
}

export function isCompressionActive(compression) {
  if (!compression) return false;
  const img = normalizeSetting(compression.image);
  const vid = normalizeSetting(compression.video);
  return img.mode !== 'original' || vid.mode !== 'original';
}

export function describeCompressionSetting(setting) {
  const norm = normalizeSetting(setting);
  if (norm.mode === 'size') {
    if (norm.maxKb >= 1024 && norm.maxKb % 1024 === 0) return `≤ ${norm.maxKb / 1024} MB`;
    return `≤ ${norm.maxKb} KB`;
  }
  if (norm.mode === 'percent') return `${norm.percent}% smaller`;
  return 'Original';
}

/**
 * Compresses an image Blob to meet a target max KB or custom compression
 * percentage. Never returns a file larger than the original.
 */
export async function compressImageBlob(blob, rawSetting, name = '') {
  const setting = normalizeSetting(rawSetting);
  if (setting.mode === 'original' || !isCompressibleImage(blob, name)) return blob;
  if (typeof document === 'undefined') return blob;

  const targetBytes = setting.mode === 'size'
    ? Math.max(4 * 1024, Math.round(setting.maxKb * 1024))
    : Math.max(4 * 1024, Math.round(blob.size * (1 - setting.percent / 100)));

  if (setting.mode === 'size' && blob.size <= targetBytes) return blob;
  if (setting.mode === 'percent' && blob.size <= 4 * 1024) return blob;

  let decoded;
  try {
    decoded = await decodeImageSource(blob);
  } catch {
    return blob;
  }

  try {
    const { source, width, height } = decoded;
    if (!width || !height) return blob;

    const outputMime = canEncodeWebp() ? 'image/webp' : 'image/jpeg';
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;

    let bestCandidate = null;
    let bestUnderTarget = null;
    let scale = 1;

    const remember = (candidate) => {
      if (!candidate || candidate.size === 0) return;
      if (!bestCandidate || candidate.size < bestCandidate.size) {
        bestCandidate = candidate;
      }
      if (candidate.size <= targetBytes && (!bestUnderTarget || candidate.size > bestUnderTarget.size)) {
        bestUnderTarget = candidate;
      }
    };

    // For very aggressive percent targets, allow slight initial scaling only if needed
    for (let pass = 0; pass < 6; pass++) {
      const targetW = Math.max(64, Math.round(width * scale));
      const targetH = Math.max(64, Math.round(height * scale));
      canvas.width = targetW;
      canvas.height = targetH;

      if (outputMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
      } else {
        ctx.clearRect(0, 0, targetW, targetH);
      }
      ctx.drawImage(source, 0, 0, targetW, targetH);

      let low = 0.08;
      let high = setting.mode === 'percent' ? clamp(1 - setting.percent / 100 + 0.35, 0.35, 0.92) : 0.92;
      let foundAtScale = false;

      // Binary search quality at current dimensions
      for (let step = 0; step < 6; step++) {
        const quality = step === 0 && setting.mode === 'percent'
          ? clamp(1 - setting.percent / 100, 0.12, 0.9)
          : (low + high) / 2;
        const candidate = await canvasToBlob(canvas, outputMime, quality);
        if (!candidate) break;
        remember(candidate);

        if (candidate.size <= targetBytes) {
          foundAtScale = true;
          low = quality;
        } else {
          high = quality;
        }
        if (high - low < 0.04) break;
      }

      if (foundAtScale || bestUnderTarget) break;
      const maxEdge = Math.max(targetW, targetH);
      if (maxEdge <= 160) break;
      scale *= 0.76;
    }

    const chosen = bestUnderTarget || bestCandidate;
    if (chosen && chosen.size < blob.size) return chosen;
    return blob;
  } catch {
    return blob;
  } finally {
    decoded.cleanup();
  }
}

function chooseVideoMaxEdge(videoBps) {
  if (videoBps < 220_000) return 360;
  if (videoBps < 550_000) return 480;
  if (videoBps < 1_400_000) return 720;
  return 1280;
}

function evenDimension(n) {
  const rounded = Math.max(16, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

/**
 * Compresses a video Blob client-side via Canvas + MediaRecorder to meet a
 * target max KB or custom compression percentage. Falls back safely to the
 * original Blob if the browser does not support video transcoding or if the
 * output isn't smaller.
 */
export async function compressVideoBlob(blob, rawSetting, name = '', { shouldStop } = {}) {
  const setting = normalizeSetting(rawSetting);
  if (setting.mode === 'original' || !isCompressibleVideo(blob, name)) return blob;
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') return blob;
  if (typeof HTMLCanvasElement === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
    return blob;
  }

  const mimeType = getPreferredVideoMime();
  if (!mimeType) return blob;

  const targetBytes = setting.mode === 'size'
    ? Math.max(32 * 1024, Math.round(setting.maxKb * 1024))
    : Math.max(32 * 1024, Math.round(blob.size * (1 - setting.percent / 100)));

  if (setting.mode === 'size' && blob.size <= targetBytes) return blob;
  if (shouldStop?.()) return blob;

  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  video.src = url;

  let audioCtx = null;
  let recorder = null;
  let canvasStream = null;
  let combinedStream = null;
  let rafId = null;

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Video metadata timeout')), 15000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Video decode failed'));
      };
    });

    if (shouldStop?.()) return blob;

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const srcW = video.videoWidth || 0;
    const srcH = video.videoHeight || 0;
    if (!duration || !srcW || !srcH) return blob;

    // 90% budget leaves room for container overhead
    const totalBps = (targetBytes * 8 * 0.9) / Math.max(0.5, duration);
    const hasAudioSupport = mimeType.includes('opus') || mimeType === 'video/webm';
    const audioBps = hasAudioSupport ? clamp(Math.round(totalBps * 0.18), 16_000, 64_000) : 0;
    const videoBps = clamp(Math.round(totalBps - audioBps), 40_000, 8_000_000);

    const maxEdge = chooseVideoMaxEdge(videoBps);
    const longest = Math.max(srcW, srcH);
    const scale = longest > maxEdge ? maxEdge / longest : 1;
    const outW = evenDimension(srcW * scale);
    const outH = evenDimension(srcH * scale);
    const fps = videoBps < 200_000 ? 15 : 24;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;

    canvasStream = canvas.captureStream(fps);
    const tracks = [...canvasStream.getVideoTracks()];

    // Route audio silently through Web Audio so exporting does not play sound aloud
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (hasAudioSupport && AudioContextCtor) {
      try {
        audioCtx = new AudioContextCtor();
        const mediaSource = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        mediaSource.connect(dest);
        for (const track of dest.stream.getAudioTracks()) {
          tracks.push(track);
        }
      } catch {
        video.muted = true;
      }
    } else {
      video.muted = true;
    }

    combinedStream = new MediaStream(tracks);
    const chunks = [];
    const recorderOpts = {
      mimeType,
      videoBitsPerSecond: videoBps,
      ...(audioBps > 0 && tracks.some((t) => t.kind === 'audio') ? { audioBitsPerSecond: audioBps } : {}),
    };

    try {
      recorder = new MediaRecorder(combinedStream, recorderOpts);
    } catch {
      recorder = new MediaRecorder(combinedStream, { mimeType });
    }

    recorder.ondataavailable = (evt) => {
      if (evt.data && evt.data.size > 0) chunks.push(evt.data);
    };

    const drawFrame = () => {
      ctx.drawImage(video, 0, 0, outW, outH);
    };

    const recordedBlob = await new Promise((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        try {
          if (recorder && recorder.state !== 'inactive') recorder.stop();
        } catch {
          resolve(null);
        }
      };

      const maxWaitMs = Math.min(180_000, Math.max(15_000, Math.ceil(duration * 1000) + 10_000));
      const guardTimer = setTimeout(finish, maxWaitMs);

      recorder.onstop = () => {
        clearTimeout(guardTimer);
        if (chunks.length === 0) resolve(null);
        else resolve(new Blob(chunks, { type: mimeType.split(';')[0] || 'video/webm' }));
      };
      recorder.onerror = () => {
        clearTimeout(guardTimer);
        resolve(null);
      };

      video.onended = finish;
      video.onerror = finish;

      const pump = () => {
        if (finished) return;
        if (shouldStop?.()) {
          finish();
          return;
        }
        drawFrame();
        if (video.ended || video.paused) {
          if (video.ended) finish();
          return;
        }
        if (typeof video.requestVideoFrameCallback === 'function') {
          video.requestVideoFrameCallback(() => pump());
        } else {
          rafId = requestAnimationFrame(pump);
        }
      };

      recorder.start(250);
      video.currentTime = 0;
      video.play()
        .then(() => {
          drawFrame();
          pump();
        })
        .catch(() => {
          clearTimeout(guardTimer);
          finish();
        });
    });

    if (recordedBlob && recordedBlob.size > 0 && recordedBlob.size < blob.size) {
      return recordedBlob;
    }
    return blob;
  } catch {
    return blob;
  } finally {
    if (rafId !== null) cancelAnimationFrame(rafId);
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      // Ignore cleanup errors
    }
    combinedStream?.getTracks().forEach((t) => t.stop());
    canvasStream?.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
    URL.revokeObjectURL(url);
  }
}

/**
 * Compresses an image or video Blob according to `{ image, video }` export
 * compression settings, returning `{ blob, compressed }`.
 */
export async function maybeCompressMediaBlob(blob, name = '', kind = '', compression = null, { shouldStop } = {}) {
  if (!(blob instanceof Blob) || !compression) return { blob, compressed: false };
  let resolvedKind = kind;
  if (!resolvedKind) {
    if (isCompressibleVideo(blob, name)) resolvedKind = 'video';
    else if (isCompressibleImage(blob, name)) resolvedKind = 'image';
    else resolvedKind = '';
  }

  if (resolvedKind === 'video') {
    const out = await compressVideoBlob(blob, compression.video, name, { shouldStop });
    return { blob: out, compressed: out !== blob && out.size < blob.size };
  }
  if (resolvedKind === 'image' || resolvedKind === 'sticker') {
    const out = await compressImageBlob(blob, compression.image, name);
    return { blob: out, compressed: out !== blob && out.size < blob.size };
  }
  return { blob, compressed: false };
}
