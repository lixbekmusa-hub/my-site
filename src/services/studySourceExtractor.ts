/**
 * Hybrid client-first multimodal extractor for Study sources.
 * Keeps heavy .pdf / .mp4 / .mp3 binaries out of Cloudflare Worker RAM (128 MB):
 * - Text (.txt/.md/.csv/.log): UTF-8 with Windows-1251 fallback
 * - PDF (.pdf): dynamic import('pdfjs-dist') + CDN worker, scan-PDF detector (<50 chars/page)
 * - Video (.mp4/.webm/.mov): hidden <video> + <canvas> keyframes + 16kHz mono WAV audio chunks
 * - Audio (.mp3/.wav/.m4a): chunked 16kHz mono WAV slices
 */
import type { StudySourceKind } from '../../functions/api/study/studySchemas';

export const ACCEPTED_STUDY_EXTENSIONS = '.pdf,.txt,.md,.csv,.log,.mp4,.webm,.mov,.mkv,.m4v,.mp3,.wav,.m4a,.ogg,.aac';

export interface ExtractedImageFrame {
  marker: string;
  base64: string;
  mimeType: 'image/jpeg';
  timestampSeconds?: number;
  pageNumber?: number;
}

export interface ExtractedAudioChunk {
  index: number;
  total: number;
  startSeconds: number;
  durationSeconds: number;
  base64: string;
  mimeType: string;
}

export interface TextChunk {
  index: number;
  total: number;
  markerRange: string;
  text: string;
}

export interface PdfExtractionResult {
  text: string;
  totalPages: number;
  extractedChars: number;
  ocrPages: ExtractedImageFrame[];
  isScannedLikely: boolean;
  workerMode: 'local' | 'fallback';
}

export interface VideoExtractionResult {
  durationSeconds: number;
  keyframes: ExtractedImageFrame[];
  audioChunks: ExtractedAudioChunk[];
  audioFallbackNote?: string;
}

export function detectStudyFileKind(fileName: string, mimeType = ''): StudySourceKind {
  const lower = fileName.toLowerCase();
  const mime = mimeType.toLowerCase();
  if (lower.endsWith('.pdf') || mime === 'application/pdf') return 'pdf';
  if (/\.(mp4|webm|mov|mkv|m4v)$/.test(lower) || mime.startsWith('video/')) return 'video';
  if (/\.(mp3|wav|m4a|ogg|aac)$/.test(lower) || mime.startsWith('audio/')) return 'audio';
  return 'text';
}

export function formatMmSs(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mm = Math.floor(sec / 60);
  const ss = sec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

/**
 * Decodes raw bytes as UTF-8 strictly; if invalid UTF-8 sequences are detected
 * (common in Cyrillic .txt notes exported from Windows), falls back to windows-1251.
 */
export function decodeTextBuffer(buffer: ArrayBuffer | Uint8Array): { text: string; encoding: 'utf-8' | 'windows-1251' } {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  // Strip UTF-8 BOM if present
  const slice = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
    ? bytes.subarray(3)
    : bytes;
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return { text: decoder.decode(slice), encoding: 'utf-8' };
  } catch {
    try {
      const winDecoder = new TextDecoder('windows-1251');
      return { text: winDecoder.decode(slice), encoding: 'windows-1251' };
    } catch {
      return { text: new TextDecoder('utf-8').decode(slice), encoding: 'utf-8' };
    }
  }
}

export async function extractTextFile(file: File): Promise<{ text: string; encoding: 'utf-8' | 'windows-1251' }> {
  const buf = await file.arrayBuffer();
  return decodeTextBuffer(buf);
}

/**
 * Splits long text into overlapping chunks (~13k chars) preserving paragraph/page boundaries
 * for Map-Reduce analysis.
 */
