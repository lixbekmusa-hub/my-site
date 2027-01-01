import JSZip from 'jszip';
import {
  blobToBase64,
  listFacePhotos,
  saveFacePhoto,
  type FaceAngle,
  type FacePhotoRecord,
} from '../components/health/healthPhotoDb';
import type { Biometrics3D } from './faceBiometrics3D';
import {
  getLessonsSnapshot,
  getShortcutsSnapshot,
  hydrateLearningMemory,
  importLearningMemorySnapshot,
  type LearnedLesson,
  type LearnedShortcut,
} from '../agent/learningMemory';
import { listNotesLibrary, notesTransaction } from '../features/notes/notesStore';
import type { NoteFolder, NoteRecord } from '../features/notes/notesTypes';
import { DAILY_ARCHIVE_DB_NAME } from './storageQuotaGuard';

export const LAST_BACKUP_STORAGE_KEY = 'netguard_last_backup_at';

export type RestoreMode = 'merge' | 'replace';

export interface SerializedFacePhotoMeta {
  id: string;
  weekKey: string;
  dateKey?: string;
  source?: 'upload' | '3d_scanner';
  label: string;
  angle: FaceAngle;
  mimeType: string;
  createdAt: number;
  biometrics3D?: Biometrics3D;
  landmarks?: Array<[number, number, number]>;
  filePath?: string; // Binary path inside .zip archive
}

export interface SerializedFacePhoto extends SerializedFacePhotoMeta {
  base64?: string; // Inline base64 for legacy JSON backups
}

export interface NetGuardFullBackup {
  format: 'netguard-full-backup';
  version: 1 | 2;
  exportedAt: string;
  localStorage: Record<string, string>;
  notesDb: {
    folders: NoteFolder[];
    notes: NoteRecord[];
  };
  healthPhotos: SerializedFacePhoto[];
  agentLearning?: {
    lessons: LearnedLesson[];
    shortcuts: LearnedShortcut[];
  };
  /** In-memory binary photo map when loaded from a .zip archive */
  binaryPhotos?: Map<string, Blob>;
}

export interface BackupStatsSummary {
  storageKeysCount: number;
  notesCount: number;
  foldersCount: number;
  photosCount: number;
  photosWith3DCount: number;
  lessonsCount: number;
  shortcutsCount: number;
  exportedAt: string;
  formatLabel: 'ZIP v2' | 'JSON v1';
}

const BACKUP_PREFIX = 'netguard_';
const VALID_ANGLES = new Set<FaceAngle>(['front', 'left', 'right']);

const ALL_INDEXED_DBS = [
  'netguard_notes',
  'netguard_health_photos',
  'netguard_agent_avatars',
  'netguard_reaction_clips_v1',
  'netguard_agent_learning_v1',
  'netguard_tts_cache_v3',
  DAILY_ARCHIVE_DB_NAME,
] as const;

export function getLastBackupAt(): string | null {
  try {
    return window.localStorage.getItem(LAST_BACKUP_STORAGE_KEY);
  } catch {
    return null;
  }
}

function recordLastBackupAt(iso: string): void {
  try {
    window.localStorage.setItem(LAST_BACKUP_STORAGE_KEY, iso);
  } catch {
    // Ignore
  }
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'image/jpeg' });
}

function extFromMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  return 'jpg';
}

function sanitizeZipSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'photo';
}

function collectLocalStorageSnapshot(): Record<string, string> {
  const storageSnapshot: Record<string, string> = {};
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (!key || !key.startsWith(BACKUP_PREFIX)) continue;
    const value = window.localStorage.getItem(key);
    if (typeof value === 'string') {
      storageSnapshot[key] = value;
    }
  }
  return storageSnapshot;
}

function serializePhotoMeta(item: FacePhotoRecord, filePath?: string): SerializedFacePhotoMeta {
  return {
    id: item.id,
    weekKey: item.weekKey,
    dateKey: item.dateKey,
    source: item.source,
    label: item.label,
    angle: item.angle,
    mimeType: item.mimeType || item.blob.type || 'image/jpeg',
    createdAt: item.createdAt,
    biometrics3D: item.biometrics3D,
    landmarks: item.landmarks,
    ...(filePath ? { filePath } : {}),
  };
}

