/**
 * Instant short audio reaction clips (`.mp3` / `.wav` / `.ogg`, max 2 MB each)
 * stored locally in IndexedDB and cached as decoded AudioBuffers for < 10 ms playback.
 */
import type { AgentPresetId } from './agentConfig';

export const REACTION_CLIP_DB_NAME = 'netguard_reaction_clips_v1';
const STORE_NAME = 'clips';
export const MAX_REACTION_CLIP_BYTES = 2 * 1024 * 1024; // 2 MB

export type ReactionClipSlot = 'greeting' | 'success' | 'tip' | 'praise';

export const REACTION_CLIP_SLOTS: Array<{ id: ReactionClipSlot; label: string; hint: string }> = [
  { id: 'greeting', label: 'Приветствие', hint: 'При открытии чата' },
  { id: 'success', label: 'Успех команды', hint: 'Мгновенные команды (вода/заметки)' },
  { id: 'tip', label: 'Случайный совет', hint: 'Проактивные напоминания' },
  { id: 'praise', label: 'Похвала', hint: 'При лайке ответа или выполнении цели' },
];

export interface ReactionClipMeta {
  key: string; // `${preset}::${slot}`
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

const ALLOWED_AUDIO_MIME_RE = /^audio\/(mpeg|mp3|wav|x-wav|ogg|webm|mp4|aac)$/i;
const ALLOWED_AUDIO_EXT_RE = /\.(mp3|wav|ogg)$/i;

const bufferCache = new Map<string, AudioBuffer>();
let metaCache = new Map<string, ReactionClipMeta>();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function makeClipKey(preset: AgentPresetId, slot: ReactionClipSlot): string {
  return `${preset}::${slot}`;
}

function openClipDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB недоступен в этом браузере.'));
      return;
    }
    const req = indexedDB.open(REACTION_CLIP_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Не удалось открыть базу клипов.'));
  });
}

export function subscribeReactionClips(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export async function listReactionClipsForPreset(preset: AgentPresetId): Promise<Record<ReactionClipSlot, ReactionClipMeta | null>> {
  const result: Record<ReactionClipSlot, ReactionClipMeta | null> = {
    greeting: null,
    success: null,
    tip: null,
    praise: null,
  };
  try {
    const db = await openClipDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result ?? []) as StoredReactionClip[];
        const nextMap = new Map<string, ReactionClipMeta>();
        for (const row of rows) {
          const meta: ReactionClipMeta = {
            key: row.key,
            preset: row.preset,
            slot: row.slot,
            fileName: row.fileName,
            mimeType: row.mimeType,
            sizeBytes: row.sizeBytes,
            updatedAt: row.updatedAt,
          };
          nextMap.set(row.key, meta);
          if (row.preset === preset && row.slot in result) {
            result[row.slot] = meta;
          }
        }
        metaCache = nextMap;
        resolve();
      };
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения клипов.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    // Return empty map if IndexedDB is blocked
  }
  return result;
}

export async function saveReactionClip(
  preset: AgentPresetId,
  slot: ReactionClipSlot,
  file: File,
): Promise<ReactionClipMeta> {
  if (!ALLOWED_AUDIO_MIME_RE.test(file.type) && !ALLOWED_AUDIO_EXT_RE.test(file.name)) {
    throw new Error('Поддерживаются только короткие файлы .mp3, .wav или .ogg.');
  }
  if (file.size === 0) {
    throw new Error('Аудиофайл пуст.');
  }
  if (file.size > MAX_REACTION_CLIP_BYTES) {
    throw new Error('Файл больше 2 МБ. Обрежьте клип до короткой реакции (1–5 сек).');
  }

  const key = makeClipKey(preset, slot);
  const record: StoredReactionClip = {
    key,
    preset,
    slot,
    fileName: file.name.slice(0, 120),
    mimeType: file.type || 'audio/mpeg',
    sizeBytes: file.size,
    updatedAt: Date.now(),
    blob: file,
  };

  const db = await openClipDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Не удалось сохранить клип в IndexedDB.'));
    };
  });

  bufferCache.delete(key);
  const meta: ReactionClipMeta = {
    key: record.key,
    preset: record.preset,
    slot: record.slot,
    fileName: record.fileName,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    updatedAt: record.updatedAt,
  };
  metaCache.set(key, meta);
  notifyListeners();
  return meta;
}

export async function deleteReactionClip(preset: AgentPresetId, slot: ReactionClipSlot): Promise<void> {
  const key = makeClipKey(preset, slot);
  bufferCache.delete(key);
  metaCache.delete(key);
  try {
    const db = await openClipDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Не удалось удалить клип.'));
      };
    });
  } finally {
    notifyListeners();
  }
}

export async function loadReactionClipBlob(preset: AgentPresetId, slot: ReactionClipSlot): Promise<Blob | null> {
  const key = makeClipKey(preset, slot);
  try {
    const db = await openClipDb();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        const row = req.result as StoredReactionClip | undefined;
        resolve(row?.blob ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения клипа.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export function getCachedClipMeta(preset: AgentPresetId, slot: ReactionClipSlot): ReactionClipMeta | null {
  return metaCache.get(makeClipKey(preset, slot)) ?? null;
}

export function getCachedAudioBuffer(preset: AgentPresetId, slot: ReactionClipSlot): AudioBuffer | null {
  return bufferCache.get(makeClipKey(preset, slot)) ?? null;
}

export function setCachedAudioBuffer(preset: AgentPresetId, slot: ReactionClipSlot, buffer: AudioBuffer): void {
  bufferCache.set(makeClipKey(preset, slot), buffer);
}

export function formatClipSizeKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  return `${(bytes / 1024).toFixed(0)} КБ`;
}
