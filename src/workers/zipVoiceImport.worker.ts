/**
 * Streaming ZIP importer for voice models (ONNX / RVC / audio previews).
 * Runs off the main thread and writes each entry straight to OPFS (or IndexedDB
 * when OPFS is unavailable) so archives >250 MB never have to fit in RAM.
 */
import { BlobReader, BlobWriter, ZipReader } from '@zip.js/zip.js';

interface ImportMessage {
  type: 'import';
  file: File;
  archiveId: string;
  storage: 'opfs' | 'idb';
}

interface ProgressMessage {
  type: 'progress';
  current: number;
  total: number;
  entry: string;
  processedBytes: number;
  totalBytes: number;
}

interface DoneMessage {
  type: 'done';
  result: {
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
  };
}

interface ErrorMessage {
  type: 'error';
  message: string;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ImportMessage>) => void) | null;
  postMessage: (message: ProgressMessage | DoneMessage | ErrorMessage) => void;
};

const VOICE_DIR = 'netguard_voice_models';
const IDB_NAME = 'netguard_voice_models';
const IDB_STORE = 'files';
const MAX_ENTRIES = 4000;
const AUDIO_MIME: Record<string, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  opus: 'audio/ogg',
};

function sanitizeSegment(segment: string): string {
  return segment.replace(/[\\:*?"<>|]/g, '_').replace(/^\.+$/, '_').slice(0, 120) || '_';
}

function normalizeEntryName(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
    .map(sanitizeSegment)
    .join('/');
}

function isJunkEntry(name: string): boolean {
  const lower = name.toLowerCase();
  const parts = lower.split('/');
  const base = parts[parts.length - 1] || '';
  if (parts.includes('__macosx')) return true;
  if (base === '.ds_store' || base === 'thumbs.db' || base === 'desktop.ini') return true;
  if (base.startsWith('._')) return true;
  return false;
}

function isFp32Duplicate(name: string, allNames: Set<string>): boolean {
  if (!/fp32/i.test(name)) return false;
  const sibling = name.replace(/fp32/gi, (m) => (m === 'FP32' ? 'FP16' : 'fp16'));
  return allNames.has(sibling);
}

async function getOpfsArchiveDir(archiveId: string): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  const voiceRoot = await root.getDirectoryHandle(VOICE_DIR, { create: true });
  return voiceRoot.getDirectoryHandle(archiveId, { create: true });
}

async function writeOpfsEntry(
  archiveDir: FileSystemDirectoryHandle,
  relPath: string,
  entry: { getData: (writer: WritableStream<Uint8Array>) => Promise<unknown> },
): Promise<void> {
  const parts = relPath.split('/');
  let dir = archiveDir;
  for (const part of parts.slice(0, -1)) {
    dir = await dir.getDirectoryHandle(part, { create: true });
  }
  const fileHandle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
  const writable = await fileHandle.createWritable();
  await entry.getData(writable as unknown as WritableStream<Uint8Array>);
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

async function putIdbBlob(db: IDBDatabase, key: string, blob: Blob): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(blob, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
  });
}

workerScope.onmessage = (event: MessageEvent<ImportMessage>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'import') return;
  void runImport(msg);
};

async function runImport(msg: ImportMessage): Promise<void> {
  const { file, archiveId, storage } = msg;
  let zipReader: ZipReader<Blob> | null = null;
  try {
    zipReader = new ZipReader(new BlobReader(file));
    const rawEntries = (await zipReader.getEntries()) as unknown as Array<{
      filename: string;
      directory?: boolean;
      uncompressedSize?: number;
      getData: (writer: WritableStream<Uint8Array>) => Promise<unknown>;
    }>;

    const fileEntries = rawEntries
      .filter((entry) => !entry.directory && entry.filename)
      .slice(0, MAX_ENTRIES);
    const allNames = new Set(fileEntries.map((e) => normalizeEntryName(e.filename)));

    const plan = fileEntries
      .map((entry) => ({ entry, relPath: normalizeEntryName(entry.filename) }))
      .filter(({ relPath }) => relPath.length > 0 && !isJunkEntry(relPath) && !isFp32Duplicate(relPath, allNames));

    const skippedFiles = fileEntries.length - plan.length;
    const total = plan.length;
    const totalBytes = plan.reduce((sum, p) => sum + Math.max(0, p.entry.uncompressedSize ?? 0), 0);

    let opfsArchiveDir: FileSystemDirectoryHandle | null = null;
    let db: IDBDatabase | null = null;
    if (storage === 'opfs') {
      opfsArchiveDir = await getOpfsArchiveDir(archiveId);
    } else {
      db = await openIdb();
    }

    let storedFiles = 0;
    let processedBytes = 0;
    let hasRvc = false;
    let hasOnnx = false;
    let hasIndex = false;
    let previewPath: string | null = null;
    let previewMime: string | null = null;
    const topLevel = new Set<string>();

    for (let i = 0; i < plan.length; i += 1) {
      const { entry, relPath } = plan[i];
      const lower = relPath.toLowerCase();
      const firstSegment = relPath.split('/')[0];
      if (topLevel.size < 24) topLevel.add(firstSegment);

      const audioMatch = /\.(wav|mp3|ogg|m4a|flac|opus)$/.exec(lower);
      const isPreviewCandidate: boolean = Boolean(audioMatch) && previewPath === null;
      const targetPath: string = isPreviewCandidate && audioMatch ? `__preview__.${audioMatch[1]}` : relPath;

      workerScope.postMessage({
        type: 'progress',
        current: i + 1,
        total,
        entry: relPath,
        processedBytes,
        totalBytes,
      });

      if (opfsArchiveDir) {
        await writeOpfsEntry(opfsArchiveDir, targetPath, entry);
      } else if (db) {
        const blob = (await entry.getData(new BlobWriter() as unknown as WritableStream<Uint8Array>)) as unknown as Blob;
        await putIdbBlob(db, `${archiveId}/${targetPath}`, blob);
      }

      processedBytes += Math.max(0, entry.uncompressedSize ?? 0);
      storedFiles += 1;
      if (lower.endsWith('.pth')) hasRvc = true;
      if (lower.endsWith('.index')) hasIndex = true;
      if (lower.endsWith('.onnx')) hasOnnx = true;
      if (isPreviewCandidate) {
        previewPath = targetPath;
        previewMime = AUDIO_MIME[audioMatch![1]] ?? 'audio/mpeg';
      }
    }

    await zipReader.close();
    workerScope.postMessage({
      type: 'done',
      result: {
        storedFiles,
        skippedFiles,
        totalBytes: processedBytes,
        topLevel: [...topLevel].slice(0, 24),
        hasRvc,
        hasOnnx,
        hasIndex,
        previewPath,
        previewMime,
        storage,
      },
    });
  } catch (err: unknown) {
    try {
      await zipReader?.close();
    } catch {
      // Ignore close error after failure
    }
    workerScope.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : 'Не удалось распаковать архив',
    });
  }
}
