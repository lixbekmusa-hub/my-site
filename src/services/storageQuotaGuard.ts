/**
 * Safe localStorage persistence with QuotaExceededError notification
 * and archival of older daily activity logs into IndexedDB.
 */

export const STORAGE_QUOTA_EVENT = 'netguard:storage-quota-warning';
export const DAILY_ARCHIVE_DB_NAME = 'netguard_daily_archive_v1';
const DAILY_ARCHIVE_STORE = 'archived_days';
const DAILY_LOG_PREFIX = 'netguard_daily_log_';

export interface StorageQuotaWarningDetail {
  key: string;
  message: string;
  approxLocalStorageKb: number;
}

let lastWarningAt = 0;

export function estimateLocalStorageBytes(): number {
  if (typeof window === 'undefined') return 0;
  let total = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      total += (k.length + (window.localStorage.getItem(k)?.length ?? 0)) * 2;
    }
  } catch {
    // Ignore storage inspection failures
  }
  return total;
}

export function notifyStorageQuotaWarning(key: string): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastWarningAt < 10_000) return;
  lastWarningAt = now;
  const approxLocalStorageKb = Math.round(estimateLocalStorageBytes() / 1024);
  const detail: StorageQuotaWarningDetail = {
    key,
    approxLocalStorageKb,
    message: `Хранилище браузера почти заполнено (${approxLocalStorageKb} КБ). Откройте «Настройки → Данные & Бэкап» и архивируйте старые логи или скачайте .zip-копию.`,
  };
  window.dispatchEvent(new CustomEvent(STORAGE_QUOTA_EVENT, { detail }));
}

export function safeSetLocalStorage(key: string, value: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (err: unknown) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED');
    if (isQuota) {
      notifyStorageQuotaWarning(key);
    }
    return false;
  }
}

function openArchiveDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB недоступна.'));
      return;
    }
    const req = indexedDB.open(DAILY_ARCHIVE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(DAILY_ARCHIVE_STORE)) {
        req.result.createObjectStore(DAILY_ARCHIVE_STORE, { keyPath: 'dateKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Не удалось открыть архив логов.'));
  });
}

export function countOldDailyLogKeys(keepDays = 90): { oldKeys: string[]; approxKb: number } {
  if (typeof window === 'undefined') return { oldKeys: [], approxKb: 0 };
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - keepDays);
  const cutoffIso = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
  const oldKeys: string[] = [];
  let bytes = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(DAILY_LOG_PREFIX)) continue;
      const dateKey = key.slice(DAILY_LOG_PREFIX.length);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey) && dateKey < cutoffIso) {
        oldKeys.push(key);
        bytes += (key.length + (window.localStorage.getItem(key)?.length ?? 0)) * 2;
      }
    }
  } catch {
    // Ignore
  }
  return { oldKeys, approxKb: Math.round(bytes / 1024) };
}

/**
 * Moves daily activity logs older than `keepDays` out of localStorage into IndexedDB archive.
 */
export async function archiveOldDailyLogs(keepDays = 90): Promise<{ movedDays: number; freedKb: number }> {
  const { oldKeys, approxKb } = countOldDailyLogKeys(keepDays);
  if (oldKeys.length === 0) return { movedDays: 0, freedKb: 0 };

  const db = await openArchiveDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DAILY_ARCHIVE_STORE, 'readwrite');
      const store = tx.objectStore(DAILY_ARCHIVE_STORE);
      for (const key of oldKeys) {
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        store.put({
          dateKey: key.slice(DAILY_LOG_PREFIX.length),
          raw,
          archivedAt: Date.now(),
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка архивации логов.'));
    });
    for (const key of oldKeys) {
      window.localStorage.removeItem(key);
    }
    return { movedDays: oldKeys.length, freedKb: approxKb };
  } finally {
    db.close();
  }
}

export async function clearDailyArchiveDb(): Promise<void> {
  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(DAILY_ARCHIVE_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}
