import type { Biometrics3D } from '../../services/faceBiometrics3D';

export type FaceAngle = 'front' | 'left' | 'right';

export interface FacePhotoRecord {
  id: string;
  weekKey: string; // e.g. "2026-W52" or "2026-12-28"
  dateKey?: string; // e.g. "2026-12-31" (YYYY-MM-DD) for grouped multi-angle days
  source?: 'upload' | '3d_scanner';
  label: string;
  angle: FaceAngle;
  mimeType: string;
  blob: Blob;
  createdAt: number;
  biometrics3D?: Biometrics3D;
  landmarks?: Array<[number, number, number]>;
}

export interface FacePhotoDayGroup {
  dateKey: string;
  front?: FacePhotoRecord;
  left?: FacePhotoRecord;
  right?: FacePhotoRecord;
  count: number;
  latestAt: number;
  has3D: boolean;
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

export function formatLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPhotoDateKey(photo: Pick<FacePhotoRecord, 'dateKey' | 'createdAt'>): string {
  if (photo.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(photo.dateKey)) {
    return photo.dateKey;
  }
  return formatLocalDateKey(new Date(photo.createdAt));
}

/**
 * Groups photos by calendar date (YYYY-MM-DD), keeping the newest shot per angle
 * (preferring 3D-annotated shots when timestamps are equal or same day).
 */
export function groupPhotosByDate(photos: FacePhotoRecord[]): FacePhotoDayGroup[] {
  const map = new Map<string, FacePhotoDayGroup>();

  const sorted = [...photos].sort((a, b) => b.createdAt - a.createdAt);
  for (const photo of sorted) {
    const dateKey = getPhotoDateKey(photo);
    let group = map.get(dateKey);
    if (!group) {
      group = {
        dateKey,
        count: 0,
        latestAt: photo.createdAt,
        has3D: false,
      };
      map.set(dateKey, group);
    }
    if (photo.createdAt > group.latestAt) {
      group.latestAt = photo.createdAt;
    }
    if (photo.biometrics3D) {
      group.has3D = true;
    }
    if (!group[photo.angle]) {
      group[photo.angle] = photo;
      group.count += 1;
    }
  }

  return Array.from(map.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

export function findNearestAnglePhoto(
  photos: FacePhotoRecord[],
  targetDateKey: string,
  angle: FaceAngle,
  excludeIds: ReadonlySet<string> = new Set(),
): FacePhotoRecord | undefined {
  const targetMs = Date.parse(`${targetDateKey}T12:00:00Z`);
  let best: FacePhotoRecord | undefined;
  let bestDist = Infinity;

  for (const p of photos) {
    if (p.angle !== angle || excludeIds.has(p.id)) continue;
    const pMs = Date.parse(`${getPhotoDateKey(p)}T12:00:00Z`);
    const dist = Number.isFinite(targetMs) && Number.isFinite(pMs)
      ? Math.abs(pMs - targetMs)
      : Math.abs(p.createdAt - Date.now());
    if (dist < bestDist || (dist === bestDist && (!best || p.createdAt > best.createdAt))) {
      bestDist = dist;
      best = p;
    }
  }
  return best;
}

export function findLatest3DScannerSet(
  photos: FacePhotoRecord[],
): { dateKey: string; front?: FacePhotoRecord; left?: FacePhotoRecord; right?: FacePhotoRecord; count: number } | null {
  const scannerPhotos = photos.filter((p) => p.source === '3d_scanner' || Boolean(p.biometrics3D));
  if (scannerPhotos.length === 0) return null;

  // Prefer the newest day that has 3D scanner shots
  const groups = groupPhotosByDate(scannerPhotos);
  if (groups.length === 0) return null;

  // Pick the most complete recent group (preferring 3 angles, otherwise newest date)
  const newestThree = [...groups].reverse().find((g) => g.count === 3);
  const chosen = newestThree ?? groups[groups.length - 1];
  return {
    dateKey: chosen.dateKey,
    front: chosen.front,
    left: chosen.left,
    right: chosen.right,
    count: chosen.count,
  };
}
