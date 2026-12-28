import type { NoteDraft } from './useNoteDraft';

export function NoteSaveStatus({ draft }: { draft: NoteDraft }) {
  const failed = draft.status === 'read-error' || draft.status === 'write-error';
  const message = {
    loading: 'Загрузка…',
    empty: 'Заметка появится при первом вводе.',
    saving: 'Сохраняется…',
    saved: 'Сохранено',
    'read-error': 'Не удалось загрузить заметку.',
    'write-error': 'Не удалось сохранить. Текст остаётся в редакторе.',
  }[draft.status];

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs">
      <span role={failed ? 'alert' : 'status'}>{message}</span>
      {failed && (
        <button type="button" className="ng-note-action" onClick={draft.retry}>Повторить</button>
      )}
    </div>
  );
}
