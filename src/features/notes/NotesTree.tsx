import { ChevronDown, ChevronRight, FileText, Folder } from 'lucide-react';
import { useState } from 'react';
import type { LibraryEntry, NoteFolder, NoteRecord, NotesLibrary } from './notesTypes';

interface TreeProps {
  library: NotesLibrary;
  selected: LibraryEntry | null;
  onSelect: (entry: LibraryEntry) => void;
}

function byParent<T>(items: readonly T[], parent: (item: T) => string | null, title: (item: T) => string) {
  const groups = new Map<string | null, T[]>();
  for (const item of items) {
    const key = parent(item);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  for (const group of groups.values()) group.sort((a, b) => title(a).localeCompare(title(b), 'ru'));
  return groups;
}

interface BranchProps extends Pick<TreeProps, 'selected' | 'onSelect'> {
  parent: string | null;
  folders: Map<string | null, NoteFolder[]>;
  notes: Map<string | null, NoteRecord[]>;
}

function Branch({ parent, folders, notes, selected, onSelect }: BranchProps) {
  const [closed, setClosed] = useState(new Set<string>());
  const children = folders.get(parent) ?? [];
  const entries = notes.get(parent) ?? [];
  return (
    <ul className={parent ? 'ng-tree-children' : 'ng-tree-root'}>
      {children.map((folder) => {
        const expanded = !closed.has(folder.id);
        const active = selected?.type === 'folder' && selected.id === folder.id;
        return (
          <li key={folder.id}>
            <div className="ng-tree-folder">
              <button type="button" className="ng-knowledge-icon" aria-expanded={expanded}
                aria-label={`${expanded ? 'Свернуть' : 'Развернуть'} папку «${folder.title}»`}
                onClick={() => setClosed((previous) => {
                  const next = new Set(previous);
                  if (expanded) next.add(folder.id);
                  else next.delete(folder.id);
                  return next;
                })}>
                {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
              <button type="button" className="ng-tree-entry" aria-current={active ? 'true' : undefined}
                onClick={() => onSelect({ type: 'folder', id: folder.id })}>
                <Folder size={17} aria-hidden="true" />
                <span>{folder.title}</span>
              </button>
            </div>
            {expanded && <Branch parent={folder.id} folders={folders} notes={notes} selected={selected} onSelect={onSelect} />}
          </li>
        );
      })}
      {entries.map((note) => (
        <li key={note.id}>
          <button type="button" className="ng-tree-entry" aria-current={selected?.type === 'note' && selected.id === note.id ? 'page' : undefined}
            onClick={() => onSelect({ type: 'note', id: note.id })}>
            <FileText size={16} aria-hidden="true" />
            <span>{note.title}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function NotesTree({ library, selected, onSelect }: TreeProps) {
  const folderIds = new Set(library.folders.map(({ id }) => id));
  const available = (id: string | null | undefined) => id && folderIds.has(id) ? id : null;
  return <Branch parent={null} folders={byParent(library.folders, (folder) => available(folder.parentId), (folder) => folder.title)}
    notes={byParent(library.notes, (note) => available(note.folderId), (note) => note.title)}
    selected={selected} onSelect={onSelect} />;
}
