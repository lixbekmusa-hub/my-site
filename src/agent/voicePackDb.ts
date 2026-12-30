/**
 * Hybrid OPFS + IndexedDB storage for imported `.zip` voice packs (`netguard_voice_packs`).
 *
 * - Metadata ONLY lives in IndexedDB (`packs` store).
 * - Heavy binary files (.onnx, .wav, .mp3, .pth, .bin) stream file-by-file into OPFS
 *   (`navigator.storage.getDirectory()`) with zero full-archive RAM buffering.
 * - Falls back seamlessly to IndexedDB (`files` store) if OPFS is unavailable.
 * - Uses real `navigator.storage.estimate()` quota instead of a hardcoded 250 MB cap.
 */

export const VOICE_PACK_DB_NAME = 'netguard_voice_packs';
const VOICE_PACK_DB_VERSION = 1;
const STORE_PACKS = 'packs';
const STORE_FILES = 'files';
const OPFS_ROOT_FOLDER = 'netguard_voice_packs';
const MAX_QUOTA_RATIO = 0.7; // Keep 30% safety headroom for browser/app state
const SOFT_MAX_ARCHIVE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB safety ceiling
const MAX_BLOB_URL_CACHE = 32;

export type VoiceStorageBackend = 'opfs' | 'indexeddb';
export type VoicePackType = 'onnx' | 'audiopack' | 'external_required';

export type VoiceReactionCategory =
  | 'greeting'
  | 'confirm'
  | 'thinking'
  | 'error'
  | 'proactive'
  | 'other';

export interface VoicePackFileEntry {
  path: string;
  name: string;
  ext: string;
  size: number;
  kind: 'onnx' | 'config' | 'audio' | 'tokens' | 'unsupported' | 'other';
  category?: VoiceReactionCategory;
  persisted?: boolean;
}

export interface VoicePackSpeaker {
  id: number;
  name: string;
}

export interface VoicePackRecord {
  id: string;
  name: string;
  originalFileName: string;
  type: VoicePackType;
  sizeBytes: number;
  archiveBytes?: number;
  skippedBytes?: number;
  storageBackend?: VoiceStorageBackend;
  fileCount: number;
  importedAt: number;
  language?: string;
  sampleRate?: number;
  onnxModelPath?: string;
  onnxConfigPath?: string;
  tokensPath?: string;
  hasEspeakData?: boolean;
  speakers: VoicePackSpeaker[];
  categories: Record<VoiceReactionCategory, string[]>;
  audioCount: number;
  files: VoicePackFileEntry[];
  unsupportedFiles: string[];
  skippedDuplicates?: string[];
  externalHint?: string;
  weightsSaved?: boolean;
  manifestLoaded?: boolean;
}

interface StoredFileRow {
  id: string; // `${packId}::${path}`
  packId: string;
  path: string;
  mimeType: string;
  size: number;
  blob: Blob;
}

export interface VoicePackBinaryFile {
  path: string;
  mimeType: string;
  blob: Blob;
}

export interface StorageQuotaEstimate {
  supported: boolean;
  backend: VoiceStorageBackend;
  usageBytes: number;
  quotaBytes: number;
  availableBytes: number;
  safeBudgetBytes: number;
}

let packsCache: VoicePackRecord[] = [];
let hydrated = false;
let hydratePromise: Promise<void> | null = null;
const subscribers = new Set<() => void>();
const blobUrlCache = new Map<string, string>(); // LRU: key `${packId}::${path}` -> object URL
let opfsSupportedCache: boolean | null = null;

function makeFileKey(packId: string, path: string): string {
  return `${packId}::${path}`;
}

function encodeOpfsFileName(relPath: string): string {
  // Flat deterministic filename inside pack dir avoids deep nested directory creation limits
  return relPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.\./g, '_')
    .replace(/[^a-zA-Z0-9а-яА-ЯёЁ._-]/g, '_')
    .slice(-180);
}

