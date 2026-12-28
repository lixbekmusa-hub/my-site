import { notesTransaction, readLibrary, requestResult } from './notesStore';
import type { LibraryEntry, NoteFolder, NoteRecord, NotesLibrary } from './notesTypes';
import { rewriteWikiLinks, titleKey, uniqueNoteTitle, validateTitle } from './wikiLinks';


function assertFolderDestination(folders: NoteFolder[], folderId: string | null, entryId?: string) {
  let current = folderId;
  const visited = new Set<string>();
  while (current) {
    if (current === entryId || visited.has(current)) throw new Error('Папку нельзя переместить внутрь самой себя.');
    visited.add(current);
    const folder = folders.find(({ id, deleteToken }) => id === current && !deleteToken);
    if (!folder) throw new Error('Папка назначения больше не существует.');
    current = folder.parentId;
  }
}

function assertFolderTitle(folders: NoteFolder[], title: string, parentId: string | null, except?: string) {
  if (folders.some((folder) =>
    !folder.deleteToken && folder.id !== except && folder.parentId === parentId && titleKey(folder.title) === titleKey(title),
  )) throw new Error('В этой папке уже есть папка с таким названием.');
}

export function createEntry(type: LibraryEntry['type'], name: string, parentId: string | null): Promise<string> {
  const title = validateTitle(name);
  const id = crypto.randomUUID();
  return notesTransaction('readwrite', async (stores) => {
    const library = await readLibrary(stores);
    assertFolderDestination(library.folders, parentId);
    if (type === 'folder') {
      assertFolderTitle(library.folders, title, parentId);
      const folder: NoteFolder = { id, title, parentId };
      await requestResult(stores.folders.add(folder));
    } else {
      if (uniqueNoteTitle(title, library.notes) !== title) throw new Error('Заметка с таким названием уже есть.');
      const note: NoteRecord = { id, title, folderId: parentId, body: '', updatedAt: Date.now() };
      await requestResult(stores.notes.add(note));
    }
    return id;
  });
}

export function editEntry(entry: LibraryEntry, name: string, parentId: string | null): Promise<void> {
  const title = validateTitle(name);
  return notesTransaction('readwrite', async (stores) => {
    const library = await readLibrary(stores);
    assertFolderDestination(library.folders, parentId, entry.type === 'folder' ? entry.id : undefined);
    if (entry.type === 'folder') {
      const folder = library.folders.find(({ id, deleteToken }) => id === entry.id && !deleteToken);
      if (!folder || folder.section) throw new Error('Эту папку нельзя изменить.');
      assertFolderTitle(library.folders, title, parentId, entry.id);
      await requestResult(stores.folders.put({ ...folder, title, parentId }));
      return;
    }
    const target = library.notes.find(({ id, deleteToken }) => id === entry.id && !deleteToken);
    if (!target) throw new Error('Заметка больше не существует.');
    if (uniqueNoteTitle(title, library.notes, target.id) !== title) throw new Error('Заметка с таким названием уже есть.');
    const replacements = new Map([[titleKey(target.title), title]]);
    const time = Date.now();
    for (const note of library.notes) {
      const body = target.title === title ? note.body : rewriteWikiLinks(note.body, replacements);
      if (note.id === target.id) {
        await requestResult(stores.notes.put({ ...note, title, folderId: parentId, body, updatedAt: time }));
      } else if (body !== note.body) {
        await requestResult(stores.notes.put({ ...note, body, updatedAt: time }));
      }
    }
  });
}

export function descendantFolders(folders: readonly NoteFolder[], id: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const folder of folders) {
    if (!folder.parentId) continue;
    const siblings = children.get(folder.parentId) ?? [];
    siblings.push(folder.id);
    children.set(folder.parentId, siblings);
  }
  const seen = new Set<string>();
  const queue = [id];
  for (const folderId of queue) {
    if (seen.has(folderId)) continue;
    seen.add(folderId);
    queue.push(...(children.get(folderId) ?? []));
  }
  return seen;
}

export function deleteEntry(entry: LibraryEntry): Promise<string> {
  const token = crypto.randomUUID();
  return notesTransaction('readwrite', async (stores) => {
    const library = await readLibrary(stores);
    if (entry.type === 'note') {
      const note = library.notes.find(({ id, deleteToken }) => id === entry.id && !deleteToken);
      if (note) await requestResult(stores.notes.put({ ...note, deleteToken: token }));
    } else {
      const folder = library.folders.find(({ id, deleteToken }) => id === entry.id && !deleteToken);
      if (!folder || folder.section) throw new Error('Эту папку нельзя удалить.');
      const ids = descendantFolders(library.folders.filter((item) => !item.deleteToken), entry.id);
      for (const item of library.folders.filter(({ id }) => ids.has(id))) {
        await requestResult(stores.folders.put({ ...item, deleteToken: token }));
      }
      for (const note of library.notes.filter(({ folderId, deleteToken }) => !deleteToken && folderId && ids.has(folderId))) {
        await requestResult(stores.notes.put({ ...note, deleteToken: token }));
      }
    }
    return token;
  });
}