export function splitIntoOverlappingChunks(
  text: string,
  chunkSize = 13_000,
  overlap = 1_200,
): TextChunk[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= chunkSize) {
    return [{ index: 1, total: 1, markerRange: detectMarkerRange(clean, 1), text: clean }];
  }

  const rawChunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + chunkSize);
    if (end < clean.length) {
      const nextBreak = clean.lastIndexOf('\n\n', end);
      if (nextBreak > start + chunkSize * 0.55) {
        end = nextBreak;
      } else {
        const lineBreak = clean.lastIndexOf('\n', end);
        if (lineBreak > start + chunkSize * 0.65) end = lineBreak;
      }
    }
    const piece = clean.slice(start, end).trim();
    if (piece) rawChunks.push(piece);
    if (end >= clean.length) break;
    start = Math.max(start + 1, end - overlap);
  }

  return rawChunks.map((chunk, idx) => ({
    index: idx + 1,
    total: rawChunks.length,
    markerRange: detectMarkerRange(chunk, idx + 1),
    text: chunk,
  }));
}

function detectMarkerRange(chunk: string, fallbackIdx: number): string {
  const pageMatches = [...chunk.matchAll(/\[Стр\.\s*(\d+)\]/g)].map((m) => Number(m[1]));
  if (pageMatches.length >= 2) return `[Стр. ${pageMatches[0]}–${pageMatches[pageMatches.length - 1]}]`;
  if (pageMatches.length === 1) return `[Стр. ${pageMatches[0]}]`;
  const timeMatches = [...chunk.matchAll(/\[(\d{2}:\d{2})\]/g)].map((m) => m[1]);
  if (timeMatches.length >= 2) return `[${timeMatches[0]}–${timeMatches[timeMatches.length - 1]}]`;
  if (timeMatches.length === 1) return `[${timeMatches[0]}]`;
  return `Фрагмент ${fallbackIdx}`;
}

export function isPdfPageScanned(pageText: string): boolean {
  const compact = pageText.replace(/\s+/g, '');
  return compact.length < 50;
}

function canvasToJpegBase64(canvas: HTMLCanvasElement, quality = 0.78): string {
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return dataUrl.replace(/^data:image\/jpeg;base64,/, '');
}

/**
 * Dynamically imports `pdfjs-dist` strictly in the browser (never bundled into Worker!).
 * Uses a local same-origin Vite `?url` worker asset to avoid CDN 404/CORS failures.
 * Extracts text per page with `[Стр. N]` markers and renders scanned pages (<50 chars)
 * to JPEG <= 1000px (quality 0.75) for Vision OCR.
 */
