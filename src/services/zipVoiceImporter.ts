/**
 * Client-side streaming voice-model archive importer.
 *
 * The actual unzip work happens in a dedicated Web Worker (see
 * `src/workers/zipVoiceImport.worker.ts`) using `@zip.js/zip.js` with a
 * `BlobReader`, so multi-hundred-megabyte archives are never buffered in RAM
 * on the main thread. Files are written one-by-one into OPFS, with an
 * IndexedDB fallback for browsers without the File System Access API.
 */

export interface VoiceImportProgress {
  current: number;
  total: number;
  entry: string;
  processedBytes: number;
  totalBytes: number;
}

export interface VoiceArchiveRecord {
  id: string;
  fileName: string;
  archiveSizeBytes: number;
  importedAt: string;
  storedFiles: number;
  skippedFiles: number;
  totalBytes: number;
  topLevel: string[];
  hasRvc: boolean;
  hasOnnx: boolean;
  hasIndex: boolean;
  previewPath: string | null;
  previewMime: string | null;
  storage: 'opfs' | 'idb';
}

export interface VoiceStorageQuota {
  usage: number;
  quota: number;
  available: number;
}

const META_KEY = 'netguard_voice_models_v1';
const VOICE_DIR = 'netguard_voice_models';
const IDB_NAME = 'netguard_voice_models';
const IDB_STORE = 'files';
export const VOICE_MODELS_CHANGED_EVENT = 'netguard:voice-models-changed';

export async function getVoiceStorageQuota(): Promise<VoiceStorageQuota> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      const usage = est.usage ?? 0;
      const quota = est.quota ?? 0;
      return { usage, quota, available: Math.max(0, quota - usage) };
    }
  } catch {
    // Storage estimate is best-effort
  }
  return { usage: 0, quota: 0, available: 0 };
}

export function isOpfsSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.storage?.getDirectory);
}

export function listVoiceArchives(): VoiceArchiveRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (rec): rec is VoiceArchiveRecord =>
        Boolean(rec && typeof rec === 'object' && typeof (rec as VoiceArchiveRecord).id === 'string'),
    );
  } catch {
    return [];
  }
}

function persistArchives(records: VoiceArchiveRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(META_KEY, JSON.stringify(records));
  } catch {
    // Metadata is small; ignore quota errors
  }
  window.dispatchEvent(new CustomEvent(VOICE_MODELS_CHANGED_EVENT));
}

