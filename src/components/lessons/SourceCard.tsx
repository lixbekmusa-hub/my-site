import {
  CheckCircle2,
  Circle,
  ExternalLink,
  Trash2,
} from 'lucide-react';
import type { SourceItem } from '../../types';
import { DifficultyText, ObsidianPanel } from '../ui/ObsidianUI';

interface SourceCardProps {
  item: SourceItem;
  completed: boolean;
  isCustom: boolean;
  onToggleCompleted: () => void;
  onRemove?: () => void;
}

export function SourceCard({
  item,
  completed,
  isCustom,
  onToggleCompleted,
  onRemove,
}: SourceCardProps) {
  return (
    <ObsidianPanel
      interactive
      padding="md"
      className={`flex flex-col justify-between gap-4 ${
        completed ? 'border-emerald-500/35 dark:border-emerald-500/35' : ''
      }`}
    >
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono">{item.domain}</span>
              <span aria-hidden="true">·</span>
              <DifficultyText level={item.difficulty} />
              <span aria-hidden="true">·</span>
              <span>{item.isFree ? 'Бесплатно' : 'Частично платно'}</span>
            </div>
            <h3 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors inline-flex items-center gap-1.5"
              >
                <span className="break-words">{item.title}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-60" />
              </a>
            </h3>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isCustom && onRemove && (
              <button
                type="button"
                aria-label="Удалить источник"
                onClick={onRemove}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              aria-label={completed ? 'Снять отметку' : 'Отметить изученным'}
              onClick={onToggleCompleted}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
            >
              {completed ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              ) : (
                <Circle className="w-5 h-5 text-slate-400 dark:text-slate-600" />
              )}
            </button>
          </div>
        </div>

        <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-300 leading-relaxed">
          {item.summary}
        </p>
      </div>

      <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200/80 dark:border-white/[0.06] text-xs">
        <span className="text-slate-500 dark:text-slate-400 truncate">
          {item.estimatedReadTime} · {item.tags.join(' · ')}
        </span>
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-cyan-700 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0"
        >
          Открыть →
        </a>
      </div>
    </ObsidianPanel>
  );
}
