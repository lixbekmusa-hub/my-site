import { useState } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { TerminalSimulator } from './../animations/TerminalSimulator';

interface LabSpoilerCardProps {
  task: string;
  solution: string;
  title?: string;
}

export function LabSpoilerCard({
  task,
  solution,
  title = 'Эталонное решение лаборатории',
}: LabSpoilerCardProps) {
  const [unlocked, setUnlocked] = useState(false);

  return (
    <div className="space-y-4">
      <p className="text-sm text-warm-700 dark:text-warm-200 leading-relaxed">
        {task}
      </p>

      <div className="relative">
        {unlocked ? (
          <div className="space-y-3 animate-ng-fade-up">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <Unlock className="w-3.5 h-3.5" />
                <span>Решение открыто</span>
              </span>
              <button
                type="button"
                onClick={() => setUnlocked(false)}
                className="text-xs font-medium text-warm-500 hover:text-warm-900 dark:text-warm-400 dark:hover:text-warm-100 cursor-pointer"
              >
                Скрыть
              </button>
            </div>
            <TerminalSimulator title={title} code={solution} promptLabel="lab@verify:~#" />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setUnlocked(true)}
            className="group w-full rounded-2xl border border-warm-300/80 dark:border-white/[0.1] bg-gradient-to-br from-flame-500/[0.08] via-warm-900/5 to-flame-500/[0.08] dark:from-flame-500/[0.09] dark:via-warm-950/60 dark:to-flame-500/[0.09] backdrop-blur-md p-6 flex flex-col sm:flex-row items-center justify-between gap-4 cursor-pointer transition-all hover:border-flame-500/40"
          >
            <div className="flex items-center gap-3.5 text-left">
              <div className="w-10 h-10 rounded-xl bg-warm-900/10 dark:bg-white/[0.06] border border-warm-300/60 dark:border-white/[0.1] flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
                <Lock className="w-4 h-4 text-flame-700 dark:text-flame-400" />
              </div>
              <div>
                <div className="font-display text-sm font-semibold text-warm-900 dark:text-warm-100">
                  Показать решение
                </div>
                <div className="text-xs text-warm-600 dark:text-warm-400">
                  Сначала попробуйте выполнить задание сами, затем сверьтесь с эталоном.
                </div>
              </div>
            </div>
            <span className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-flame-600 text-white dark:bg-flame-500 dark:text-warm-950 whitespace-nowrap shrink-0">
              Разблокировать
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
