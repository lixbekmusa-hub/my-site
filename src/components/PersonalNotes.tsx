import { NoteSaveStatus } from '../features/notes/NoteSaveStatus';
import type { NoteDraft } from '../features/notes/useNoteDraft';
import { useId } from 'react';

interface PersonalNotesProps {
  draft: NoteDraft;
}

export function PersonalNotes({ draft }: PersonalNotesProps) {
  const id = useId();
  return (
    <div className="max-w-[820px] space-y-3">
      <label
        htmlFor={id}
        className="block font-display text-base font-semibold text-warm-900 dark:text-warm-100"
      >
        Личные заметки и конспект обучения
      </label>
      <p className="text-xs text-warm-500 dark:text-warm-400">
        Сохраняются автоматически в этом браузере. Можно записывать свою подсеть, MAC-адреса роутера, команды Linux или вопросы для повторения.
      </p>
      <textarea
        id={id}
        rows={12}
        value={draft.body}
        readOnly={draft.status === 'loading' || draft.status === 'read-error'}
        onChange={(e) => draft.change(e.target.value)}
        placeholder="Например: Моя домашняя подсеть 192.168.0.0/24. Повторить отличие ARP от ICMP и параметры ProtectSystem=strict в systemd..."
        className="w-full p-4 rounded-xl border border-warm-300 dark:border-warm-700 bg-white dark:bg-warm-900 text-sm text-warm-900 dark:text-warm-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-flame-600"
      />
      <NoteSaveStatus draft={draft} />
    </div>
  );
}
