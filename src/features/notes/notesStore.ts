import { uniqueNoteTitle } from './wikiLinks';
import { DIRECTION_FOLDERS, HEALTH_FOLDERS, defaultFolderId } from './notesTypes';
import type { NoteFolder, NoteIdentity, NoteRecord, NotesLibrary } from './notesTypes';

export type { NoteIdentity, NoteRecord } from './notesTypes';

export const GENERAL_NOTE: NoteIdentity = { id: 'general', title: 'Личный конспект' };

let connection: Promise<IDBDatabase> | undefined;
const listeners = new Set<() => void>();
let channel: BroadcastChannel | undefined;

function notify() {
  for (const listener of listeners) listener();
}

export function subscribeNotes(listener: () => void) {
  if (typeof BroadcastChannel !== 'undefined' && !channel && typeof window !== 'undefined') {
    channel = new BroadcastChannel('netguard_notes_changed');
    channel.onmessage = notify;
  }
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function changed() {
  notify();
  channel?.postMessage(null);
}

function openDatabase(): Promise<IDBDatabase> {
  if (connection) return connection;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('netguard_notes', 2);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Закройте другую вкладку NetGuard и повторите попытку.'));
    };
    request.onupgradeneeded = (event) => {
      if (event.oldVersion < 1) request.result.createObjectStore('notes', { keyPath: 'id' });
      const folders = request.result.createObjectStore('folders', { keyPath: 'id' });
      for (const folder of DIRECTION_FOLDERS) folders.add(folder);
      const cursor = request.transaction?.objectStore('notes').openCursor();
      if (cursor) cursor.onsuccess = () => {
        const entry = cursor.result;
        if (!entry) return;
        const note = entry.value as NoteRecord;
        if (note.folderId === undefined) entry.update({ ...note, folderId: defaultFolderId(note.section) });
        entry.continue();
      };
    };
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) {
        database.close();
        return;
      }
      database.onversionchange = () => {
        database.close();
        connection = undefined;
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  });
  connection = opening;
  void opening.catch(() => { if (connection === opening) connection = undefined; });
  return opening;
}

export function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

interface Stores {
  notes: IDBObjectStore;
  folders: IDBObjectStore;
}

export async function notesTransaction<T>(
  mode: IDBTransactionMode,
  run: (stores: Stores) => Promise<T>,
): Promise<T> {
  const db = await openDatabase();
  const transaction = db.transaction(['notes', 'folders'], mode);
  const completed = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Операция с заметками прервана.'));
  });
  const result = Promise.resolve().then(() => run({
    notes: transaction.objectStore('notes'),
    folders: transaction.objectStore('folders'),
  })).catch((error: unknown) => {
    try { transaction.abort(); } catch { /* It may have already aborted. */ }
    throw error;
  });
  const [value] = await Promise.all([result, completed]);
  if (mode === 'readwrite') changed();
  return value;
}

export async function readLibrary(stores: Stores): Promise<NotesLibrary> {
  const [notes, folders] = await Promise.all([
    requestResult(stores.notes.getAll()),
    requestResult(stores.folders.getAll()),
  ]);
  return { notes: notes as NoteRecord[], folders: folders as NoteFolder[] };
}

export async function listNotesLibrary(): Promise<NotesLibrary> {
  const { notes, folders } = await notesTransaction('readonly', readLibrary);
  return { notes: notes.filter((note) => !note.deleteToken), folders: folders.filter((folder) => !folder.deleteToken) };
}

export function loadNote(identity: NoteIdentity, legacyBody = ''): Promise<NoteRecord | undefined> {
  return notesTransaction(legacyBody ? 'readwrite' : 'readonly', async ({ notes }) => {
    const current = await requestResult(notes.get(identity.id)) as NoteRecord | undefined;
    if (current) return current.deleteToken ? undefined : current;
    if (!legacyBody) return undefined;
    const note: NoteRecord = { ...identity, body: legacyBody, updatedAt: Date.now(), folderId: defaultFolderId(identity.section) };
    await requestResult(notes.add(note));
    return note;
  });
}

export function saveNote(note: NoteRecord): Promise<void> {
  return notesTransaction('readwrite', async ({ notes, folders }) => {
    const existing = await requestResult(notes.get(note.id)) as NoteRecord | undefined;
    const candidateFolder = existing?.folderId === undefined ? defaultFolderId(note.section) : existing.folderId;
    const targetFolder = candidateFolder ? await requestResult(folders.get(candidateFolder)) as NoteFolder | undefined : undefined;
    const existingTitle = existing && !existing.deleteToken ? existing.title : undefined;
    const all = existingTitle === undefined ? await requestResult(notes.getAll()) as NoteRecord[] : [];
    const next: NoteRecord = {
      ...note,
      ...existing,
      title: existingTitle ?? uniqueNoteTitle(existing?.title ?? note.title, all, note.id),
      folderId: candidateFolder === null ? null : targetFolder && !targetFolder.deleteToken ? targetFolder.id : defaultFolderId(note.section),
      body: note.body,
      updatedAt: note.updatedAt,
      deleteToken: undefined,
    };
    await requestResult(notes.put(next));
  });
}

export function ensureHealthFolders(): Promise<void> {
  return notesTransaction('readwrite', async ({ folders }) => {
    for (const folder of HEALTH_FOLDERS) {
      const existing = await requestResult(folders.get(folder.id)) as NoteFolder | undefined;
      if (!existing) {
        await requestResult(folders.put(folder));
      } else if (existing.deleteToken) {
        await requestResult(folders.put({ ...folder, deleteToken: undefined }));
      }
    }
  });
}

export function saveHealthNote(
  folderId: 'health:audits' | 'health:measurements' | 'health:protocols',
  title: string,
  body: string,
): Promise<string> {
  return notesTransaction('readwrite', async ({ notes, folders }) => {
    for (const folder of HEALTH_FOLDERS) {
      const existingFolder = await requestResult(folders.get(folder.id)) as NoteFolder | undefined;
      if (!existingFolder) {
        await requestResult(folders.put(folder));
      }
    }
    const all = await requestResult(notes.getAll()) as NoteRecord[];
    const id = `health:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const record: NoteRecord = {
      id,
      title: uniqueNoteTitle(title, all, id),
      body,
      section: 'health',
      folderId,
      updatedAt: Date.now(),
    };
    await requestResult(notes.put(record));
    return id;
  });
}

export function saveStudyNote(
  sectionId: string,
  title: string,
  body: string,
): Promise<string> {
  return notesTransaction('readwrite', async ({ notes, folders }) => {
    const folderId = 'study:cheatsheets';
    const existingFolder = await requestResult(folders.get(folderId)) as NoteFolder | undefined;
    if (!existingFolder) {
      await requestResult(folders.put({ id: folderId, title: 'Шпаргалки к экзамену', parentId: null, section: 'study' }));
    } else if (existingFolder.deleteToken) {
      await requestResult(folders.put({ ...existingFolder, deleteToken: undefined }));
    }
    const all = await requestResult(notes.getAll()) as NoteRecord[];
    const id = `study:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const record: NoteRecord = {
      id,
      title: uniqueNoteTitle(title, all, id),
      body,
      section: sectionId,
      folderId,
      updatedAt: Date.now(),
    };
    await requestResult(notes.put(record));
    return id;
  });
}