export async function extractPdfClient(
  file: File,
  onProgress: (message: string, ratio: number) => void,
  signal?: AbortSignal,
): Promise<PdfExtractionResult> {
  onProgress('Загрузка локального движка PDF…', 0.05);
  const pdfjsLib = await import('pdfjs-dist');
  let workerMode: 'local' | 'fallback' = 'local';
  try {
    const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    if (workerMod?.default) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
    } else {
      throw new Error('Локальный URL PDF-воркера пуст');
    }
  } catch {
    workerMode = 'fallback';
    // Avoid blocking on broken external CDN; disable worker fallback cleanly when needed
    pdfjsLib.GlobalWorkerOptions.workerSrc = '';
  }

  const arrayBuffer = await file.arrayBuffer();
  const dataBytes = new Uint8Array(arrayBuffer);
  let pdfDoc: Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: dataBytes,
      disableFontFace: true,
      useSystemFonts: true,
    });
    pdfDoc = await loadingTask.promise;
  } catch (firstErr) {
    // Retry once without external worker if worker script failed to spawn
    if (workerMode === 'local') {
      workerMode = 'fallback';
      pdfjsLib.GlobalWorkerOptions.workerSrc = '';
      try {
        const retryTask = pdfjsLib.getDocument({
          data: new Uint8Array(arrayBuffer),
          disableFontFace: true,
          useSystemFonts: true,
        });
        pdfDoc = await retryTask.promise;
      } catch (retryErr) {
        const msg = retryErr instanceof Error ? retryErr.message : String(firstErr);
        throw new Error(`Не удалось прочитать PDF (${msg}). Проверьте, что файл не защищён паролем и не повреждён.`);
      }
    } else {
      const msg = firstErr instanceof Error ? firstErr.message : 'ошибка формата';
      throw new Error(`Не удалось прочитать PDF (${msg}).`);
    }
  }

  const totalPages = pdfDoc.numPages;
  const pageTexts: string[] = [];
  const scannedPageNums: number[] = [];
  let extractedChars = 0;

  for (let p = 1; p <= totalPages; p += 1) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    onProgress(`Чтение текста PDF: стр. ${p}/${totalPages}`, 0.05 + (p / totalPages) * 0.55);
    const page = await pdfDoc.getPage(p);
    const content = await page.getTextContent();
    const lines: string[] = [];
    for (const item of content.items) {
      if ('str' in item && typeof item.str === 'string') {
        lines.push(item.str);
        if (item.hasEOL) lines.push('\n');
        else lines.push(' ');
      }
    }
    const pageText = lines.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    extractedChars += pageText.length;
    if (isPdfPageScanned(pageText)) {
      scannedPageNums.push(p);
      pageTexts.push(`[Стр. ${p}]\n{{OCR_PENDING_${p}}}`);
    } else {
      pageTexts.push(`[Стр. ${p}]\n${pageText}`);
    }
  }

  onProgress(
    `Извлечено ${totalPages} стр., ${extractedChars.toLocaleString('ru-RU')} символов`,
    0.6,
  );

  // Cap OCR rendering at first 30 scanned pages to preserve responsiveness
  const ocrPages: ExtractedImageFrame[] = [];
  const toRender = scannedPageNums.slice(0, 30);
  if (toRender.length > 0) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (ctx) {
      for (let i = 0; i < toRender.length; i += 1) {
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        const pageNum = toRender[i];
        onProgress(`Подготовка сканов для OCR: ${i + 1}/${toRender.length} (≤1000px JPEG)`, 0.6 + ((i + 1) / toRender.length) * 0.35);
        const page = await pdfDoc.getPage(pageNum);
        const baseViewport = page.getViewport({ scale: 1 });
        const maxSide = 1000;
        const scale = Math.min(2.0, maxSide / Math.max(baseViewport.width, baseViewport.height, 1));
        const viewport = page.getViewport({ scale });
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        ocrPages.push({
          marker: `[Стр. ${pageNum}]`,
          pageNumber: pageNum,
          mimeType: 'image/jpeg',
          base64: canvasToJpegBase64(canvas, 0.75),
        });
      }
    }
  }

  const isScannedLikely = totalPages > 0 && scannedPageNums.length / totalPages >= 0.45;
  return {
    text: pageTexts.join('\n\n'),
    totalPages,
    extractedChars,
    ocrPages,
    isScannedLikely,
    workerMode,
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function encodeWav16kMono(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

/**
 * Decodes audio in browser via AudioContext -> resamples to 16kHz mono WAV chunks (~60s each,
 * ~1.92MB raw / ~2.56MB base64 — strictly under Cloudflare Worker 128 MB RAM budget).
 */
export const DEFAULT_AUDIO_CHUNK_SEC = 60;
export const MAX_DIRECT_AUDIO_BYTES = 2.5 * 1024 * 1024;
const DECODE_AUDIO_TIMEOUT_MS = 20_000;

export async function extractAudioChunksClient(
  file: File,
  onProgress: (message: string, ratio: number) => void,
  signal?: AbortSignal,
  chunkDurationSec = DEFAULT_AUDIO_CHUNK_SEC,
): Promise<{ chunks: ExtractedAudioChunk[]; durationSeconds: number; fallbackNote?: string }> {
  // Fast path: small native audio file <= 2.5MB raw (~3.3MB base64) sends directly
  if (file.size <= MAX_DIRECT_AUDIO_BYTES && /\.(mp3|wav|m4a|ogg|aac)$/i.test(file.name)) {
    onProgress('Подготовка аудиофайла…', 0.3);
    const buf = await file.arrayBuffer();
    const ext = file.name.toLowerCase().split('.').pop() || 'mp3';
    const mime =
      ext === 'wav' ? 'audio/wav'
        : ext === 'm4a' ? 'audio/mp4'
          : ext === 'ogg' ? 'audio/ogg'
            : ext === 'aac' ? 'audio/aac'
              : 'audio/mpeg';
    return {
      chunks: [{
        index: 1,
        total: 1,
        startSeconds: 0,
        durationSeconds: 0,
        base64: arrayBufferToBase64(buf),
        mimeType: mime,
      }],
      durationSeconds: 0,
    };
  }

  if (file.size > 180 * 1024 * 1024) {
    return {
      chunks: [],
      durationSeconds: 0,
      fallbackNote: 'Файл больше 180 МБ: аудиодорожка не декодировалась в RAM браузера — использованы ключевые слайды.',
    };
  }

  onProgress('Декодирование аудиодорожки (16 кГц моно, таймаут 20 сек)…', 0.25);
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return {
      chunks: [],
      durationSeconds: 0,
      fallbackNote: 'Браузер не поддерживает AudioContext — анализ выполнен только по слайдам.',
    };
  }

  const ctx = new AudioCtx();
  let decodeTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    const rawBuf = await file.arrayBuffer();
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const decoded = await Promise.race<AudioBuffer>([
      ctx.decodeAudioData(rawBuf.slice(0)),
      new Promise<never>((_, reject) => {
        decodeTimer = setTimeout(
          () => reject(new Error('Таймаут декодирования аудио (20 сек). Кодек не поддерживается или файл слишком тяжёлый.')),
          DECODE_AUDIO_TIMEOUT_MS,
        );
      }),
    ]);
    if (decodeTimer) {
      clearTimeout(decodeTimer);
      decodeTimer = undefined;
    }

    const targetRate = 16000;
    const totalDuration = decoded.duration;
    const numChannels = decoded.numberOfChannels;
    const srcRate = decoded.sampleRate;

    // Mix down to mono float array
    const monoSrc = new Float32Array(decoded.length);
    for (let ch = 0; ch < numChannels; ch += 1) {
      const chData = decoded.getChannelData(ch);
      for (let i = 0; i < decoded.length; i += 1) {
        monoSrc[i] += chData[i] / numChannels;
      }
    }

    const safeChunkSec = Math.max(20, Math.min(90, chunkDurationSec));
    const totalChunks = Math.max(1, Math.ceil(totalDuration / safeChunkSec));
    const cappedChunks = Math.min(totalChunks, 40); // Up to ~40 min at 60s chunks
    const chunks: ExtractedAudioChunk[] = [];

    for (let c = 0; c < cappedChunks; c += 1) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const startSec = c * safeChunkSec;
      const endSec = Math.min(totalDuration, startSec + safeChunkSec);
      const dur = Math.max(0.1, endSec - startSec);
      onProgress(`Нарезка аудио: чанк ${c + 1}/${cappedChunks} (${safeChunkSec} сек)`, 0.3 + ((c + 1) / cappedChunks) * 0.65);

      const srcStart = Math.floor(startSec * srcRate);
      const srcEnd = Math.min(monoSrc.length, Math.floor(endSec * srcRate));
      const outLen = Math.max(1, Math.floor(dur * targetRate));
      const resampled = new Float32Array(outLen);
      const ratio = (srcEnd - srcStart) / outLen;
      for (let i = 0; i < outLen; i += 1) {
        const idx = Math.min(srcEnd - 1, Math.floor(srcStart + i * ratio));
        resampled[i] = monoSrc[idx] ?? 0;
      }

      const wavBuf = encodeWav16kMono(resampled, targetRate);
      chunks.push({
        index: c + 1,
        total: cappedChunks,
        startSeconds: Math.floor(startSec),
        durationSeconds: Math.round(dur),
        base64: arrayBufferToBase64(wavBuf),
        mimeType: 'audio/wav',
      });
    }

    const fallbackNote = totalChunks > cappedChunks
      ? `Обработаны первые ${cappedChunks} аудиочанков (~${Math.round((cappedChunks * safeChunkSec) / 60)} мин).`
      : undefined;
    return { chunks, durationSeconds: Math.round(totalDuration), fallbackNote };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    const reason = err instanceof Error ? err.message : 'ошибка кодека/памяти';
    return {
      chunks: [],
      durationSeconds: 0,
      fallbackNote: `Аудиодорожка пропущена (${reason}). Продолжаем разбор по ключевым слайдам (OCR).`,
    };
  } finally {
    if (decodeTimer) clearTimeout(decodeTimer);
    void ctx.close().catch(() => {});
  }
}

