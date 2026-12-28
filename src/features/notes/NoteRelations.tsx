import { Network } from 'lucide-react';
import { noteMarkup, titleKey } from './wikiLinks';
import type { NoteRecord } from './notesTypes';

export function NoteRelations({ note, notes, open, findTag, openLocalGraph }: {
  note?: NoteRecord;
  notes: NoteRecord[];
  open: (id: string) => void;
  findTag: (tag: string) => void;
  openLocalGraph?: () => void;
}) {
  if (!note) return <p className="ng-knowledge-muted">Выберите заметку, чтобы увидеть её связи.</p>;
  const { links, tags } = noteMarkup(note.body);
  const byTitle = new Map(notes.map((item) => [titleKey(item.title), item]));
  const backlinks = notes.filter((item) => item.id !== note.id && noteMarkup(item.body).links.some((link) => titleKey(link) === titleKey(note.title)));

  return (
    <div className="space-y-5">
      {openLocalGraph && (
        <div>
          <button type="button" className="ng-knowledge-button w-full" onClick={openLocalGraph}>
            <Network size={15} aria-hidden="true" />
            Локальный граф
          </button>
        </div>
      )}
      <section>
        <h3>Ссылки из заметки</h3>
        {links.length ? <ul>{links.map((name) => {
          const target = byTitle.get(titleKey(name));
          return <li key={name}>{target
            ? <button type="button" className="ng-relation-link" onClick={() => open(target.id)}>{target.title}</button>
            : <span className="ng-unresolved-link">{name} · не найдена</span>}</li>;
        })}</ul> : <p className="ng-knowledge-muted">Ссылок пока нет.</p>}
      </section>
      <section>
        <h3>Обратные ссылки</h3>
        {backlinks.length ? <ul>{backlinks.map((item) => (
          <li key={item.id}><button type="button" className="ng-relation-link" onClick={() => open(item.id)}>{item.title}</button></li>
        ))}</ul> : <p className="ng-knowledge-muted">На заметку пока никто не ссылается.</p>}
      </section>
      <section>
        <h3>Теги</h3>
        {tags.length ? <ul className="flex flex-wrap gap-2">{tags.map((tag) => (
          <li key={tag}><button type="button" className="ng-knowledge-button" onClick={() => findTag(tag)}>#{tag}</button></li>
        ))}</ul> : <p className="ng-knowledge-muted">Тегов пока нет.</p>}
      </section>
    </div>
  );
}
