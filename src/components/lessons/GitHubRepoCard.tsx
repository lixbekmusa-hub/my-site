import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  ExternalLink,
  GitFork,
  Star,
  Trash2,
} from 'lucide-react';
import type { GitHubRepoStats, SourceItem } from '../../types';
import { DifficultyText, ObsidianPanel } from '../ui/ObsidianUI';

interface GitHubRepoCardProps {
  item: SourceItem;
  stats?: GitHubRepoStats;
  completed: boolean;
  isCustom: boolean;
  onToggleCompleted: () => void;
  onRemove?: () => void;
}

function formatCompact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

function formatDateRu(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export function GitHubRepoCard({
  item,
  stats,
  completed,
  isCustom,
  onToggleCompleted,
  onRemove,
}: GitHubRepoCardProps) {
  const [avatarBroken, setAvatarBroken] = useState(false);
  const owner = stats?.ownerLogin ?? item.title.split('/')[0] ?? 'GH';

  return (
    <ObsidianPanel
      interactive
      padding="md"
      className={`flex flex-col justify-between gap-4 ${
        completed ? 'border-emerald-500/35 dark:border-emerald-500/35' : ''
      }`}
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            {/* Maintainer avatar with resilient fallback */}
            <div className="w-9 h-9 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-gradient-to-br from-cyan-500/15 to-violet-500/15 overflow-hidden flex items-center justify-center shrink-0">
              {stats?.avatarUrl && !avatarBroken ? (
                <img
                  src={stats.avatarUrl}
                  alt={owner}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarBroken(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-mono text-[11px] font-bold text-cyan-700 dark:text-cyan-300 uppercase">
                  {owner.slice(0, 2)}
                </span>
              )}
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <DifficultyText level={item.difficulty} />
                <span aria-hidden="true">·</span>
                <span>{item.isFree ? 'Open Source' : 'Freemium'}</span>
              </div>
              <h3 className="mt-0.5 font-display text-sm sm:text-[15px] font-bold text-slate-900 dark:text-slate-100 leading-snug">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors inline-flex items-center gap-1.5"
                >
                  <span className="break-all">{item.title}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-60" />
                </a>
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isCustom && onRemove && (
              <button
                type="button"
                aria-label="Удалить репозиторий"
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

        {item.audience && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            <strong className="font-semibold text-slate-700 dark:text-slate-200">
              Кому пригодится:
            </strong>{' '}
            {item.audience}
          </p>
        )}

        {stats && (
          <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums">
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
              <Star className="w-3.5 h-3.5" />
              {formatCompact(stats.stars)}
            </span>
            <span className="inline-flex items-center gap-1">
              <GitFork className="w-3.5 h-3.5" />
              {formatCompact(stats.forks)}
            </span>
            <span className="inline-flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" />
              {formatCompact(stats.openIssues)} issues
            </span>
            {stats.language && (
              <span className="text-cyan-700 dark:text-cyan-300">{stats.language}</span>
            )}
            {stats.pushedAt && (
              <span className="font-sans text-slate-500 dark:text-slate-400">
                коммит {formatDateRu(stats.pushedAt)}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200/80 dark:border-white/[0.06] text-xs">
        <span className="text-slate-500 dark:text-slate-400 truncate">
          {item.tags.join(' · ')}
        </span>
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-cyan-700 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0"
        >
          Открыть GitHub →
        </a>
      </div>
    </ObsidianPanel>
  );
}