function computeFrameSignature(ctx: CanvasRenderingContext2D, w: number, h: number): Uint8Array {
  const sampleW = 24;
  const sampleH = 18;
  const data = ctx.getImageData(0, 0, w, h).data;
  const sig = new Uint8Array(sampleW * sampleH);
  for (let sy = 0; sy < sampleH; sy += 1) {
    const py = Math.min(h - 1, Math.floor(((sy + 0.5) / sampleH) * h));
    for (let sx = 0; sx < sampleW; sx += 1) {
      const px = Math.min(w - 1, Math.floor(((sx + 0.5) / sampleW) * w));
      const off = (py * w + px) * 4;
      sig[sy * sampleW + sx] = Math.round(0.299 * data[off] + 0.587 * data[off + 1] + 0.114 * data[off + 2]);
    }
  }
  return sig;
}

function signatureDiff(a: Uint8Array, b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i] - b[i]);
  return sum / Math.max(1, a.length);
}

/**
 * Extracts keyframes from a local video file via hidden <video> + <canvas>
 * (adaptive 8–15s interval + scene-change check, max 28 frames <= 1024px)
 * and extracts 16kHz mono audio chunks for transcription.
 */
export async function extractVideoClient(
  file: File,
  onProgress: (message: string, ratio: number) => void,
  signal?: AbortSignal,
): Promise<VideoExtractionResult> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  const keyframes: ExtractedImageFrame[] = [];
  let durationSeconds = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Таймаут загрузки метаданных видео.')), 15_000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Браузер не смог открыть видеофайл. Проверьте кодек (рекомендуется MP4/H.264 или WebM).'));
      };
    });

    durationSeconds = Number.isFinite(video.duration) ? video.duration : 0;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const maxSide = 1024;
    const scale = Math.min(1, maxSide / Math.max(vw, vh, 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    if (ctx && durationSeconds > 0.5) {
      const maxSamples = 28;
      const step = Math.max(8, Math.ceil(durationSeconds / maxSamples));
      const timestamps: number[] = [];
      for (let t = 0.5; t < durationSeconds - 0.5 && timestamps.length < maxSamples; t += step) {
        timestamps.push(t);
      }
      if (timestamps.length === 0) timestamps.push(0.5);

      let prevSig: Uint8Array | null = null;
      for (let i = 0; i < timestamps.length; i += 1) {
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        const ts = timestamps[i];
        onProgress(`Извлечение слайдов: ${i + 1}/${timestamps.length} (${formatMmSs(ts)})`, 0.05 + ((i + 1) / timestamps.length) * 0.45);
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(tmr);
            video.onseeked = null;
            video.onerror = null;
            resolve();
          };
          const tmr = setTimeout(finish, 4000);
          video.onseeked = finish;
          video.onerror = finish;
          try {
            video.currentTime = ts;
          } catch {
            finish();
          }
        });

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const sig = computeFrameSignature(ctx, canvas.width, canvas.height);
        const diff = prevSig ? signatureDiff(prevSig, sig) : 999;
        // Keep first frame, every meaningful slide change, or every 3rd sample
        if (!prevSig || diff > 10 || i % 3 === 0) {
          prevSig = sig;
          keyframes.push({
            marker: `[${formatMmSs(ts)}]`,
            timestampSeconds: Math.floor(ts),
            mimeType: 'image/jpeg',
            base64: canvasToJpegBase64(canvas, 0.74),
          });
        }
      }
    }
  } finally {
    video.onseeked = null;
    video.onerror = null;
    video.onloadedmetadata = null;
    video.src = '';
    video.load();
    URL.revokeObjectURL(url);
  }

  const audioResult = await extractAudioChunksClient(
    file,
    (msg, r) => onProgress(msg, 0.52 + r * 0.45),
    signal,
    DEFAULT_AUDIO_CHUNK_SEC,
  );

  return {
    durationSeconds: Math.round(durationSeconds || audioResult.durationSeconds),
    keyframes,
    audioChunks: audioResult.chunks,
    audioFallbackNote: audioResult.fallbackNote,
  };
}

