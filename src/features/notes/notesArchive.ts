import JSZip from 'jszip';
import { DIRECTION_FOLDERS } from './notesTypes';
import type { NoteFolder, NoteRecord, NotesLibrary } from './notesTypes';
import { titleKey, validateTitle } from './wikiLinks';

const MAX_ARCHIVE = 20 * 1024 * 1024;
const MAX_EXPANDED = 32 * 1024 * 1024;
const MAX_BODY = 1024 * 1024;
const MAX_ENTRIES = 2500;
const MANIFEST_FILE = 'netguard-notes.json';
const encode = new TextEncoder();

interface ArchiveNote extends Omit<NoteRecord, 'body' | 'deleteToken'> {
  file: string;
}

interface Manifest {
  format: 'netguard-notes';
  version: 1;
  folders: NoteFolder[];
  notes: ArchiveNote[];
}

function validateSize(count: number, limit: number) {
  if (count > limit) throw new Error('Архив или заметка превышает допустимый размер.');
}

function validateContents(library: NotesLibrary) {
  validateSize(library.folders.length + library.notes.length, MAX_ENTRIES);
  let total = 0;
  for (const note of library.notes) {
    const bytes = encode.encode(note.body).length;
    validateSize(bytes, MAX_BODY);
    total += bytes;
  }
  validateSize(total, MAX_EXPANDED);
}

export async function exportNotesArchive(library: NotesLibrary): Promise<Uint8Array> {
  validateContents(library);
  const zip = new JSZip();
  const manifest: Manifest = {
    format: 'netguard-notes',
    version: 1,
    folders: library.folders.map(({ id, title, parentId, section }) => ({ id, title, parentId, section })),
    notes: library.notes.map(({ id, title, body, folderId, lessonId, section, updatedAt }, index) => {
      const filename = title.replace(/[^\p{L}\p{N}._ -]/gu, '-').trim().slice(0, 65);
      const file = `notes/${String(index + 1).padStart(4, '0')} - ${filename || 'note'}.md`;
      zip.file(file, body);
      return { id, title, folderId: folderId ?? null, lessonId, section, updatedAt, file };
    }),
  };
  const json = JSON.stringify(manifest, null, 2);
  validateSize(encode.encode(json).length, 2 * MAX_BODY);
  zip.file(MANIFEST_FILE, json);
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  validateSize(bytes.length, MAX_ARCHIVE);
  return bytes;
}

function invalid(): never {
  throw new Error('Неверная структура архива NetGuard.');
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}

function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z\d][a-z\d:_-]{0,149}$/i.test(value)) return invalid();
  return value;
}

function title(value: unknown): string {
  if (typeof value !== 'string') return invalid();
  return validateTitle(value);
}

function optionalId(value: unknown): string | undefined {
  return value === undefined ? undefined : id(value);
}

function readManifest(value: unknown): Manifest {
  const manifest = object(value);
  if (manifest.format !== 'netguard-notes' || manifest.version !== 1 ||
    !Array.isArray(manifest.folders) || !Array.isArray(manifest.notes)) return invalid();
  const sourceFolders: unknown[] = manifest.folders;
  const sourceNotes: unknown[] = manifest.notes;
  validateSize(sourceFolders.length + sourceNotes.length, MAX_ENTRIES);
  const folders = sourceFolders.map((value) => {
    const folder = object(value);
    const folderId = id(folder.id);
    const section = optionalId(folder.section);
    if (section && !DIRECTION_FOLDERS.some((item) => item.id === folderId && item.section === section && item.parentId === folder.parentId)) return invalid();
    return { id: folderId, title: title(folder.title), parentId: folder.parentId === null ? null : id(folder.parentId), section };
  });
  const folderMap = new Map(folders.map((folder) => [folder.id, folder]));
  if (folderMap.size !== folders.length) return invalid();
  for (const folder of folders) {
    const seen = new Set([folder.id]);
    let parent = folder.parentId;
    while (parent) {
      const item = folderMap.get(parent);
      if (!item || seen.has(parent)) return invalid();
      seen.add(parent);
      parent = item.parentId;
    }
  }
  const files = new Set<string>();
  const ids = new Set<string>();
  const titles = new Set<string>();
  const notes = sourceNotes.map((value) => {
    const note = object(value);
    const noteId = id(note.id);
    const name = title(note.title);
    const folderId = note.folderId === null ? null : id(note.folderId);
    const lessonId = optionalId(note.lessonId);
    const section = optionalId(note.section);
    if ((section !== 'health' && Boolean(lessonId) !== Boolean(section)) || (section && !DIRECTION_FOLDERS.some((folder) => folder.section === section))) return invalid();
    if (folderId && !folderMap.has(folderId)) return invalid();
    if (typeof note.updatedAt !== 'number' || !Number.isFinite(note.updatedAt) || note.updatedAt < 0) return invalid();
    if (typeof note.file !== 'string' || !/^notes\/[^/\\\u0000-\u001f]{1,100}\.md$/u.test(note.file) ||
      files.has(note.file) || ids.has(noteId) || titles.has(titleKey(name))) return invalid();
    files.add(note.file);
    ids.add(noteId);
    titles.add(titleKey(name));
    return { id: noteId, title: name, folderId, lessonId, section, updatedAt: note.updatedAt, file: note.file };
  });
  return { format: 'netguard-notes', version: 1, folders, notes };
}

// JSZip exposes internalStream at runtime; its bundled types omit ZipObject's method.
interface ZipTextStream {
  on(event: 'data', callback: (chunk: Uint8Array) => void): ZipTextStream;
  on(event: 'error', callback: (error: Error) => void): ZipTextStream;
  on(event: 'end', callback: () => void): ZipTextStream;
  pause(): void;
  resume(): void;
}

function readText(zip: JSZip, name: string, limit: number): Promise<{ value: string; bytes: number }> {
  const file = zip.file(name);
  if (!file || file.unsafeOriginalName && file.unsafeOriginalName !== name) return Promise.reject(new Error('Файл заметки отсутствует в архиве.'));
  return new Promise((resolve, reject) => {
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    const streamed = file as typeof file & { internalStream(type: 'uint8array'): ZipTextStream };
    const stream = streamed.internalStream('uint8array');
    const parts: string[] = [];
    let bytes = 0;
    stream.on('data', (data: Uint8Array) => {
      try {
        bytes += data.byteLength;
        validateSize(bytes, limit);
        parts.push(decoder.decode(data, { stream: true }));
      } catch (error) {
        stream.pause();
        reject(error);
      }
    }).on('error', reject).on('end', () => {
      try {
        parts.push(decoder.decode());
        resolve({ value: parts.join(''), bytes });
      } catch (error) {
        reject(error);
      }
    });
    stream.resume();
  });
}

export async function importNotesArchive(bytes: Uint8Array): Promise<NotesLibrary> {
  validateSize(bytes.byteLength, MAX_ARCHIVE);
  const zip = await JSZip.loadAsync(bytes);
  validateSize(Object.keys(zip.files).length, MAX_ENTRIES + 3);
  const raw = await readText(zip, MANIFEST_FILE, 2 * MAX_BODY);
  const manifest = readManifest(JSON.parse(raw.value) as unknown);
  const notes: NoteRecord[] = [];
  let expanded = 0;
  for (const { file, ...note } of manifest.notes) {
    const body = await readText(zip, file, Math.min(MAX_BODY, MAX_EXPANDED - expanded));
    expanded += body.bytes;
    notes.push({ ...note, body: body.value });
  }
  return { notes, folders: manifest.folders };
}

export function downloadNotesArchive(bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'netguard-notes.zip';
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
