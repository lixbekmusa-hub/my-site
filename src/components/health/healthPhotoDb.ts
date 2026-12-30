import type { Biometrics3D } from '../../services/faceBiometrics3D';

export type FaceAngle = 'front' | 'left' | 'right';

export interface FacePhotoRecord {
  id: string;
  weekKey: string; // e.g. "2026-W52" or "2026-12-28"
  label: string;
  angle: FaceAngle;
  mimeType: string;
  blob: Blob;
  createdAt: number;
  biometrics3D?: Biometrics3D;
  landmarks?: Array<[number, number, number]>;
}

const DB_NAME = 'netguard_health_photos';
const DB_VERSION = 1;
const STORE_NAME = 'photos';

let dbPromise: Promise<IDBDatabase> | undefined;

function openPhotoDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('weekKey', 'weekKey', { unique: false });
        store.createIndex('angle', 'angle', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть хранилище фото IndexedDB.'));
  });
  dbPromise = opening;
  void opening.catch(() => {
    if (dbPromise === opening) dbPromise = undefined;
  });
  return opening;
}

function runRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Ошибка операции IndexedDB.'));
  });
}

export async function listFacePhotos(): Promise<FacePhotoRecord[]> {
  const db = await openPhotoDb();
  const tx = db.transaction(STORE_NAME, 'readonly');
  const store = tx.objectStore(STORE_NAME);
  const items = (await runRequest(store.getAll())) as FacePhotoRecord[];
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveFacePhoto(record: FacePhotoRecord): Promise<void> {
  const db = await openPhotoDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await runRequest(tx.objectStore(STORE_NAME).put(record));
}

export async function deleteFacePhoto(id: string): Promise<void> {
  const db = await openPhotoDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await runRequest(tx.objectStore(STORE_NAME).delete(id));
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Не удалось прочитать изображение для анализа.'));
    reader.readAsDataURL(blob);
  });
}

export function currentWeekKey(date = new Date()): string {
  const temp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = temp.getUTCDay() || 7;
  temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((temp.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${temp.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