function randomArchiveId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return `voice_${Date.now().toString(36)}_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Formats bytes for the Settings UI. */
export function formatVoiceBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 МБ';
  const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export interface ImportVoiceArchiveOptions {
  onProgress?: (progress: VoiceImportProgress) => void;
  signal?: AbortSignal;
}

interface WorkerImportResult {
  storedFiles: number;
  skippedFiles: number;
  totalBytes: number;
  topLevel: string[];
  hasRvc: boolean;
  hasOnnx: boolean;
  hasIndex: boolean;
  previewPath: string | null;
  previewMime: string | null;
  storage: 'opfs' | 'idb';
}

/**
 * Streams a .zip archive through a Web Worker into OPFS (or IndexedDB).
 * There is intentionally NO size cap: large model archives work as long as
 * the browser's real storage quota allows it.
 */
export async function importVoiceArchive(
  file: File,
  options: ImportVoiceArchiveOptions = {},
): Promise<VoiceArchiveRecord> {
  if (!/\.zip$/i.test(file.name) && file.type !== 'application/zip') {
    throw new Error('Поддерживаются только .zip архивы голосовых моделей.');
  }

  const quota = await getVoiceStorageQuota();
  if (quota.quota > 0 && quota.available < file.size * 0.35) {
    throw new Error(
      `Недостаточно места для распаковки: свободно ${formatVoiceBytes(quota.available)}, архив ${formatVoiceBytes(file.size)}. Освободите квоту браузера и повторите импорт.`,
    );
  }

  if (typeof Worker === 'undefined') {
    throw new Error('Web Worker недоступен в этом браузере — потоковый импорт невозможен.');
  }

  const archiveId = randomArchiveId();
  const storage: 'opfs' | 'idb' = isOpfsSupported() ? 'opfs' : 'idb';

  const result = await new Promise<WorkerImportResult>((resolve, reject) => {
    const worker = new Worker(new URL('../workers/zipVoiceImport.worker.ts', import.meta.url), {
      type: 'module',
    });
    let settled = false;
    const cleanup = () => {
      worker.terminate();
      options.signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      void cleanupArchiveFiles(archiveId);
      reject(new DOMException('Импорт голосовой модели отменён', 'AbortError'));
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    worker.onmessage = (event: MessageEvent<
      | { type: 'progress'; current: number; total: number; entry: string; processedBytes: number; totalBytes: number }
      | { type: 'done'; result: WorkerImportResult }
      | { type: 'error'; message: string }
    >) => {
      const msg = event.data;
      if (!msg || settled) return;
      if (msg.type === 'progress') {
        options.onProgress?.({
          current: msg.current,
          total: msg.total,
          entry: msg.entry,
          processedBytes: msg.processedBytes,
          totalBytes: msg.totalBytes,
        });
        return;
      }
      if (msg.type === 'done') {
        settled = true;
        cleanup();
        resolve(msg.result);
        return;
      }
      settled = true;
      cleanup();
      void cleanupArchiveFiles(archiveId);
      reject(new Error(msg.message || 'Ошибка распаковки архива'));
    };
    worker.onerror = (event) => {
      if (settled) return;
      settled = true;
      cleanup();
      void cleanupArchiveFiles(archiveId);
      reject(new Error(event.message || 'Сбой Web Worker при распаковке ZIP'));
    };

    worker.postMessage({ type: 'import', file, archiveId, storage });
  });

  const record: VoiceArchiveRecord = {
    id: archiveId,
    fileName: file.name,
    archiveSizeBytes: file.size,
    importedAt: new Date().toISOString(),
    storedFiles: result.storedFiles,
    skippedFiles: result.skippedFiles,
    totalBytes: result.totalBytes,
    topLevel: result.topLevel,
    hasRvc: result.hasRvc,
    hasOnnx: result.hasOnnx,
    hasIndex: result.hasIndex,
    previewPath: result.previewPath,
    previewMime: result.previewMime,
    storage: result.storage,
  };
  persistArchives([record, ...listVoiceArchives()]);
  return record;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

/** Returns an object URL for the extracted audio preview (caller must revoke it). */
export async function loadVoicePreviewUrl(record: VoiceArchiveRecord): Promise<string | null> {
  if (!record.previewPath) return null;
  if (record.storage === 'opfs' && isOpfsSupported()) {
    try {
      const root = await navigator.storage.getDirectory();
      const voiceRoot = await root.getDirectoryHandle(VOICE_DIR);
      const archiveDir = await voiceRoot.getDirectoryHandle(record.id);
      const handle = await archiveDir.getFileHandle(record.previewPath);
      const blob = await handle.getFile();
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  }
  try {
    const db = await openIdb();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(`${record.id}/${record.previewPath}`);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
    });
    db.close();
    return blob ? URL.createObjectURL(blob) : null;
  } catch {
    return null;
  }
}

/** Deletes raw files for an archiveId from OPFS and IndexedDB without touching metadata. */
async function cleanupArchiveFiles(archiveId: string): Promise<void> {
  if (isOpfsSupported()) {
    try {
      const root = await navigator.storage.getDirectory();
      const voiceRoot = await root.getDirectoryHandle(VOICE_DIR, { create: true });
      await voiceRoot.removeEntry(archiveId, { recursive: true });
    } catch {
      // Directory may not exist (IDB fallback or aborted before creation) — continue cleanup
    }
  }
  try {
    const db = await openIdb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const prefix = `${archiveId}/`;
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) cursor.delete();
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // Ignore IDB cleanup failures on browsers without IndexedDB
  }
}

/** Removes the archive files (OPFS or IndexedDB) and its metadata record. */
export async function deleteVoiceArchive(archiveId: string): Promise<void> {
  await cleanupArchiveFiles(archiveId);
  persistArchives(listVoiceArchives().filter((rec) => rec.id !== archiveId));
}
