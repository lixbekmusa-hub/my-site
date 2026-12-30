/**
 * One-click downloader & detector for built-in recommended offline voice packs:
 * - `ru_RU-irina-medium` (Piper ONNX, Russian female, ~63 MB, OPFS/IDB cached)
 * - Optional Kokoro-82M Japanese anime pack (`jf_alpha`) status detection
 */
import {
  formatBytesCompact,
  getVoicePacksSnapshot,
  saveSingleVoicePackBlob,
  saveVoicePackMetadata,
  type VoicePackRecord,
} from './voicePackDb';
import { emptyCategories } from './zipImportHelpers';

export const BUILTIN_IRINA_PACK_ID = 'builtin-piper-ru-irina-medium';
const IRINA_BASE_URL = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/ru/ru_RU/irina/medium';
const IRINA_ONNX_URL = `${IRINA_BASE_URL}/ru_RU-irina-medium.onnx`;
const IRINA_JSON_URL = `${IRINA_BASE_URL}/ru_RU-irina-medium.onnx.json`;
const IRINA_ESTIMATED_BYTES = 63_201_294;

export interface BuiltinDownloadProgress {
  pct: number;
  detail: string;
}

export function isBuiltinIrinaInstalled(): boolean {
  return getVoicePacksSnapshot().some((p) => p.id === BUILTIN_IRINA_PACK_ID);
}

/**
 * Finds an imported Kokoro / Japanese voice pack (e.g. `jf_alpha`) for `[jp: ...]` interjections.
 */
export function findInstalledJapaneseVoicePack(): VoicePackRecord | null {
  const packs = getVoicePacksSnapshot();
  return (
    packs.find((p) => {
      const hay = `${p.name} ${p.originalFileName} ${p.language ?? ''}`.toLowerCase();
      return (
        (hay.includes('kokoro') || hay.includes('jf_alpha') || hay.includes('japanese') || hay.includes('jp')) &&
        (p.type === 'onnx' || p.audioCount > 0)
      );
    }) ?? null
  );
}

async function fetchBlobWithProgress(
  url: string,
  expectedTotal: number,
  onChunk: (loaded: number, total: number) => void,
): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Не удалось скачать файл (${res.status}). Проверьте интернет или загрузите .zip вручную.`);
  }
  const contentLen = Number(res.headers.get('content-length') || 0);
  const total = contentLen > 0 ? contentLen : expectedTotal;

  if (!res.body) {
    const blob = await res.blob();
    onChunk(blob.size, blob.size);
    return blob;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      onChunk(loaded, total);
    }
  }

  return new Blob(chunks as BlobPart[], { type: 'application/octet-stream' });
}

/**
 * Downloads `ru_RU-irina-medium.onnx` + `.onnx.json` directly into OPFS/IndexedDB with live progress.
 */
export async function downloadBuiltinIrinaPack(
  onProgress?: (p: BuiltinDownloadProgress) => void,
): Promise<VoicePackRecord> {
  onProgress?.({ pct: 3, detail: 'Загрузка конфига ru_RU-irina-medium.onnx.json…' });
  const cfgRes = await fetch(IRINA_JSON_URL);
  if (!cfgRes.ok) {
    throw new Error(`Ошибка загрузки конфига Ирины (HTTP ${cfgRes.status}).`);
  }
  const cfgText = await cfgRes.text();
  let sampleRate = 22050;
  try {
    const parsed = JSON.parse(cfgText) as { audio?: { sample_rate?: number } };
    if (typeof parsed.audio?.sample_rate === 'number') sampleRate = parsed.audio.sample_rate;
  } catch {
    // Keep default 22050 Hz
  }

  const cfgBlob = new Blob([cfgText], { type: 'application/json' });
  const modelBlob = await fetchBlobWithProgress(IRINA_ONNX_URL, IRINA_ESTIMATED_BYTES, (loaded, total) => {
    const pct = Math.min(94, 6 + Math.round((loaded / Math.max(1, total)) * 88));
    onProgress?.({
      pct,
      detail: `Загрузка Piper Ирина: ${formatBytesCompact(loaded)} / ${formatBytesCompact(total)}`,
    });
  });

  onProgress?.({ pct: 96, detail: 'Сохранение модели в OPFS / IndexedDB…' });
  const backend = await saveSingleVoicePackBlob(
    BUILTIN_IRINA_PACK_ID,
    'ru_RU-irina-medium.onnx',
    modelBlob,
    'application/octet-stream',
  );
  await saveSingleVoicePackBlob(
    BUILTIN_IRINA_PACK_ID,
    'ru_RU-irina-medium.onnx.json',
    cfgBlob,
    'application/json',
  );

  const record: VoicePackRecord = {
    id: BUILTIN_IRINA_PACK_ID,
    name: 'Ирина (Piper RU) + Аниме-тюнер',
    originalFileName: 'ru_RU-irina-medium.onnx',
    type: 'onnx',
    sizeBytes: modelBlob.size + cfgBlob.size,
    archiveBytes: modelBlob.size + cfgBlob.size,
    skippedBytes: 0,
    storageBackend: backend,
    fileCount: 2,
    importedAt: Date.now(),
    language: 'ru',
    sampleRate,
    onnxModelPath: 'ru_RU-irina-medium.onnx',
    onnxConfigPath: 'ru_RU-irina-medium.onnx.json',
    hasEspeakData: false,
    speakers: [{ id: 0, name: 'Irina (RU Female)' }],
    categories: emptyCategories(),
    audioCount: 0,
    files: [
      { path: 'ru_RU-irina-medium.onnx', name: 'ru_RU-irina-medium.onnx', ext: 'onnx', size: modelBlob.size, kind: 'onnx', persisted: true },
      { path: 'ru_RU-irina-medium.onnx.json', name: 'ru_RU-irina-medium.onnx.json', ext: 'json', size: cfgBlob.size, kind: 'config', persisted: true },
    ],
    unsupportedFiles: [],
    externalHint: 'Офлайн-модель со встроенным RU→IPA конвертером и WSOLA Аниме-тюнером тембра.',
    weightsSaved: true,
    manifestLoaded: false,
  };

  await saveVoicePackMetadata(record);
  onProgress?.({ pct: 100, detail: 'Piper Ирина готова к работе!' });
  return record;
}
