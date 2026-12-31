/**
 * IndexedDB storage for instant short persona reaction clips (.mp3 / .wav / .ogg, max 2 MB each).
 * Decoded into AudioBuffer cache for <10ms zero-lag playback via the shared AudioContext.
 */
import type { AgentPresetId } from './agentConfig';

export const REACTION_DB_NAME = 'netguard_reaction_clips_v1';
const REACTION_DB_VERSION = 1;
const STORE_NAME = 'clips';
export const MAX_REACTION_CLIP_BYTES = 2 * 1024 * 1024;

export type ReactionClipSlot = 'greeting' | 'success' | 'tip' | 'praise';

export const REACTION_CLIP_SLOTS: Array<{ id: ReactionClipSlot; label: string; hint: string }> = [
  { id: 'greeting', label: 'Приветствие', hint: 'При открытии чата агента' },
  { id: 'success', label: 'Готово / Успех', hint: 'После быстрой команды (вода/навигация)' },
  { id: 'tip', label: 'Совет / Напоминание', hint: 'При проактивном напоминании' },
  { id: 'praise', label: 'Похвала', hint: 'На лайк или выполненную цель' },
];

const ALLOWED_EXT_RE = /\.(mp3|wav|ogg)$/i;
const ALLOWED_MIME_PREFIXES = ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg'];

export interface ReactionClipMeta {
  key: string;
  preset: AgentPresetId;
  slot: ReactionClipSlot;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  updatedAt: number;
}

interface StoredReactionClip extends ReactionClipMeta {
  blob: Blob;
}

const bufferCache = new Map<string, AudioBuffer>();
const listeners = new Set<() => void>();

function makeKey(preset: AgentPresetId, slot: ReactionClipSlot): string {
  return `${preset}:${slot}`;
}

function notifyListeners(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeReactionClips(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function openReactionDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB недоступна в этом браузере.'));
      return;
    }
    const req = indexedDB.open(REACTION_DB_NAME, REACTION_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Ошибка открытия базы реакций.'));
  });
}

export function validateReactionClipFile(file: File): string | null {
  if (!file) return 'Файл не выбран.';
  if (file.size <= 0) return 'Файл пустой.';
  if (file.size > MAX_REACTION_CLIP_BYTES) {
    return `Файл слишком большой (${(file.size / (1024 * 1024)).toFixed(2)} МБ). Максимум — 2 МБ.`;
  }
  const extOk = ALLOWED_EXT_RE.test(file.name);
  const mime = (file.type || '').toLowerCase();
  const mimeOk = !mime || ALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p));
  if (!extOk && !mimeOk) {
    return 'Поддерживаются только короткие файлы .mp3, .wav или .ogg.';
  }
  if (!extOk) {
    return 'Выберите файл с расширением .mp3, .wav или .ogg.';
  }
  return null;
}

export async function saveReactionClip(
  preset: AgentPresetId,
  slot: ReactionClipSlot,
  file: File,
): Promise<ReactionClipMeta> {
  const err = validateReactionClipFile(file);
  if (err) throw new Error(err);

  const key = makeKey(preset, slot);
  const mimeType =
    file.type ||
    (/\.wav$/i.test(file.name)
      ? 'audio/wav'
      : /\.ogg$/i.test(file.name)
        ? 'audio/ogg'
        : 'audio/mpeg');
  const record: StoredReactionClip = {
    key,
    preset,
    slot,
    fileName: file.name.slice(0, 100),
    mimeType,
    sizeBytes: file.size,
    updatedAt: Date.now(),
    blob: file,
  };

  const db = await openReactionDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Не удалось сохранить клип реакции.'));
  });
  db.close();

  bufferCache.delete(key);
  notifyListeners();
  return {
    key: record.key,
    preset: record.preset,
    slot: record.slot,
    fileName: record.fileName,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    updatedAt: record.updatedAt,
  };
}

export async function deleteReactionClip(
  preset: AgentPresetId,
  slot: ReactionClipSlot,
): Promise<void> {
  const key = makeKey(preset, slot);
  const db = await openReactionDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Не удалось удалить клип реакции.'));
  });
  db.close();

  bufferCache.delete(key);
  notifyListeners();
}

export async function listReactionClipsForPreset(
  preset: AgentPresetId,
): Promise<Record<ReactionClipSlot, ReactionClipMeta | null>> {
  const result: Record<ReactionClipSlot, ReactionClipMeta | null> = {
    greeting: null,
    success: null,
    tip: null,
    praise: null,
  };
  try {
    const db = await openReactionDb();
    const all = await new Promise<StoredReactionClip[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredReactionClip[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения клипов.'));
    });
    db.close();

    for (const rec of all) {
      if (rec.preset !== preset) continue;
      if (rec.slot === 'greeting' || rec.slot === 'success' || rec.slot === 'tip' || rec.slot === 'praise') {
        result[rec.slot] = {
          key: rec.key,
          preset: rec.preset,
          slot: rec.slot,
          fileName: rec.fileName,
          mimeType: rec.mimeType,
          sizeBytes: rec.sizeBytes,
          updatedAt: rec.updatedAt,
        };
      }
    }
  } catch {
    // Return empty map if IndexedDB is blocked
  }
  return result;
}

export async function getDecodedReactionBuffer(
  preset: AgentPresetId,
  slot: ReactionClipSlot,
  audioCtx: AudioContext,
): Promise<AudioBuffer | null> {
  const key = makeKey(preset, slot);
  const cached = bufferCache.get(key);
  if (cached) return cached;

  try {
    const db = await openReactionDb();
    const rec = await new Promise<StoredReactionClip | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as StoredReactionClip | undefined);
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения клипа.'));
    });
    db.close();
    if (!rec?.blob) return null;
    const arr = await rec.blob.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(arr.slice(0));
    bufferCache.set(key, decoded);
    return decoded;
  } catch {
    return null;
  }
}

export async function loadReactionClip(
  preset: AgentPresetId,
  slot: ReactionClipSlot,
): Promise<{ blob: Blob; mimeType: string } | null> {
  const key = makeKey(preset, slot);
  try {
    const db = await openReactionDb();
    const rec = await new Promise<StoredReactionClip | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as StoredReactionClip | undefined);
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения клипа.'));
    });
    db.close();
    if (!rec?.blob) return null;
    return { blob: rec.blob, mimeType: rec.mimeType || 'audio/mpeg' };
  } catch {
    return null;
  }
}

export function formatClipSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}