function hashShort(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function getOpfsEntryName(relPath: string): string {
  const safe = encodeOpfsFileName(relPath);
  return `${hashShort(relPath)}__${safe}`;
}

function notify(): void {
  subscribers.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export async function isOpfsAvailable(): Promise<boolean> {
  if (opfsSupportedCache !== null) return opfsSupportedCache;
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.getDirectory === 'function'
    ) {
      const root = await navigator.storage.getDirectory();
      if (root && typeof root.getDirectoryHandle === 'function') {
        opfsSupportedCache = true;
        return true;
      }
    }
  } catch {
    // Restricted browser context
  }
  opfsSupportedCache = false;
  return false;
}

export async function getStorageQuotaEstimate(): Promise<StorageQuotaEstimate> {
  const opfs = await isOpfsAvailable();
  const backend: VoiceStorageBackend = opfs ? 'opfs' : 'indexeddb';

  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
    try {
      const est = await navigator.storage.estimate();
      const quotaBytes = Number.isFinite(est.quota) && (est.quota ?? 0) > 0
        ? (est.quota as number)
        : SOFT_MAX_ARCHIVE_BYTES;
      const usageBytes = Number.isFinite(est.usage) ? (est.usage as number) : 0;
      const availableBytes = Math.max(0, quotaBytes - usageBytes);
      const safeBudgetBytes = Math.min(SOFT_MAX_ARCHIVE_BYTES, Math.floor(availableBytes * MAX_QUOTA_RATIO));
      return {
        supported: true,
        backend,
        usageBytes,
        quotaBytes,
        availableBytes,
        safeBudgetBytes,
      };
    } catch {
      // Fallback estimate below
    }
  }

  return {
    supported: false,
    backend,
    usageBytes: 0,
    quotaBytes: SOFT_MAX_ARCHIVE_BYTES,
    availableBytes: SOFT_MAX_ARCHIVE_BYTES,
    safeBudgetBytes: Math.floor(SOFT_MAX_ARCHIVE_BYTES * MAX_QUOTA_RATIO),
  };
}

export function checkQuotaForBytes(
  estimate: StorageQuotaEstimate,
  requiredBytes: number,
): { allowed: boolean; warning?: string } {
  if (requiredBytes <= 0) return { allowed: true };
  if (requiredBytes > SOFT_MAX_ARCHIVE_BYTES) {
    return {
      allowed: false,
      warning: `Объём файлов (${formatBytesCompact(requiredBytes)}) превышает безопасный потолок 2 ГБ в браузере.`,
    };
  }
  if (estimate.supported && requiredBytes > estimate.safeBudgetBytes) {
    return {
      allowed: false,
      warning: `Недостаточно свободного места в хранилище браузера (${formatBytesCompact(requiredBytes)} нужно, безопасно доступно ${formatBytesCompact(estimate.safeBudgetBytes)} из ${formatBytesCompact(estimate.availableBytes)}). Удалите старые пакеты или отключите сохранение весов RVC.`,
    };
  }
  return { allowed: true };
}

function openVoiceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB недоступен в этом браузере.'));
      return;
    }
    const req = indexedDB.open(VOICE_PACK_DB_NAME, VOICE_PACK_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PACKS)) {
        db.createObjectStore(STORE_PACKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        const fileStore = db.createObjectStore(STORE_FILES, { keyPath: 'id' });
        fileStore.createIndex('by_pack', 'packId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Не удалось открыть IndexedDB для голосов.'));
  });
}

async function getOpfsPackDir(packId: string, create = false): Promise<FileSystemDirectoryHandle | null> {
  if (!(await isOpfsAvailable())) return null;
  try {
    const root = await navigator.storage.getDirectory();
    const nsDir = await root.getDirectoryHandle(OPFS_ROOT_FOLDER, { create });
    return await nsDir.getDirectoryHandle(packId, { create });
  } catch {
    return null;
  }
}

