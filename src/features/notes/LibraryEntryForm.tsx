import { useEffect, useId, useRef, useState } from 'react';
import { createEntry, descendantFolders, editEntry } from './libraryMutations';
import type { LibraryEntry, NoteFolder } from './notesTypes';

export interface EntryFormState {
  entry?: LibraryEntry;
  type: LibraryEntry['type'];
  title: string;
  parentId: string | null;
}

function folderOptions(folders: readonly NoteFolder[]) {
  const map = new Map(folders.map((folder) => [folder.id, folder]));
  return folders.map((folder) => {
    const path = [folder.title];
    let parent = folder.parentId ? map.get(folder.parentId) : undefined;
    const visited = new Set([folder.id]);
    while (parent && !visited.has(parent.id)) {
      visited.add(parent.id);
      path.unshift(parent.title);
      parent = parent.parentId ? map.get(parent.parentId) : undefined;
    }
    return { id: folder.id, path: path.join(' / ') };
  }).sort((a, b) => a.path.localeCompare(b.path, 'ru'));
}

export function LibraryEntryForm({ form, folders, close, done }: {
  form: EntryFormState;
  folders: NoteFolder[];
  close: () => void;
  done: (entry: LibraryEntry) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const folderField = useId();
  const [title, setTitle] = useState(form.title);
  const [parentId, setParentId] = useState(form.parentId ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const excluded = form.entry?.type === 'folder' ? descendantFolders(folders, form.entry.id) : new Set<string>();
  const heading = form.entry ? form.type === 'folder' ? 'Настройки папки' : 'Настройки заметки'
    : form.type === 'folder' ? 'Новая папка' : 'Новая заметка';

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="ng-knowledge-dialog" aria-label={heading}
      onCancel={(event) => { if (busy) event.preventDefault(); }}
      onClose={close}>
      <form className="space-y-4" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        try {
          if (form.entry) {
            await editEntry(form.entry, title, parentId || null);
            done(form.entry);
          } else {
            const id = await createEntry(form.type, title, parentId || null);
            done({ type: form.type, id });
          }
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Изменение не сохранено.');
          setBusy(false);
        }
      }}>
        <h2 className="text-lg font-bold">{heading}</h2>
        <label className="grid gap-1">
          <span>Название</span>
          <input autoFocus required maxLength={120} className="ng-knowledge-input" value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <div className="grid gap-1">
          <label htmlFor={folderField}>Папка</label>
          <select id={folderField} className="ng-knowledge-input" value={parentId} onChange={(event) => setParentId(event.target.value)}>
            <option value="">В корне</option>
            {folderOptions(folders).filter(({ id }) => !excluded.has(id)).map(({ id, path }) => <option key={id} value={id}>{path}</option>)}
          </select>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button className="ng-knowledge-button" type="button" disabled={busy} onClick={() => dialog.current?.close()}>Отмена</button>
          <button className="ng-knowledge-button ng-knowledge-primary" type="submit" disabled={busy}>Сохранить</button>
        </div>
      </form>
    </dialog>
  );
}
