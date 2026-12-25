import { useEffect, useState } from 'react';
import { CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import type { QuizQuestion } from '../../types';

interface InteractiveQuizCardProps {
  quiz: QuizQuestion;
  lessonId: string;
  onResult?: (correct: boolean) => void;
}

export function InteractiveQuizCard({
  quiz,
  lessonId,
  onResult,
}: InteractiveQuizCardProps) {
  const [choice, setChoice] = useState<number | null>(null);
  const [animKey, setAnimKey] = useState(0);

  useEffect(() => {
    setChoice(null);
  }, [lessonId]);

  const isAnswered = choice !== null;
  const isCorrect = choice === quiz.correctIndex;

  const handleSelect = (idx: number) => {
    setChoice(idx);
    setAnimKey((k) => k + 1);
    onResult?.(idx === quiz.correctIndex);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-slate-100 leading-snug">
          {quiz.question}
        </p>
        {isAnswered && (
          <button
            type="button"
            onClick={() => setChoice(null)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Ещё раз</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2.5">
        {quiz.options.map((opt, idx) => {
          const isPicked = choice === idx;
          const isRightOption = idx === quiz.correctIndex;

          let stateClass =
            'border-slate-200 dark:border-white/[0.08] bg-white/70 dark:bg-slate-900/50 text-slate-800 dark:text-slate-200 hover:border-cyan-500/45 hover:bg-cyan-500/[0.04]';
          let animClass = '';

          if (isAnswered) {
            if (isRightOption) {
              stateClass =
                'border-emerald-500/60 bg-emerald-500/[0.11] text-emerald-950 dark:text-emerald-100 shadow-[0_0_24px_-8px_rgba(16,185,129,0.5)]';
              if (isPicked) animClass = 'animate-ng-pop';
            } else if (isPicked) {
              stateClass =
                'border-amber-500/60 bg-amber-500/[0.12] text-amber-950 dark:text-amber-100';
              animClass = 'animate-ng-shake';
            } else {
              stateClass =
                'border-slate-200/70 dark:border-white/[0.05] bg-slate-100/40 dark:bg-slate-950/30 text-slate-500 dark:text-slate-500';
            }
          }

          return (
            <button
              key={`${opt}-${isPicked ? animKey : 0}`}
              type="button"
              onClick={() => handleSelect(idx)}
              className={`w-full text-left px-4 py-3 text-xs sm:text-[13px] rounded-xl border transition-all duration-150 cursor-pointer flex items-center justify-between gap-3 ${stateClass} ${animClass}`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="font-mono text-[11px] font-semibold opacity-60 shrink-0 tabular-nums">
                  {String.fromCharCode(65 + idx)}
                </span>
                <span className="leading-snug">{opt}</span>
              </span>
              {isAnswered && isRightOption && (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              )}
              {isAnswered && isPicked && !isRightOption && (
                <XCircle className="w-4 h-4 text-amber-500 shrink-0" />
              )}
            </button>
          );
        })}
      </div>

      {isAnswered && (
        <div
          className={`animate-ng-fade-up p-4 rounded-xl border text-xs sm:text-[13px] leading-relaxed ${
            isCorrect
              ? 'border-emerald-500/30 bg-emerald-500/[0.07] text-emerald-950 dark:text-emerald-100'
              : 'border-amber-500/30 bg-amber-500/[0.07] text-amber-950 dark:text-amber-100'
          }`}
        >
          <strong className="font-semibold mr-1.5">
            {isCorrect ? 'Верно.' : 'Не совсем.'}
          </strong>
          {quiz.explanation}
        </div>
      )}
    </div>
  );
}
