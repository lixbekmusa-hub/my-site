/**
 * IndexedDB storage for custom uploaded Agent avatars (PNG / GIF / WebP).
 * Keeps heavy image/GIF bytes completely out of localStorage.
 */

export type AvatarSlot = 'portrait' | 'chibi';

const DB_NAME = 'netguard_agent_avatars';
const DB_VERSION = 1;
const STORE_NAME = 'avatars';
const MAX_AVATAR_BYTES = 4_500_000;
const ALLOWED_TYPES = new Set(['image/png', 'image/gif', 'image/webp', 'image/jpeg']);

interface StoredAvatar {
  slot: AvatarSlot;
  blob: Blob;
  mimeType: string;
  updatedAt: number;
}

let dbPromise: Promise<IDBDatabase> | undefined;

function openAvatarDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME, { keyPath: 'slot' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = undefined;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('Не удалось открыть хранилище аватаров.'));
  });
  dbPromise = opening;
  void opening.catch(() => {
    if (dbPromise === opening) dbPromise = undefined;
  });
  return opening;
}

function runReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Ошибка операции IndexedDB.'));
  });
}

export async function saveAgentAvatar(slot: AvatarSlot, file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('Поддерживаются только PNG, GIF, WebP или JPEG.');
  }
  if (file.size > MAX_AVATAR_BYTES) {
    throw new Error('Файл слишком большой (максимум ~4.5 МБ).');
  }
  const db = await openAvatarDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const record: StoredAvatar = {
    slot,
    blob: file,
    mimeType: file.type,
    updatedAt: Date.now(),
  };
  await runReq(tx.objectStore(STORE_NAME).put(record));
  return URL.createObjectURL(file);
}

export async function loadAgentAvatarUrl(slot: AvatarSlot): Promise<string | null> {
  try {
    const db = await openAvatarDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const record = (await runReq(tx.objectStore(STORE_NAME).get(slot))) as StoredAvatar | undefined;
    if (!record?.blob) return null;
    return URL.createObjectURL(record.blob);
  } catch {
    return null;
  }
}

export async function deleteAgentAvatar(slot: AvatarSlot): Promise<void> {
  const db = await openAvatarDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await runReq(tx.objectStore(STORE_NAME).delete(slot));
}

export function notifyAvatarsChanged(): void {
  window.dispatchEvent(new CustomEvent('netguard:agent-avatars-changed'));
}
