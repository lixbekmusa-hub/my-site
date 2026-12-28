import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FolderPlus, Network, NotebookPen, Plus, Search, Upload } from 'lucide-react';
import type { LessonSectionId } from '../../data/curriculumRegistry';
import { KnowledgeEditor } from './KnowledgeEditor';
import { LibraryEntryForm, type EntryFormState } from './LibraryEntryForm';
import { deleteEntry, mergeImport, restoreEntries } from './libraryMutations';
import { NoteRelations } from './NoteRelations';
import { NotesTree } from './NotesTree';
import { downloadNotesArchive, exportNotesArchive, importNotesArchive } from './notesArchive';
import { GENERAL_NOTE, listNotesLibrary } from './notesStore';
import type { LibraryEntry } from './notesTypes';
import { noteMarkup, titleKey } from './wikiLinks';
import { useNotesLibrary } from './useNotesLibrary';

const KnowledgeGraphView = lazy(() => import('./KnowledgeGraphView'));

const TABS = [
  { id: 'tree', label: 'Папки' },
  { id: 'editor', label: 'Заметка' },
  { id: 'relations', label: 'Связи' },
] as const;

export default function KnowledgeBase({ noteId, completedLessonIds = [], onOpen, onOpenLesson, focusSearch, onSearchFocused }: {
  noteId?: string;
  completedLessonIds?: readonly string[];
  focusSearch: boolean;
  onSearchFocused: () => void;
  onOpen: (id?: string) => void;
  onOpenLesson: (section: LessonSectionId, id: string) => void;
}) {
  const { library, loading, failed, retry } = useNotesLibrary();
  const [viewMode, setViewMode] = useState<'notes' | 'graph'>('notes');
  const [graphLocal, setGraphLocal] = useState(false);
  const [tab, setTab] = useState<typeof TABS[number]['id']>(noteId ? 'editor' : 'tree');
  const [query, setQuery] = useState('');
  const [folderId, setFolderId] = useState<string>();
  const [form, setForm] = useState<EntryFormState | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<{ token: string; title: string }[]>([]);
  const search = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);

  const folder = noteId ? undefined : library.folders.find(({ id }) => id === folderId);
  const note = !folder ? (noteId ? library.notes.find(({ id }) => id === noteId)
    : library.notes.find(({ id }) => id === GENERAL_NOTE.id) ?? library.notes[0]) : undefined;
  const current: LibraryEntry | null = folder ? { type: 'folder', id: folder.id } : note ? { type: 'note', id: note.id } : null;
  const results = useMemo(() => {
    const term = titleKey(query);
    if (!term) return [];
    return library.notes.filter((item) => term.startsWith('#')
      ? noteMarkup(item.body).tags.some((tag) => titleKey(tag).includes(term.slice(1)))
      : titleKey(item.title).includes(term) || titleKey(item.body).includes(term));
  }, [library.notes, query]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing || (event.code !== 'KeyK' && event.key.toLowerCase() !== 'k') || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setViewMode('notes');
      setTab('tree');
      search.current?.focus();
      search.current?.select();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  useEffect(() => {
    if (!focusSearch) return;
    setViewMode('notes');
    setTab('tree');
    search.current?.focus();
    search.current?.select();
    onSearchFocused();
  }, [focusSearch, onSearchFocused]);

  const select = (entry: LibraryEntry) => {
    setViewMode('notes');
    setTab('editor');
    if (entry.type === 'note') {
      setFolderId(undefined);
      onOpen(entry.id);
    } else {
      setFolderId(entry.id);
      onOpen();
    }
  };

  const openById = (id: string) => select({ type: 'note', id });
  const findByTag = (tag: string) => {
    setViewMode('notes');
    setQuery(`#${tag}`);
    setTab('tree');
    requestAnimationFrame(() => search.current?.focus());
  };
  const startForm = (type: LibraryEntry['type']) => setForm({ type, title: '', parentId: folder?.id ?? note?.folderId ?? null });

  const run = async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await operation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Операция не выполнена. Повторите попытку.');
    } finally {
      setBusy(false);
    }
  };

  const remove = (entry: LibraryEntry, title: string) => void run(async () => {
    const token = await deleteEntry(entry);
    setUndo((previous) => [...previous, { token, title }]);
    setFolderId(undefined);
    onOpen();
    setTab('tree');
  });

  return (
    <section className="ng-knowledge">
      <header className="ng-knowledge-header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-3xl">Заметки</h1>
          <div className="flex items-center gap-1.5" role="group" aria-label="Режим базы знаний">
            <button type="button" className="ng-knowledge-button" aria-pressed={viewMode === 'notes'} onClick={() => setViewMode('notes')}>
              <NotebookPen size={15} aria-hidden="true" />
              Заметки
            </button>
            <button type="button" className="ng-knowledge-button" aria-pressed={viewMode === 'graph'} onClick={() => { setGraphLocal(false); setViewMode('graph'); }}>
              <Network size={15} aria-hidden="true" />
              Граф связей
            </button>
          </div>
        </div>
        <div className="ng-knowledge-tools">
          <label className="ng-knowledge-search">
            <Search size={17} aria-hidden="true" />
            <input ref={search} type="search" aria-label="Поиск по заметкам" aria-keyshortcuts="Control+k Meta+k"
              value={query} onFocus={() => setTab('tree')} onChange={(event) => setQuery(event.target.value)}
              placeholder="Название или текст" />
            <kbd>Ctrl+K</kbd>
          </label>
          <button type="button" className="ng-knowledge-button ng-knowledge-primary" disabled={loading || failed} onClick={() => startForm('note')}>
            <Plus size={16} aria-hidden="true" />Заметка
          </button>
          <button type="button" className="ng-knowledge-button" disabled={loading || failed} onClick={() => startForm('folder')}>
            <FolderPlus size={16} aria-hidden="true" />Папка
          </button>
          <button type="button" className="ng-knowledge-button" disabled={busy || loading || failed} onClick={() => void run(async () => {
            downloadNotesArchive(await exportNotesArchive(await listNotesLibrary()));
            setMessage('Архив заметок подготовлен.');
          })}><Download size={16} aria-hidden="true" />Экспорт ZIP</button>
          <button type="button" className="ng-knowledge-button" disabled={busy || loading || failed} onClick={() => importInput.current?.click()}>
            <Upload size={16} aria-hidden="true" />Импорт ZIP
          </button>
          <input ref={importInput} type="file" accept=".zip,application/zip" className="sr-only" tabIndex={-1}
            aria-label="Файл архива заметок" onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              void run(async () => {
                if (file.size > 20 * 1024 * 1024) throw new Error('Архив превышает допустимый размер.');
                const result = await mergeImport(await importNotesArchive(new Uint8Array(await file.arrayBuffer())));
                setMessage(`Добавлено заметок: ${result.added}. Совпадений: ${result.skipped}.`);
              });
            }} />
        </div>
      </header>

      {(loading || failed || error || message || undo.length > 0) && (
        <div className="ng-knowledge-status">
          {loading && <p role="status">Загрузка заметок…</p>}
          {failed && <p role="alert">Не удалось прочитать базу заметок. <button type="button" className="ng-relation-link" onClick={retry}>Повторить</button></p>}
          {error && <p role="alert">{error}</p>}
          {message && <p role="status">{message}</p>}
          {undo.map(({ token, title }) => (
            <div key={token} className="flex flex-wrap items-center gap-2">
              <span role="status">Удалено «{title}».</span>
              <button type="button" className="ng-knowledge-button" disabled={busy} onClick={() => void run(async () => {
                await restoreEntries(token);
                setUndo((current) => current.filter((entry) => entry.token !== token));
                setMessage(`Восстановлено «${title}».`);
              })}>Отменить удаление</button>
            </div>
          ))}
        </div>
      )}

      {viewMode === 'graph' ? (
        <Suspense fallback={<p role="status" className="ng-knowledge-muted">Загрузка графа связей…</p>}>
          <KnowledgeGraphView
            library={library}
            activeNote={note}
            completedLessonIds={completedLessonIds}
            initialLocal={graphLocal}
            onOpenNote={openById}
            onOpenLesson={onOpenLesson}
            onFilterTag={findByTag}
          />
        </Suspense>
      ) : (
        <>
          <nav className="ng-knowledge-tabs" aria-label="Области базы заметок">
            {TABS.map(({ id, label }) => <button type="button" key={id} className="ng-knowledge-button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
          </nav>
          <div className="ng-knowledge-columns" data-tab={tab}>
            <aside className="ng-knowledge-pane ng-knowledge-tree" aria-label="Папки и заметки">
              <h2>{query.trim() ? 'Результаты поиска' : 'Папки и заметки'}</h2>
              {query.trim() ? results.length ? (
                <ul className="ng-tree-root">{results.map((item) => (
                  <li key={item.id}><button type="button" className="ng-tree-entry" onClick={() => openById(item.id)}>{item.title}</button></li>
                ))}</ul>
              ) : <p className="ng-knowledge-muted">Ничего не найдено.</p>
              : <NotesTree library={library} selected={current} onSelect={select} />}
            </aside>

            <div className="ng-knowledge-pane ng-knowledge-main">
              {folder ? (
                <div className="space-y-4">
                  <h2>{folder.title}</h2>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="ng-knowledge-button ng-knowledge-primary" onClick={() => startForm('note')}>Создать заметку здесь</button>
                    <button type="button" className="ng-knowledge-button" onClick={() => startForm('folder')}>Создать подпапку</button>
                    {!folder.section && <>
                      <button type="button" className="ng-knowledge-button" onClick={() => setForm({
                        entry: { type: 'folder', id: folder.id }, type: 'folder', title: folder.title, parentId: folder.parentId,
                      })}>Название и расположение</button>
                      <button type="button" className="ng-knowledge-button" disabled={busy} onClick={() => remove({ type: 'folder', id: folder.id }, folder.title)}>Удалить папку</button>
                    </>}
                  </div>
                  <ul className="ng-tree-root">
                    {library.folders.filter(({ parentId }) => parentId === folder.id).map((item) => (
                      <li key={item.id}><button type="button" className="ng-tree-entry" onClick={() => select({ type: 'folder', id: item.id })}>{item.title}</button></li>
                    ))}
                    {library.notes.filter((item) => item.folderId === folder.id).map((item) => (
                      <li key={item.id}><button type="button" className="ng-tree-entry" onClick={() => openById(item.id)}>{item.title}</button></li>
                    ))}
                  </ul>
                </div>
              ) : note ? (
                <KnowledgeEditor key={note.id} note={note} notes={library.notes} open={openById} openLesson={onOpenLesson}
                  edit={() => setForm({ entry: { type: 'note', id: note.id }, type: 'note', title: note.title, parentId: note.folderId ?? null })}
                  remove={() => remove({ type: 'note', id: note.id }, note.title)} />
              ) : !loading && (
                <p className="ng-knowledge-muted">{noteId ? 'Заметка по этому адресу не найдена.' : 'Откройте папку или создайте заметку.'}</p>
              )}
            </div>

            <aside className="ng-knowledge-pane ng-knowledge-relations" aria-label="Связи и теги">
              <h2>Связи и теги</h2>
              <NoteRelations
                note={note}
                notes={library.notes}
                open={openById}
                findTag={findByTag}
                openLocalGraph={() => { setGraphLocal(true); setViewMode('graph'); }}
              />
            </aside>
          </div>
        </>
      )}
      {form && <LibraryEntryForm form={form} folders={library.folders} close={() => setForm(null)} done={(entry) => { setForm(null); select(entry); }} />}
    </section>
  );
}