export function mergeTimestampedNotes(
  slideItems: Array<{ marker: string; text: string; visualNotes?: string }>,
  transcriptSegments: Array<{ timestamp: string; text: string }>,
): string {
  const toSec = (marker: string): number => {
    const m = marker.match(/(\d+):(\d{2})/);
    if (!m) return 0;
    return Number(m[1]) * 60 + Number(m[2]);
  };

  const entries: Array<{ sec: number; text: string }> = [];
  for (const s of slideItems) {
    const parts = [`${s.marker} [СЛАЙД/ЭКРАН] ${s.text.trim()}`];
    if (s.visualNotes?.trim()) parts.push(`Схема: ${s.visualNotes.trim()}`);
    entries.push({ sec: toSec(s.marker), text: parts.join('\n') });
  }
  for (const seg of transcriptSegments) {
    const mk = seg.timestamp.startsWith('[') ? seg.timestamp : `[${seg.timestamp}]`;
    entries.push({ sec: toSec(mk), text: `${mk} [РЕЧЬ] ${seg.text.trim()}` });
  }

  entries.sort((a, b) => a.sec - b.sec);
  return entries.map((e) => e.text).join('\n\n');
}

export interface OutlineMatchInput {
  order: number;
  title: string;
  sourceRef: string;
  keyTopics: string[];
  requiredFacts?: string[];
}