export async function createFullBackup(): Promise<{ backup: NetGuardFullBackup; stats: BackupStatsSummary }> {
  const storageSnapshot = collectLocalStorageSnapshot();

  let folders: NoteFolder[] = [];
  let notes: NoteRecord[] = [];
  try {
    const lib = await listNotesLibrary();
    folders = lib.folders;
    notes = lib.notes;
  } catch {
    // IndexedDB may be empty or blocked; continue gracefully.
  }

  let photosWith3DCount = 0;
  const healthPhotos: SerializedFacePhoto[] = [];
  const binaryPhotos = new Map<string, Blob>();
  try {
    const rawPhotos = await listFacePhotos();
    for (const item of rawPhotos) {
      if (item.biometrics3D || (item.landmarks && item.landmarks.length > 0)) {
        photosWith3DCount += 1;
      }
      const ext = extFromMime(item.mimeType || item.blob.type || 'image/jpeg');
      const filePath = `photos/${sanitizeZipSegment(item.id)}.${ext}`;
      binaryPhotos.set(filePath, item.blob);
      healthPhotos.push(serializePhotoMeta(item, filePath));
    }
  } catch {
    // Photo DB may be unavailable in restricted contexts.
  }

  let lessons: LearnedLesson[] = [];
  let shortcuts: LearnedShortcut[] = [];
  try {
    await hydrateLearningMemory();
    lessons = getLessonsSnapshot();
    shortcuts = getShortcutsSnapshot();
  } catch {
    // Ignore
  }

  const exportedAt = new Date().toISOString();
  const backup: NetGuardFullBackup = {
    format: 'netguard-full-backup',
    version: 2,
    exportedAt,
    localStorage: storageSnapshot,
    notesDb: { folders, notes },
    healthPhotos,
    agentLearning: { lessons, shortcuts },
    binaryPhotos,
  };

  return {
    backup,
    stats: {
      storageKeysCount: Object.keys(storageSnapshot).length,
      notesCount: notes.length,
      foldersCount: folders.length,
      photosCount: healthPhotos.length,
      photosWith3DCount,
      lessonsCount: lessons.length,
      shortcutsCount: shortcuts.length,
      exportedAt,
      formatLabel: 'ZIP v2',
    },
  };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Exports a compact .zip backup with binary image files + manifest JSON (includes 3D landmarks & agent memory).
 */
export async function downloadBackupZip(backup: NetGuardFullBackup): Promise<string> {
  const zip = new JSZip();
  const manifest = {
    format: 'netguard-full-backup',
    version: 2,
    exportedAt: backup.exportedAt,
    localStorage: backup.localStorage,
    notesDb: backup.notesDb,
    healthPhotos: backup.healthPhotos.map(({ base64: _ignored, ...meta }) => meta),
    agentLearning: backup.agentLearning ?? { lessons: [], shortcuts: [] },
  };
  zip.file('manifest.json', JSON.stringify(manifest));

  if (backup.binaryPhotos) {
    for (const [path, blob] of backup.binaryPhotos.entries()) {
      zip.file(path, blob);
    }
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  const datePart = new Date().toISOString().slice(0, 10);
  const filename = `netguard_backup_${datePart}.zip`;
  triggerBlobDownload(blob, filename);
  recordLastBackupAt(backup.exportedAt);
  return filename;
}

/**
 * Legacy JSON export (kept for compatibility & small setups without images).
 */
export async function downloadBackupJson(backup: NetGuardFullBackup): Promise<string> {
  const photosWithBase64: SerializedFacePhoto[] = [];
  for (const item of backup.healthPhotos) {
    const blob = item.filePath ? backup.binaryPhotos?.get(item.filePath) : undefined;
    const base64 = blob ? await blobToBase64(blob) : item.base64;
    photosWithBase64.push({
      ...item,
      filePath: undefined,
      base64,
    });
  }
  const payload = {
    format: 'netguard-full-backup',
    version: 2,
    exportedAt: backup.exportedAt,
    localStorage: backup.localStorage,
    notesDb: backup.notesDb,
    healthPhotos: photosWithBase64,
    agentLearning: backup.agentLearning ?? { lessons: [], shortcuts: [] },
  };
  const datePart = new Date().toISOString().slice(0, 10);
  const filename = `netguard_full_backup_${datePart}.json`;
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  recordLastBackupAt(backup.exportedAt);
  return filename;
}

function normalizePhotoMeta(raw: Record<string, unknown>): SerializedFacePhoto | null {
  if (typeof raw.id !== 'string' || !VALID_ANGLES.has(raw.angle as FaceAngle)) {
    return null;
  }
  const hasBase64 = typeof raw.base64 === 'string' && raw.base64.length > 0;
  const hasFilePath = typeof raw.filePath === 'string' && raw.filePath.startsWith('photos/');
  if (!hasBase64 && !hasFilePath) return null;

  return {
    id: raw.id,
    weekKey: typeof raw.weekKey === 'string' ? raw.weekKey : '',
    dateKey: typeof raw.dateKey === 'string' ? raw.dateKey : undefined,
    source: raw.source === '3d_scanner' || raw.source === 'upload' ? raw.source : undefined,
    label: typeof raw.label === 'string' ? raw.label : 'Фото',
    angle: raw.angle as FaceAngle,
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : 'image/jpeg',
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    biometrics3D:
      raw.biometrics3D && typeof raw.biometrics3D === 'object'
        ? (raw.biometrics3D as Biometrics3D)
        : undefined,
    landmarks: Array.isArray(raw.landmarks)
      ? (raw.landmarks as Array<[number, number, number]>)
      : undefined,
    ...(hasFilePath ? { filePath: raw.filePath as string } : {}),
    ...(hasBase64 ? { base64: raw.base64 as string } : {}),
  };
}

function buildBackupFromManifest(
  obj: Record<string, unknown>,
  binaryPhotos?: Map<string, Blob>,
  formatLabel: 'ZIP v2' | 'JSON v1' = 'JSON v1',
): { backup: NetGuardFullBackup; stats: BackupStatsSummary } {
  if (obj.format !== 'netguard-full-backup' || (obj.version !== 1 && obj.version !== 2)) {
    throw new Error('Неподдерживаемый формат бэкапа. Выберите файл netguard_backup_*.zip или netguard_full_backup_*.json.');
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
  let photosWith3DCount = 0;
  for (const item of rawPhotos) {
    if (!item || typeof item !== 'object') continue;
    const normalized = normalizePhotoMeta(item as Record<string, unknown>);
    if (!normalized) continue;
    if (normalized.biometrics3D || (normalized.landmarks && normalized.landmarks.length > 0)) {
      photosWith3DCount += 1;
    }
    photos.push(normalized);
  }

  const rawLearning = obj.agentLearning && typeof obj.agentLearning === 'object'
    ? (obj.agentLearning as Record<string, unknown>)
    : {};
  const lessons = Array.isArray(rawLearning.lessons) ? (rawLearning.lessons as LearnedLesson[]) : [];
  const shortcuts = Array.isArray(rawLearning.shortcuts) ? (rawLearning.shortcuts as LearnedShortcut[]) : [];

  const exportedAt = typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString();
  const backup: NetGuardFullBackup = {
    format: 'netguard-full-backup',
    version: obj.version === 2 ? 2 : 1,
    exportedAt,
    localStorage: safeStorage,
    notesDb: { folders, notes },
    healthPhotos: photos,
    agentLearning: { lessons, shortcuts },
    binaryPhotos,
  };

  return {
    backup,
    stats: {
      storageKeysCount: Object.keys(safeStorage).length,
      notesCount: notes.length,
      foldersCount: folders.length,
      photosCount: photos.length,
      photosWith3DCount,
      lessonsCount: lessons.length,
      shortcutsCount: shortcuts.length,
      exportedAt,
      formatLabel,
    },
  };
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
  return buildBackupFromManifest(parsed as Record<string, unknown>, undefined, 'JSON v1');
}

export async function parseBackupFile(file: File): Promise<{ backup: NetGuardFullBackup; stats: BackupStatsSummary }> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed') {
    const zip = await JSZip.loadAsync(file);
    const manifestEntry = zip.file('manifest.json');
    if (!manifestEntry) {
      throw new Error('В ZIP-архиве не найден manifest.json.');
    }
    const manifestText = await manifestEntry.async('text');
    let parsed: unknown;
    try {
      parsed = JSON.parse(manifestText);
    } catch {
      throw new Error('manifest.json внутри архива повреждён.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Некорректный manifest.json.');
    }

    const binaryPhotos = new Map<string, Blob>();
    const rawPhotos = Array.isArray((parsed as Record<string, unknown>).healthPhotos)
      ? ((parsed as Record<string, unknown>).healthPhotos as Array<Record<string, unknown>>)
      : [];
    for (const entry of rawPhotos) {
      if (!entry || typeof entry.filePath !== 'string') continue;
      // Confine strictly to photos/ prefix with no traversal segments
      if (!entry.filePath.startsWith('photos/') || entry.filePath.includes('..') || entry.filePath.includes('\\')) {
        continue;
      }
      const zipFile = zip.file(entry.filePath);
      if (!zipFile) continue;
      const mime = typeof entry.mimeType === 'string' ? entry.mimeType : 'image/jpeg';
      const arr = await zipFile.async('uint8array');
      const safeBuf = arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength) as ArrayBuffer;
      binaryPhotos.set(entry.filePath, new Blob([safeBuf], { type: mime }));
    }

    return buildBackupFromManifest(parsed as Record<string, unknown>, binaryPhotos, 'ZIP v2');
  }

  const text = await file.text();
  return parseAndValidateBackup(text);
}

