import { blobToBase64, listFacePhotos, saveFacePhoto, type FaceAngle } from '../components/health/healthPhotoDb';
import { listNotesLibrary, notesTransaction } from '../features/notes/notesStore';
import type { NoteFolder, NoteRecord } from '../features/notes/notesTypes';

export interface SerializedFacePhoto {
  id: string;
  weekKey: string;
  label: string;
  angle: FaceAngle;
  mimeType: string;
  createdAt: number;
  base64: string;
}

export interface NetGuardFullBackup {
  format: 'netguard-full-backup';
  version: 1;
  exportedAt: string;
  localStorage: Record<string, string>;
  notesDb: {
    folders: NoteFolder[];
    notes: NoteRecord[];
  };
  healthPhotos: SerializedFacePhoto[];
}

export interface BackupStatsSummary {
  storageKeysCount: number;
  notesCount: number;
  foldersCount: number;
  photosCount: number;
  exportedAt: string;
}

const BACKUP_PREFIX = 'netguard_';
const VALID_ANGLES = new Set<FaceAngle>(['front', 'left', 'right']);

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'image/jpeg' });
}

export async function createFullBackup(): Promise<{ backup: NetGuardFullBackup; stats: BackupStatsSummary }> {
  const storageSnapshot: Record<string, string> = {};
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (!key || !key.startsWith(BACKUP_PREFIX)) continue;
    const value = window.localStorage.getItem(key);
    if (typeof value === 'string') {
      storageSnapshot[key] = value;
    }
  }

  let folders: NoteFolder[] = [];
  let notes: NoteRecord[] = [];
  try {
    const lib = await listNotesLibrary();
    folders = lib.folders;
    notes = lib.notes;
  } catch {
    // IndexedDB may be empty or blocked; continue gracefully.
  }

  const healthPhotos: SerializedFacePhoto[] = [];
  try {
    const rawPhotos = await listFacePhotos();
    for (const item of rawPhotos) {
      const base64 = await blobToBase64(item.blob);
      healthPhotos.push({
        id: item.id,
        weekKey: item.weekKey,
        label: item.label,
        angle: item.angle,
        mimeType: item.mimeType || item.blob.type || 'image/jpeg',
        createdAt: item.createdAt,
        base64,
      });
    }
  } catch {
    // Photo DB may be unavailable in restricted contexts.
  }

  const exportedAt = new Date().toISOString();
  const backup: NetGuardFullBackup = {
    format: 'netguard-full-backup',
    version: 1,
    exportedAt,
    localStorage: storageSnapshot,
    notesDb: { folders, notes },
    healthPhotos,
  };

  return {
    backup,
    stats: {
      storageKeysCount: Object.keys(storageSnapshot).length,
      notesCount: notes.length,
      foldersCount: folders.length,
      photosCount: healthPhotos.length,
      exportedAt,
    },
  };
}

export function downloadBackupJson(backup: NetGuardFullBackup): string {
  const datePart = new Date().toISOString().slice(0, 10);
  const filename = `netguard_full_backup_${datePart}.json`;
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export function parseAndValidateBackup(rawText: string): { backup: NetGuardFullBackup; stats: BackupStatsSummary } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Файл не является корректным JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Неверная структура файла бэкапа.');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.format !== 'netguard-full-backup' || obj.version !== 1) {
    throw new Error('Неподдерживаемый формат бэкапа. Выберите файл netguard_full_backup_*.json.');
  }
  if (!obj.localStorage || typeof obj.localStorage !== 'object' || Array.isArray(obj.localStorage)) {
    throw new Error('В бэкапе отсутствует раздел localStorage.');
  }
  const safeStorage: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj.localStorage as Record<string, unknown>)) {
    if (k.startsWith(BACKUP_PREFIX) && typeof v === 'string') {
      safeStorage[k] = v;
    }
  }

  const rawNotesDb = (obj.notesDb && typeof obj.notesDb === 'object' ? obj.notesDb : {}) as Record<string, unknown>;
  const folders = Array.isArray(rawNotesDb.folders) ? (rawNotesDb.folders as NoteFolder[]) : [];
  const notes = Array.isArray(rawNotesDb.notes) ? (rawNotesDb.notes as NoteRecord[]) : [];

  const rawPhotos = Array.isArray(obj.healthPhotos) ? obj.healthPhotos : [];
  const photos: SerializedFacePhoto[] = [];
  for (const item of rawPhotos) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    if (typeof p.id !== 'string' || typeof p.base64 !== 'string' || !VALID_ANGLES.has(p.angle as FaceAngle)) {
      continue;
    }
    photos.push({
      id: p.id,
      weekKey: typeof p.weekKey === 'string' ? p.weekKey : '',
      label: typeof p.label === 'string' ? p.label : 'Фото',
      angle: p.angle as FaceAngle,
      mimeType: typeof p.mimeType === 'string' ? p.mimeType : 'image/jpeg',
      createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
      base64: p.base64,
    });
  }

  const exportedAt = typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString();
  const backup: NetGuardFullBackup = {
    format: 'netguard-full-backup',
    version: 1,
    exportedAt,
    localStorage: safeStorage,
    notesDb: { folders, notes },
    healthPhotos: photos,
  };

  return {
    backup,
    stats: {
      storageKeysCount: Object.keys(safeStorage).length,
      notesCount: notes.length,
      foldersCount: folders.length,
      photosCount: photos.length,
      exportedAt,
    },
  };
}