function parseMmSsToSeconds(value: string): number | null {
  const m = value.match(/(\d{1,3}):(\d{2})/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function parsePageRange(sourceRef: string): [number, number] | null {
  const rangeMatch = sourceRef.match(/(?:стр\.?|page|p\.?)\s*(\d+)\s*[-–—]\s*(\d+)/i);
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    return a <= b ? [a, b] : [b, a];
  }
  const singleMatch = sourceRef.match(/(?:стр\.?|page|p\.?)\s*(\d+)/i);
  if (singleMatch) {
    const p = Number(singleMatch[1]);
    return [p, p];
  }
  return null;
}

function parseTimeRange(sourceRef: string): [number, number] | null {
  const matches = [...sourceRef.matchAll(/\d{1,3}:\d{2}/g)].map((m) => parseMmSsToSeconds(m[0])).filter((v): v is number => v !== null);
  if (matches.length >= 2) {
    return matches[0] <= matches[1] ? [matches[0], matches[1]] : [matches[1], matches[0]];
  }
  if (matches.length === 1) {
    return [Math.max(0, matches[0] - 30), matches[0] + 180];
  }
  return null;
}

function extractSearchKeywords(outline: OutlineMatchInput): string[] {
  const bag = [
    outline.title,
    ...outline.keyTopics,
    ...(outline.requiredFacts ?? []),
  ]
    .join(' ')
    .toLowerCase();
  const tokens = bag.match(/[a-zа-яё0-9_/-]{3,}/gi) ?? [];
  const stop = new Set(['для', 'как', 'что', 'это', 'при', 'или', 'без', 'под', 'над', 'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'урок', 'тема', 'часть']);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const t of tokens) {
    const norm = t.toLowerCase();
    if (norm.length < 3 || stop.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    result.push(norm);
  }
  return result.slice(0, 28);
}

/**
 * Selects the most relevant excerpt for a lesson outline using:
 * 1) Exact `[Стр. N]` or `[MM:SS]` marker matching parsed from `outline.sourceRef`,
 * 2) Keyword overlap scoring across overlapping text blocks (`keyTopics` + `requiredFacts` + `title`),
 * 3) Optional Map-Reduce summary context so middle/end lessons never lose global facts.
 */
export function selectRelevantContextForOutline(
  fullText: string,
  outline: OutlineMatchInput,
  totalOutlines: number,
  mapSummary?: string,
  maxChars = 24_000,
): string {
  const clean = fullText.trim();
  const summaryBudget = mapSummary ? Math.min(3_500, mapSummary.length) : 0;
  const bodyBudget = Math.max(8_000, maxChars - (summaryBudget > 0 ? summaryBudget + 120 : 0));

  let selectedBody = '';

  if (clean.length <= bodyBudget) {
    selectedBody = clean;
  } else {
    // 1. Try marker-based block selection (`[Стр. N]` or `[MM:SS]`)
    const pageRange = parsePageRange(outline.sourceRef);
    const timeRange = parseTimeRange(outline.sourceRef);

    const blocks = clean.split(/(?=\[(?:Стр\.\s*\d+|\d{1,3}:\d{2})\])/g).map((b) => b.trim()).filter(Boolean);

    if (blocks.length > 1 && (pageRange || timeRange)) {
      const matched: string[] = [];
      for (const block of blocks) {
        if (pageRange) {
          const pm = block.match(/^\[Стр\.\s*(\d+)\]/i);
          if (pm) {
            const p = Number(pm[1]);
            // Include +/- 1 neighbor page for continuity across breaks
            if (p >= pageRange[0] - 1 && p <= pageRange[1] + 1) {
              matched.push(block);
            }
          }
        } else if (timeRange) {
          const tm = block.match(/^\[(\d{1,3}:\d{2})\]/);
          if (tm) {
            const sec = parseMmSsToSeconds(tm[1]);
            if (sec !== null && sec >= timeRange[0] - 25 && sec <= timeRange[1] + 45) {
              matched.push(block);
            }
          }
        }
      }
      if (matched.length > 0) {
        selectedBody = matched.join('\n\n').slice(0, bodyBudget);
      }
    }

    // 2. Score overlapping chunks by keyword hits (catches topics in middle/end even without exact markers)
    if (selectedBody.length < 600) {
      const keywords = extractSearchKeywords(outline);
      const segments = splitIntoOverlappingChunks(clean, 5_000, 600);
      if (keywords.length > 0 && segments.length > 0) {
        const scored = segments.map((seg, idx) => {
          const lower = seg.text.toLowerCase();
          let score = 0;
          for (const kw of keywords) {
            if (lower.includes(kw)) {
              score += kw.length >= 6 ? 3 : 2;
            }
          }
          // Gentle tie-breaker towards proportional position
          const expectedIdx = (Math.max(0, outline.order - 1) / Math.max(1, totalOutlines - 1)) * Math.max(1, segments.length - 1);
          const distPenalty = Math.abs(idx - expectedIdx) * 0.15;
          return { seg, idx, score: score - distPenalty };
        });

        scored.sort((a, b) => b.score - a.score);
        const picked: typeof scored = [];
        let used = 0;
        const maxChunks = Math.max(1, Math.min(4, Math.floor(bodyBudget / 4_000)));
        for (const cand of scored) {
          if (cand.score <= 0) break;
          if (picked.length >= maxChunks) break;
          const addLen = cand.seg.text.length + (picked.length > 0 ? 7 : 0);
          if (picked.length > 0 && used + addLen > bodyBudget) continue;
          picked.push(cand);
          used += addLen;
        }
        if (picked.length > 0) {
          picked.sort((a, b) => a.idx - b.idx);
          selectedBody = picked.map((t) => t.seg.text).join('\n\n---\n\n').slice(0, bodyBudget);
        }
      }
    }

    // 3. Final positional fallback
    if (!selectedBody) {
      const approxIdx = Math.max(0, outline.order - 1);
      const segLen = Math.ceil(clean.length / Math.max(1, totalOutlines));
      const start = Math.max(0, approxIdx * segLen - 2_000);
      selectedBody = clean.slice(start, start + bodyBudget);
    }
  }

  if (summaryBudget > 0 && mapSummary) {
    return [
      '[ОБЩАЯ КАРТА ВСЕГО ДОКУМЕНТА — ДЛЯ СВЯЗНОСТИ И СОХРАНЕНИЯ ВСЕХ ФАКТОВ]',
      mapSummary.slice(0, summaryBudget),
      '',
      '[ЦЕЛЕВОЙ ИСХОДНЫЙ ФРАГМЕНТ ДЛЯ ЭТОГО УРОКА]',
      selectedBody,
    ].join('\n');
  }

  return selectedBody;
}