export async function removeOpfsPackDir(packId: string): Promise<void> {
  if (!(await isOpfsAvailable())) return;
  try {
    const root = await navigator.storage.getDirectory();
    const nsDir = await root.getDirectoryHandle(OPFS_ROOT_FOLDER, { create: false });
    await nsDir.removeEntry(packId, { recursive: true });
  } catch {
    // Ignore if dir does not exist
  }
}

/**
 * Streams a single extracted file directly into OPFS (or IndexedDB fallback).
 */
export async function saveSingleVoicePackBlob(
  packId: string,
  path: string,
  blob: Blob,
  mimeType: string,
): Promise<VoiceStorageBackend> {
  const dir = await getOpfsPackDir(packId, true);
  if (dir) {
    try {
      const fileHandle = await dir.getFileHandle(getOpfsEntryName(path), { create: true });
      const writable = await fileHandle.createWritable();
      await blob.stream().pipeTo(writable);
      return 'opfs';
    } catch {
      // Fallback to IndexedDB on write failure
    }
  }

  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    const row: StoredFileRow = {
      id: makeFileKey(packId, path),
      packId,
      path,
      mimeType,
      size: blob.size,
      blob,
    };
    tx.objectStore(STORE_FILES).put(row);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Не удалось записать файл голосового пакета.'));
    };
  });
  return 'indexeddb';
}

export async function saveVoicePackMetadata(record: VoicePackRecord): Promise<VoicePackRecord> {
  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PACKS, 'readwrite');
    tx.objectStore(STORE_PACKS).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Не удалось сохранить метаданные голосового пакета.'));
    };
  });

  packsCache = [record, ...packsCache.filter((p) => p.id !== record.id)];
  hydrated = true;
  notify();
  return record;
}

export async function saveVoicePack(
  record: VoicePackRecord,
  files: VoicePackBinaryFile[],
): Promise<VoicePackRecord> {
  let backend: VoiceStorageBackend = record.storageBackend ?? 'indexeddb';
  for (const f of files) {
    backend = await saveSingleVoicePackBlob(record.id, f.path, f.blob, f.mimeType);
  }
  return saveVoicePackMetadata({ ...record, storageBackend: backend });
}

export function subscribeVoicePacks(cb: () => void): () => void {
  subscribers.add(cb);
  if (!hydrated) {
    void hydrateVoicePacks();
  }
  return () => {
    subscribers.delete(cb);
  };
}

export async function hydrateVoicePacks(): Promise<VoicePackRecord[]> {
  if (hydrated) return packsCache;
  if (hydratePromise) {
    await hydratePromise;
    return packsCache;
  }
  hydratePromise = (async () => {
    try {
      const db = await openVoiceDb();
      const rows = await new Promise<VoicePackRecord[]>((resolve, reject) => {
        const tx = db.transaction(STORE_PACKS, 'readonly');
        const req = tx.objectStore(STORE_PACKS).getAll();
        req.onsuccess = () => {
          db.close();
          resolve((req.result as VoicePackRecord[]) ?? []);
        };
        req.onerror = () => {
          db.close();
          reject(req.error ?? new Error('Ошибка чтения голосовых пакетов.'));
        };
      });
      packsCache = rows.sort((a, b) => b.importedAt - a.importedAt);
    } catch {
      // Keep empty cache if IndexedDB is restricted
    } finally {
      hydrated = true;
      hydratePromise = null;
      notify();
    }
  })();
  await hydratePromise;
  return packsCache;
}

export function getVoicePacksSnapshot(): VoicePackRecord[] {
  return packsCache;
}

export function getVoicePackById(id: string | undefined | null): VoicePackRecord | null {
  if (!id) return null;
  return packsCache.find((p) => p.id === id) ?? null;
}

export async function renameVoicePack(id: string, newName: string): Promise<void> {
  const trimmed = newName.trim().slice(0, 64);
  if (!trimmed) return;
  const target = packsCache.find((p) => p.id === id);
  if (!target) return;
  await saveVoicePackMetadata({ ...target, name: trimmed });
}