export async function restoreFullBackup(backup: NetGuardFullBackup): Promise<void> {
  // Merge localStorage keys safely
  for (const [key, value] of Object.entries(backup.localStorage)) {
    if (!key.startsWith(BACKUP_PREFIX)) continue;
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Skip keys that exceed quota
    }
  }

  // Merge Notes IndexedDB
  if (backup.notesDb.folders.length > 0 || backup.notesDb.notes.length > 0) {
    await notesTransaction('readwrite', async ({ folders, notes }) => {
      for (const folder of backup.notesDb.folders) {
        if (folder && typeof folder.id === 'string' && typeof folder.title === 'string') {
          folders.put(folder);
        }
      }
      for (const note of backup.notesDb.notes) {
        if (note && typeof note.id === 'string' && typeof note.title === 'string' && typeof note.body === 'string') {
          notes.put(note);
        }
      }
    });
  }

  // Merge Health Photos IndexedDB
  for (const item of backup.healthPhotos) {
    try {
      const blob = base64ToBlob(item.base64, item.mimeType);
      await saveFacePhoto({
        id: item.id,
        weekKey: item.weekKey,
        label: item.label,
        angle: item.angle,
        mimeType: item.mimeType,
        blob,
        createdAt: item.createdAt,
      });
    } catch {
      // Skip corrupted photo entry
    }
  }
}

export async function factoryResetAllData(): Promise<void> {
  const keysToRemove: string[] = [];
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (key && key.startsWith(BACKUP_PREFIX)) {
      keysToRemove.push(key);
    }
  }
  for (const key of keysToRemove) {
    window.localStorage.removeItem(key);
  }

  const deleteDb = (name: string) =>
    new Promise<void>((resolve) => {
      try {
        const req = indexedDB.deleteDatabase(name);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });

  await Promise.all([deleteDb('netguard_notes'), deleteDb('netguard_health_photos')]);
}

export async function measureLocalBackupFootprint(): Promise<{
  storageKeysCount: number;
  notesCount: number;
  photosCount: number;
  approxKb: number;
}> {
  let storageKeysCount = 0;
  let bytes = 0;
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (!key || !key.startsWith(BACKUP_PREFIX)) continue;
    storageKeysCount += 1;
    bytes += (key.length + (window.localStorage.getItem(key)?.length ?? 0)) * 2;
  }

  let notesCount = 0;
  try {
    const lib = await listNotesLibrary();
    notesCount = lib.notes.length;
    for (const n of lib.notes) bytes += (n.body.length + n.title.length) * 2;
  } catch {
    // Ignore
  }

  let photosCount = 0;
  try {
    const photos = await listFacePhotos();
    photosCount = photos.length;
    for (const p of photos) bytes += p.blob.size;
  } catch {
    // Ignore
  }

  return {
    storageKeysCount,
    notesCount,
    photosCount,
    approxKb: Math.max(1, Math.round(bytes / 1024)),
  };
}
