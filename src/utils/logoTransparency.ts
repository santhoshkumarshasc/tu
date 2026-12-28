const KNOWN_TRANSPARENT_LOGO_PATHS = new Set<string>([
  '/assets/aistudio/image_de800389.png',
  '/assets/aistudio/image_17334fcd.png',
]);

const processedCache = new Map<string, string>();
const inFlightCache = new Map<string, Promise<string>>();

function isAllowedLogoSource(src: string): boolean {
  const value = src.trim();
  if (!value) return false;
  return (
    value.startsWith('/assets/') ||
    value.startsWith('data:image/') ||
    value.startsWith('https://') ||
    value.startsWith('http://')
  );
}

function colorDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function loadCorsImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve(null), 5000);
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

export interface TransparentLogoResult {
  canvas: HTMLCanvasElement;
  changed: boolean;
}

/**
 * Strips a solid flat edge-connected background from a logo image using BFS flood-fill.
 * Preserves already-transparent images and inner colors (such as white text) untouched.
 */
export function removeSolidEdgeBackground(
  img: HTMLImageElement,
  maxDim = 512
): TransparentLogoResult | null {
  try {
    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (!naturalW || !naturalH) return null;

    const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
    const w = Math.max(1, Math.round(naturalW * scale));
    const h = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const imageData = ctx.getImageData(0, 0, w, h);
    const data = imageData.data;

    const getIdx = (x: number, y: number) => (y * w + x) * 4;
    const corners: Array<[number, number]> = [
      [0, 0],
      [w - 1, 0],
      [0, h - 1],
      [w - 1, h - 1],
    ];

    let transparentCorners = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    const opaqueCorners: Array<[number, number, number]> = [];

    for (const [cx, cy] of corners) {
      const i = getIdx(cx, cy);
      const a = data[i + 3];
      if (a <= 25) {
        transparentCorners += 1;
      } else {
        opaqueCorners.push([data[i], data[i + 1], data[i + 2]]);
        sumR += data[i];
        sumG += data[i + 1];
        sumB += data[i + 2];
      }
    }

    // Already transparent around the border — return untouched canvas
    if (transparentCorners >= 2 || opaqueCorners.length === 0) {
      return { canvas, changed: false };
    }

    // Require corners to match a uniform flat background color
    const bgR = sumR / opaqueCorners.length;
    const bgG = sumG / opaqueCorners.length;
    const bgB = sumB / opaqueCorners.length;

    let matchingCorners = 0;
    for (const [r, g, b] of opaqueCorners) {
      if (colorDistance(r, g, b, bgR, bgG, bgB) <= 45) {
        matchingCorners += 1;
      }
    }
    if (matchingCorners < 3) {
      return { canvas, changed: false };
    }

    const hardTolerance = 42;
    const softTolerance = 78;
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    const enqueue = (x: number, y: number) => {
      const pos = y * w + x;
      if (visited[pos]) return;
      const i = pos * 4;
      const a = data[i + 3];
      if (a <= 25) {
        visited[pos] = 1;
        queue[tail++] = pos;
        return;
      }
      const dist = colorDistance(data[i], data[i + 1], data[i + 2], bgR, bgG, bgB);
      if (dist <= hardTolerance) {
        visited[pos] = 1;
        queue[tail++] = pos;
      }
    };

    for (let x = 0; x < w; x++) {
      enqueue(x, 0);
      enqueue(x, h - 1);
    }
    for (let y = 1; y < h - 1; y++) {
      enqueue(0, y);
      enqueue(w - 1, y);
    }

    if (tail === 0) {
      return { canvas, changed: false };
    }

    const removed = new Uint8Array(w * h);
    while (head < tail) {
      const pos = queue[head++];
      removed[pos] = 1;
      const x = pos % w;
      const y = (pos - x) / w;

      if (x > 0) enqueue(x - 1, y);
      if (x + 1 < w) enqueue(x + 1, y);
      if (y > 0) enqueue(x, y - 1);
      if (y + 1 < h) enqueue(x, y + 1);
    }

    // Safety: if > 96% of the image would vanish, keep the original intact
    if (head > w * h * 0.96) {
      return { canvas, changed: false };
    }

    for (let pos = 0; pos < w * h; pos++) {
      if (removed[pos]) {
        data[pos * 4 + 3] = 0;
      }
    }

    // Soft feather pass on immediate non-removed neighbors of removed pixels
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const pos = y * w + x;
        if (removed[pos]) continue;
        const touchesRemoved =
          removed[pos - 1] || removed[pos + 1] || removed[pos - w] || removed[pos + w];
        if (!touchesRemoved) continue;
        const i = pos * 4;
        const dist = colorDistance(data[i], data[i + 1], data[i + 2], bgR, bgG, bgB);
        if (dist < softTolerance) {
          const factor = Math.max(
            0,
            Math.min(1, (dist - hardTolerance) / (softTolerance - hardTolerance))
          );
          data[i + 3] = Math.round(data[i + 3] * factor);
        }
      }
    }

    ctx.putImageData(imageData, 0, 0);
    return { canvas, changed: true };
  } catch {
    return null;
  }
}

/**
 * Returns a cached transparent PNG data URL if `src` had a solid edge background,
 * or returns `src` untouched if already transparent / disallowed / CORS-restricted.
 */
export async function resolveTransparentLogoSrc(src: string): Promise<string> {
  const trimmed = (src || '').trim();
  if (!trimmed || typeof window === 'undefined') return trimmed;
  if (KNOWN_TRANSPARENT_LOGO_PATHS.has(trimmed)) return trimmed;
  if (!isAllowedLogoSource(trimmed)) return trimmed;

  const cached = processedCache.get(trimmed);
  if (cached) return cached;

  const pending = inFlightCache.get(trimmed);
  if (pending) return pending;

  const task = (async () => {
    try {
      const img = await loadCorsImage(trimmed);
      if (!img) {
        processedCache.set(trimmed, trimmed);
        return trimmed;
      }
      const result = removeSolidEdgeBackground(img, 512);
      if (!result || !result.changed) {
        processedCache.set(trimmed, trimmed);
        return trimmed;
      }
      const output = result.canvas.toDataURL('image/png');
      processedCache.set(trimmed, output);
      return output;
    } catch {
      processedCache.set(trimmed, trimmed);
      return trimmed;
    } finally {
      inFlightCache.delete(trimmed);
    }
  })();

  inFlightCache.set(trimmed, task);
  return task;
}
