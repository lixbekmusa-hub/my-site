import { useId, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { BookOpen, Pencil, Trash2 } from 'lucide-react';
import { READY_LESSONS } from '../../data/curriculumRegistry';
import { portalHref } from '../../navigation/portalRoute';
import { renderNoteMarkdown } from './markdownPreview';
import { NoteSaveStatus } from './NoteSaveStatus';
import { titleKey, toggleTask } from './wikiLinks';
import type { NoteRecord } from './notesTypes';
import { useNoteDraft } from './useNoteDraft';

function pendingLink(body: string, cursor: number) {
  const start = body.lastIndexOf('[[', cursor - 1);
  if (start < 0 || cursor < start + 2) return null;
  const query = body.slice(start + 2, cursor);
  return /[\[\]\r\n]/u.test(query) ? null : { start, cursor, query };
}

export function KnowledgeEditor({ note, notes, edit, remove, open, openLesson }: {
  note: NoteRecord;
  notes: NoteRecord[];
  edit: () => void;
  remove: () => void;
  open: (id: string) => void;
  openLesson: (section: typeof READY_LESSONS[number]['section'], id: string) => void;
}) {
  const draft = useNoteDraft(note);
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [link, setLink] = useState<ReturnType<typeof pendingLink>>(null);
  const [optionIndex, setOptionIndex] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const links = useMemo(() => new Map(notes.map(({ title, id }) => [titleKey(title), id])), [notes]);
  const preview = useMemo(() => view === 'preview' ? renderNoteMarkdown(draft.body, links) : '', [draft.body, links, view]);
  const suggestions = link ? notes.filter(({ title }) => titleKey(title).includes(titleKey(link.query))).slice(0, 8) : [];
  const activeOption = Math.min(optionIndex, suggestions.length - 1);
  const locked = draft.status === 'loading' || draft.status === 'read-error';
  const lesson = READY_LESSONS.find(({ id, section }) => id === note.lessonId && section === note.section);

  const choose = (suggestion: NoteRecord) => {
    if (!link) return;
    const remainder = draft.body.slice(link.cursor).replace(/^[^\[\]\r\n]*\]\]/u, '');
    const inserted = `[[${suggestion.title}]]`;
    draft.change(draft.body.slice(0, link.start) + inserted + remainder);
    setLink(null);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(link.start + inserted.length, link.start + inserted.length);
    });
  };

  const updateSuggestions = (target: HTMLTextAreaElement) => {
    const next = pendingLink(target.value, target.selectionStart);
    setLink(next);
    if (next?.query !== link?.query) setOptionIndex(0);
  };

  const previewClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target instanceof Element)) return;
    const checkbox = event.target.closest<HTMLInputElement>('input[type="checkbox"][data-task]');
    if (checkbox) {
      if (locked) {
        event.preventDefault();
        return;
      }
      const next = toggleTask(draft.body, Number(checkbox.dataset.task));
      if (next === draft.body) event.preventDefault();
      else draft.change(next);
      return;
    }
    const anchor = event.target.closest<HTMLAnchorElement>('a[data-note-id]');
    if (!anchor?.dataset.noteId || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    open(decodeURIComponent(anchor.dataset.noteId));
  };

  return (
    <div className="ng-knowledge-editor">
      <header className="ng-knowledge-note-heading">
        <h2>{note.title}</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="ng-knowledge-button" onClick={edit}><Pencil size={15} aria-hidden="true" />Название и папка</button>
          <button type="button" className="ng-knowledge-button" onClick={remove}><Trash2 size={15} aria-hidden="true" />Удалить заметку</button>
        </div>
        {lesson && (
          <a className="ng-knowledge-lesson" href={portalHref({ section: 'study', tab: lesson.section, lessonId: lesson.id })}
            onClick={(event) => {
              if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              event.preventDefault();
              openLesson(lesson.section, lesson.id);
            }}><BookOpen size={16} aria-hidden="true" />К уроку {lesson.order}</a>
        )}
      </header>
      <div className="ng-knowledge-view-switch" aria-label="Режим заметки">
        <button type="button" className="ng-knowledge-button" aria-pressed={view === 'edit'} onClick={() => setView('edit')}>Редактор</button>
        <button type="button" className="ng-knowledge-button" aria-pressed={view === 'preview'} onClick={() => setView('preview')}>Просмотр</button>
      </div>
      {view === 'edit' ? (
        <div className="ng-knowledge-writing">
          <textarea ref={input} aria-label="Markdown заметки" value={draft.body} readOnly={locked}
            placeholder="Текст заметки. Используйте [[Название]] для ссылки и #тег для темы."
            aria-autocomplete="list" aria-controls={suggestions.length ? listId : undefined}
            aria-activedescendant={activeOption >= 0 ? `${listId}-${activeOption}` : undefined}
            onChange={(event) => { draft.change(event.target.value); updateSuggestions(event.target); }}
            onClick={(event) => updateSuggestions(event.currentTarget)}
            onKeyUp={(event) => {
              if (event.key === 'Home' || event.key === 'End' || (event.key.startsWith('Arrow') && !suggestions.length)) updateSuggestions(event.currentTarget);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && link) {
                event.stopPropagation();
                setLink(null);
              }
              if (!suggestions.length || event.nativeEvent.isComposing) return;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const delta = event.key === 'ArrowDown' ? 1 : -1;
                setOptionIndex((activeOption + delta + suggestions.length) % suggestions.length);
              } else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
                event.preventDefault();
                choose(suggestions[activeOption]);
              }
            }} />
          {suggestions.length > 0 && (
            <ul id={listId} role="listbox" aria-label="Подсказки ссылок" className="ng-wiki-suggestions">
              {suggestions.map((item, index) => (
                <li key={item.id} id={`${listId}-${index}`} role="option" aria-selected={index === activeOption}
                  onPointerDown={(event) => event.preventDefault()} onClick={() => choose(item)}>{item.title}</li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="ng-markdown" onClick={previewClick}>
          {draft.body ? <div dangerouslySetInnerHTML={{ __html: preview }} /> : <p>В заметке пока нет текста.</p>}
        </div>
      )}
      <NoteSaveStatus draft={draft} />
    </div>
  );
}