export async function restoreFullBackup(
  backup: NetGuardFullBackup,
  mode: RestoreMode = 'merge',
): Promise<void> {
  if (mode === 'replace') {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(BACKUP_PREFIX)) keysToRemove.push(key);
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  }

  // Restore localStorage keys
  for (const [key, value] of Object.entries(backup.localStorage)) {
    if (!key.startsWith(BACKUP_PREFIX)) continue;
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Skip keys that exceed quota
    }
  }

  // Restore Notes IndexedDB
  if (mode === 'replace' || backup.notesDb.folders.length > 0 || backup.notesDb.notes.length > 0) {
    await notesTransaction('readwrite', async ({ folders, notes }) => {
      if (mode === 'replace') {
        folders.clear();
        notes.clear();
      }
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

  // Restore Health Photos IndexedDB (including 3D landmarks & biometrics3D)
  if (mode === 'replace') {
    const existing = await listFacePhotos().catch(() => []);
    for (const p of existing) {
      try {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const r = indexedDB.open('netguard_health_photos', 1);
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
        await new Promise<void>((resolve) => {
          const tx = db.transaction('photos', 'readwrite');
          tx.objectStore('photos').delete(p.id);
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => { db.close(); resolve(); };
        });
      } catch {
        // Ignore single delete failure
      }
    }
  }

  for (const item of backup.healthPhotos) {
    try {
      const blob = item.filePath && backup.binaryPhotos?.has(item.filePath)
        ? backup.binaryPhotos.get(item.filePath)!
        : item.base64
          ? base64ToBlob(item.base64, item.mimeType)
          : null;
      if (!blob) continue;

      await saveFacePhoto({
        id: item.id,
        weekKey: item.weekKey,
        dateKey: item.dateKey,
        source: item.source,
        label: item.label,
        angle: item.angle,
        mimeType: item.mimeType,
        blob,
        createdAt: item.createdAt,
        biometrics3D: item.biometrics3D,
        landmarks: item.landmarks,
      });
    } catch {
      // Skip corrupted photo entry
    }
  }

  // Restore AI Agent learning memory (lessons & shortcuts)
  if (backup.agentLearning) {
    await importLearningMemorySnapshot(backup.agentLearning, mode);
  }
}

async function clearOpfsBestEffort(): Promise<void> {
  try {
    const storage = navigator.storage as { getDirectory?: () => Promise<FileSystemDirectoryHandle> } | undefined;
    if (!storage?.getDirectory) return;
    const root = await storage.getDirectory();
    const iter = (root as unknown as { keys?: () => AsyncIterable<string> }).keys;
    if (!iter) return;
    const names: string[] = [];
    for await (const name of iter.call(root)) {
      names.push(name);
    }
    for (const name of names) {
      await root.removeEntry(name, { recursive: true }).catch(() => {});
    }
  } catch {
    // Ignore OPFS cleanup failures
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

  await Promise.all([
    ...ALL_INDEXED_DBS.map(deleteDb),
    clearOpfsBestEffort(),
  ]);
}

export async function measureLocalBackupFootprint(): Promise<{
  storageKeysCount: number;
  notesCount: number;
  photosCount: number;
  photosWith3DCount: number;
  lessonsCount: number;
  shortcutsCount: number;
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
  let photosWith3DCount = 0;
  try {
    const photos = await listFacePhotos();
    photosCount = photos.length;
    for (const p of photos) {
      bytes += p.blob.size;
      if (p.biometrics3D || (p.landmarks && p.landmarks.length > 0)) photosWith3DCount += 1;
    }
  } catch {
    // Ignore
  }

  let lessonsCount = 0;
  let shortcutsCount = 0;
  try {
    await hydrateLearningMemory();
    lessonsCount = getLessonsSnapshot().length;
    shortcutsCount = getShortcutsSnapshot().length;
  } catch {
    // Ignore
  }

  return {
    storageKeysCount,
    notesCount,
    photosCount,
    photosWith3DCount,
    lessonsCount,
    shortcutsCount,
    approxKb: Math.max(1, Math.round(bytes / 1024)),
  };
}
