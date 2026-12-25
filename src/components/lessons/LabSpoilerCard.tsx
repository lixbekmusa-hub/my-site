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
      <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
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
                className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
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
            className="group w-full rounded-2xl border border-slate-300/80 dark:border-white/[0.1] bg-gradient-to-br from-cyan-500/[0.08] via-slate-900/5 to-violet-500/[0.08] dark:from-cyan-500/[0.09] dark:via-slate-950/60 dark:to-violet-500/[0.09] backdrop-blur-md p-6 flex flex-col sm:flex-row items-center justify-between gap-4 cursor-pointer transition-all hover:border-cyan-500/40"
          >
            <div className="flex items-center gap-3.5 text-left">
              <div className="w-10 h-10 rounded-xl bg-slate-900/10 dark:bg-white/[0.06] border border-slate-300/60 dark:border-white/[0.1] flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
                <Lock className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />
              </div>
              <div>
                <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Показать решение
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  Сначала попробуйте выполнить задание сами, затем сверьтесь с эталоном.
                </div>
              </div>
            </div>
            <span className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950 whitespace-nowrap shrink-0">
              Разблокировать
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
