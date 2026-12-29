export interface OptimizedImageResult {
  /** Full data URL (`data:image/jpeg;base64,...`). */
  dataUrl: string;
  /** Pure Base64 payload without data URL prefix. */
  base64: string;
  /** Always `image/jpeg` after canvas optimization. */
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  /** Estimated compressed payload size in bytes. */
  bytes: number;
}

export interface OptimizeImageOptions {
  /** Maximum width or height in pixels. Default: 800. */
  maxSize?: number;
  /** JPEG compression quality (0..1). Default: 0.75. */
  quality?: number;
}

const DEFAULT_MAX_SIZE = 800;
const DEFAULT_QUALITY = 0.75;

function computeTargetSize(
  width: number,
  height: number,
  maxSize: number,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) {
    return { width: 1, height: 1 };
  }
  if (width >= height && width > maxSize) {
    return {
      width: maxSize,
      height: Math.max(1, Math.round((height * maxSize) / width)),
    };
  }
  if (height > width && height > maxSize) {
    return {
      width: Math.max(1, Math.round((width * maxSize) / height)),
      height: maxSize,
    };
  }
  return { width: Math.round(width), height: Math.round(height) };
}

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось декодировать изображение для сжатия.'));
    img.src = src;
  });
}

/**
 * Compresses any uploaded photo (File, Blob, or data/http URL) on the client
 * using HTML5 Canvas to max 800px JPEG @ 0.75 (~80–140 KB) before upload.
 */
export async function optimizeFaceImageDetailed(
  fileOrBase64: string | File | Blob,
  options: OptimizeImageOptions = {},
): Promise<OptimizedImageResult> {
  const maxSize = options.maxSize ?? DEFAULT_MAX_SIZE;
  const quality = options.quality ?? DEFAULT_QUALITY;

  let objectUrl: string | null = null;
  let source = '';
  if (typeof fileOrBase64 === 'string') {
    source = fileOrBase64;
  } else {
    objectUrl = URL.createObjectURL(fileOrBase64);
    source = objectUrl;
  }

  try {
    const img = await loadHtmlImage(source);
    const { width, height } = computeTargetSize(img.naturalWidth || img.width, img.naturalHeight || img.height, maxSize);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Не удалось инициализировать Canvas 2D для оптимизации фото.');
    }

    // Fill warm dark base in case source PNG/WebP has transparent edges
    ctx.fillStyle = '#120E0A';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const comma = dataUrl.indexOf(',');
    const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;

    return {
      dataUrl,
      base64,
      mimeType: 'image/jpeg',
      width,
      height,
      bytes: estimateBase64Bytes(base64),
    };
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Convenience helper returning the compressed JPEG data URL (`data:image/jpeg;base64,...`).
 */
export async function optimizeFaceImage(
  fileOrBase64: string | File | Blob,
  options?: OptimizeImageOptions,
): Promise<string> {
  const result = await optimizeFaceImageDetailed(fileOrBase64, options);
  return result.dataUrl;
}