function revokePackBlobUrls(packId: string): void {
  const prefix = `${packId}::`;
  for (const [key, url] of blobUrlCache.entries()) {
    if (key.startsWith(prefix)) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke errors
      }
      blobUrlCache.delete(key);
    }
  }
}

export async function deleteVoicePack(id: string): Promise<void> {
  revokePackBlobUrls(id);
  await removeOpfsPackDir(id);

  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PACKS, STORE_FILES], 'readwrite');
    tx.objectStore(STORE_PACKS).delete(id);
    const fileStore = tx.objectStore(STORE_FILES);
    const index = fileStore.index('by_pack');
    const keysReq = index.getAllKeys(IDBKeyRange.only(id));
    keysReq.onsuccess = () => {
      for (const k of keysReq.result) {
        fileStore.delete(k);
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Не удалось удалить голосовой пакет.'));
    };
  });

  packsCache = packsCache.filter((p) => p.id !== id);
  notify();
}

export async function clearAllVoicePacks(): Promise<void> {
  for (const url of blobUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore
    }
  }
  blobUrlCache.clear();

  if (await isOpfsAvailable()) {
    try {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(OPFS_ROOT_FOLDER, { recursive: true });
    } catch {
      // Ignore if absent
    }
  }

  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PACKS, STORE_FILES], 'readwrite');
    tx.objectStore(STORE_PACKS).clear();
    tx.objectStore(STORE_FILES).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Не удалось очистить голосовые пакеты.'));
    };
  });

  packsCache = [];
  notify();
}

export async function getVoicePackFileBlob(packId: string, path: string): Promise<Blob | null> {
  // 1. Check OPFS first (zero-overhead streaming file handle)
  const dir = await getOpfsPackDir(packId, false);
  if (dir) {
    try {
      const fh = await dir.getFileHandle(getOpfsEntryName(path), { create: false });
      const file = await fh.getFile();
      if (file.size >= 0) return file;
    } catch {
      // Fallback to IndexedDB below
    }
  }

  // 2. Fallback to IndexedDB files store
  const db = await openVoiceDb();
  return new Promise<Blob | null>((resolve) => {
    const tx = db.transaction(STORE_FILES, 'readonly');
    const req = tx.objectStore(STORE_FILES).get(makeFileKey(packId, path));
    req.onsuccess = () => {
      db.close();
      const row = req.result as StoredFileRow | undefined;
      resolve(row?.blob ?? null);
    };
    req.onerror = () => {
      db.close();
      resolve(null);
    };
  });
}

export async function getVoicePackBlobUrl(packId: string, path: string): Promise<string | null> {
  const key = makeFileKey(packId, path);
  const cached = blobUrlCache.get(key);
  if (cached) {
    // Refresh LRU position
    blobUrlCache.delete(key);
    blobUrlCache.set(key, cached);
    return cached;
  }

  const blob = await getVoicePackFileBlob(packId, path);
  if (!blob) return null;

  // Bounded LRU cache revokes old URLs to prevent RAM leaks
  if (blobUrlCache.size >= MAX_BLOB_URL_CACHE) {
    const oldestKey = blobUrlCache.keys().next().value;
    if (oldestKey) {
      const oldUrl = blobUrlCache.get(oldestKey);
      if (oldUrl) {
        try {
          URL.revokeObjectURL(oldUrl);
        } catch {
          // Ignore
        }
      }
      blobUrlCache.delete(oldestKey);
    }
  }

  const url = URL.createObjectURL(blob);
  blobUrlCache.set(key, url);
  return url;
}

export async function getVoicePacksFootprint(): Promise<{
  count: number;
  totalBytes: number;
  totalMb: number;
  backend: VoiceStorageBackend;
}> {
  await hydrateVoicePacks();
  const totalBytes = packsCache.reduce((sum, p) => sum + (Number(p.sizeBytes) || 0), 0);
  const opfs = await isOpfsAvailable();
  return {
    count: packsCache.length,
    totalBytes,
    totalMb: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    backend: opfs ? 'opfs' : 'indexeddb',
  };
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 КБ';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} ГБ`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}
