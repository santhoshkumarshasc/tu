export interface ImageCompressOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  maxDataUrlLength?: number;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

export function isDataImageUrl(value: string | undefined | null): boolean {
  if (!value) return false;
  return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value.trim());
}

export function isValidCustomImageSource(
  value: string | undefined | null,
  allowEmpty = true
): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return allowEmpty;
  if (isDataImageUrl(trimmed)) {
    return trimmed.length <= 350_000;
  }
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('/src/assets/')) {
    return trimmed.length <= 400;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read local image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Unable to read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Selected file could not be decoded as a valid image.'));
    img.src = src;
  });
}

/**
 * Converts a local image File into an optimized Data URL suitable for
 * Discord multipart embed uploads, inline HTML emails, and persistence.
 */
export async function processLocalImageFile(
  file: File,
  options: ImageCompressOptions = {}
): Promise<{ dataUrl: string; width: number; height: number; approxBytes: number; fileName: string }> {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Unsupported image format. Please choose a PNG, JPG, WEBP, or GIF file.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Image file is too large (max 8 MB). Please select a smaller image.');
  }

  const maxWidth = options.maxWidth ?? 900;
  const maxHeight = options.maxHeight ?? 600;
  const initialQuality = options.quality ?? 0.86;
  const maxDataUrlLength = options.maxDataUrlLength ?? 180_000;

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  // If it's a small GIF or small PNG that already fits within limits, keep original
  if (
    (file.type === 'image/gif' || file.type === 'image/png') &&
    rawDataUrl.length <= maxDataUrlLength &&
    img.width <= maxWidth &&
    img.height <= maxHeight
  ) {
    return {
      dataUrl: rawDataUrl,
      width: img.width,
      height: img.height,
      approxBytes: Math.round((rawDataUrl.length * 3) / 4),
      fileName: file.name,
    };
  }

  let targetW = img.width || maxWidth;
  let targetH = img.height || maxHeight;
  if (targetW > maxWidth || targetH > maxHeight) {
    const ratio = Math.min(maxWidth / targetW, maxHeight / targetH);
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas context unavailable for image processing.');
  }

  ctx.clearRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  // Preserve transparency for PNG/WebP logos, mascots, and character renders whenever possible
  const hasTransparencyFormat = file.type === 'image/png' || file.type === 'image/webp';
  let outputDataUrl = '';
  if (file.type === 'image/png' && targetW <= 512 && targetH <= 512) {
    const pngAttempt = canvas.toDataURL('image/png');
    if (pngAttempt.length <= maxDataUrlLength) {
      outputDataUrl = pngAttempt;
    }
  }
  if (!outputDataUrl && hasTransparencyFormat) {
    const webpAttempt = canvas.toDataURL('image/webp', initialQuality);
    if (webpAttempt.startsWith('data:image/webp') && webpAttempt.length <= maxDataUrlLength) {
      outputDataUrl = webpAttempt;
    }
  }
  if (!outputDataUrl) {
    outputDataUrl = canvas.toDataURL(hasTransparencyFormat ? 'image/webp' : 'image/jpeg', initialQuality);
  }

  // Step down quality/size if output exceeds maxDataUrlLength
  let currentQuality = initialQuality;
  const stepFormat = hasTransparencyFormat ? 'image/webp' : 'image/jpeg';
  while (outputDataUrl.length > maxDataUrlLength && currentQuality > 0.42) {
    currentQuality -= 0.12;
    outputDataUrl = canvas.toDataURL(stepFormat, currentQuality);
  }

  let scaleAttempts = 0;
  while (outputDataUrl.length > maxDataUrlLength && scaleAttempts < 5 && (targetW > 48 || targetH > 48)) {
    scaleAttempts += 1;
    const scale = 0.72;
    const smallerW = Math.max(1, Math.round(targetW * scale));
    const smallerH = Math.max(1, Math.round(targetH * scale));
    canvas.width = smallerW;
    canvas.height = smallerH;
    ctx.clearRect(0, 0, smallerW, smallerH);
    ctx.drawImage(img, 0, 0, smallerW, smallerH);
    targetW = smallerW;
    targetH = smallerH;
    outputDataUrl = canvas.toDataURL(stepFormat, Math.max(0.48, 0.72 - scaleAttempts * 0.06));
    if (outputDataUrl.length > maxDataUrlLength) {
      outputDataUrl = canvas.toDataURL('image/jpeg', Math.max(0.45, 0.68 - scaleAttempts * 0.05));
    }
  }

  return {
    dataUrl: outputDataUrl,
    width: targetW,
    height: targetH,
    approxBytes: Math.round((outputDataUrl.length * 3) / 4),
    fileName: file.name,
  };
}

export interface CustomPortalMediaStore {
  discordAvatarUrl: string;
  discordEmbedBannerUrl: string;
  discordEmbedThumbnailUrl: string;
  emailHeaderLogoUrl: string;
  emailHeroBannerUrl: string;
}

const CUSTOM_MEDIA_STORAGE_KEY = 'ytmod_custom_portal_media_v1';

const DEFAULT_CUSTOM_MEDIA: CustomPortalMediaStore = {
  discordAvatarUrl: '',
  discordEmbedBannerUrl: '',
  discordEmbedThumbnailUrl: '',
  emailHeaderLogoUrl: '',
  emailHeroBannerUrl: '',
};

export function loadCustomPortalMedia(): CustomPortalMediaStore {
  if (typeof window === 'undefined') return { ...DEFAULT_CUSTOM_MEDIA };
  try {
    const raw = window.localStorage.getItem(CUSTOM_MEDIA_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CUSTOM_MEDIA };
    const parsed = JSON.parse(raw) as Partial<CustomPortalMediaStore>;
    return {
      discordAvatarUrl: typeof parsed.discordAvatarUrl === 'string' ? parsed.discordAvatarUrl : '',
      discordEmbedBannerUrl:
        typeof parsed.discordEmbedBannerUrl === 'string' ? parsed.discordEmbedBannerUrl : '',
      discordEmbedThumbnailUrl:
        typeof parsed.discordEmbedThumbnailUrl === 'string' ? parsed.discordEmbedThumbnailUrl : '',
      emailHeaderLogoUrl:
        typeof parsed.emailHeaderLogoUrl === 'string' ? parsed.emailHeaderLogoUrl : '',
      emailHeroBannerUrl:
        typeof parsed.emailHeroBannerUrl === 'string' ? parsed.emailHeroBannerUrl : '',
    };
  } catch {
    return { ...DEFAULT_CUSTOM_MEDIA };
  }
}

export function saveCustomPortalMedia(patch: Partial<CustomPortalMediaStore>): CustomPortalMediaStore {
  const current = loadCustomPortalMedia();
  const next: CustomPortalMediaStore = {
    ...current,
    ...patch,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CUSTOM_MEDIA_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}