export function restoreEntries(token: string): Promise<void> {
  return notesTransaction('readwrite', async (stores) => {
    const library = await readLibrary(stores);
    const restoredFolders = new Set(library.folders.filter(({ deleteToken }) => deleteToken === token).map(({ id }) => id));
    const availableFolder = (id: string | null | undefined) => Boolean(id && library.folders.some(
      (folder) => folder.id === id && (!folder.deleteToken || restoredFolders.has(id)),
    ));
    for (const folder of library.folders.filter(({ deleteToken }) => deleteToken === token)) {
      await requestResult(stores.folders.put({
        ...folder,
        parentId: availableFolder(folder.parentId) ? folder.parentId : null,
        deleteToken: undefined,
      }));
    }
    const occupied = library.notes.filter(({ deleteToken }) => !deleteToken);
    const restored = library.notes.filter(({ deleteToken }) => deleteToken === token);
    const replacements = new Map<string, string>();
    for (const note of restored) {
      const title = uniqueNoteTitle(note.title, occupied);
      replacements.set(titleKey(note.title), title);
      occupied.push({ ...note, title, deleteToken: undefined });
    }
    for (const note of restored) {
      await requestResult(stores.notes.put({
        ...note,
        title: replacements.get(titleKey(note.title)) ?? note.title,
        body: rewriteWikiLinks(note.body, replacements),
        folderId: availableFolder(note.folderId) ? note.folderId : null,
        deleteToken: undefined,
      }));
    }
  });
}

export function mergeImport(incoming: NotesLibrary): Promise<{ added: number; skipped: number }> {
  return notesTransaction('readwrite', async (stores) => {
    const existing = await readLibrary(stores);
    const folders = new Map(existing.folders.map((folder) => [folder.id, folder]));
    const folderIds = new Map<string, string>();
    const pending = new Map(incoming.folders.map((folder) => [folder.id, folder]));
    while (pending.size) {
      const before = pending.size;
      for (const folder of pending.values()) {
        if (folder.parentId && !folderIds.has(folder.parentId)) continue;
        const parentId = folder.parentId ? folderIds.get(folder.parentId) ?? null : null;
        const current = folders.get(folder.id);
        if (current && !current.deleteToken &&
          (current.section && current.section === folder.section ||
            current.title === folder.title && current.parentId === parentId)) {
          folderIds.set(folder.id, current.id);
        } else {
          const id = current ? crypto.randomUUID() : folder.id;
          let title = folder.title;
          let number = 2;
          while ([...folders.values()].some((item) =>
            !item.deleteToken && item.parentId === parentId && titleKey(item.title) === titleKey(title),
          )) {
            const suffix = ` (${number++})`;
            title = folder.title.slice(0, 120 - suffix.length) + suffix;
          }
          const next = { ...folder, id, title, section: undefined, parentId };
          await requestResult(stores.folders.add(next));
          folders.set(id, next);
          folderIds.set(folder.id, id);
        }
        pending.delete(folder.id);
      }
      if (pending.size === before) throw new Error('Папки архива содержат неверные связи.');
    }

    const incomingNotes: NoteRecord[] = [];
    const replacements = new Map<string, string>();
    const byId = new Map(existing.notes.map((note) => [note.id, note]));
    const occupied = existing.notes.filter(({ deleteToken }) => !deleteToken);
    let skipped = 0;
    for (const note of incoming.notes) {
      const folderId = note.folderId ? folderIds.get(note.folderId) ?? null : null;
      const current = byId.get(note.id);
      if (current && !current.deleteToken && current.title === note.title && current.body === note.body &&
        (current.folderId ?? null) === folderId && current.lessonId === note.lessonId && current.section === note.section) {
        skipped += 1;
        continue;
      }
      const title = uniqueNoteTitle(note.title, occupied);
      if (title !== note.title) replacements.set(titleKey(note.title), title);
      const next = { ...note, id: current && !current.deleteToken ? crypto.randomUUID() : note.id, title, folderId, deleteToken: undefined };
      occupied.push(next);
      incomingNotes.push(next);
    }
    for (const note of incomingNotes) {
      await requestResult(stores.notes.put({ ...note, body: rewriteWikiLinks(note.body, replacements) }));
    }
    return { added: incomingNotes.length, skipped };
  });
}
