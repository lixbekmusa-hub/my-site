import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  RotateCcw,
} from 'lucide-react';
import { CYBERSEC_LESSONS, type CybersecVariant } from '../data/cybersecLessons';
import { CybersecAnimation } from './CybersecAnimation';

interface CybersecLessonViewProps {
  variant: CybersecVariant;
  completed: boolean;
  onToggleCompleted: () => void;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 cursor-pointer shrink-0"
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-emerald-400" />
      ) : (
        <Copy className="w-3.5 h-3.5" />
      )}
      <span>{copied ? 'Скопировано' : 'Копировать'}</span>
    </button>
  );
}

export function CybersecLessonView({
  variant,
  completed,
  onToggleCompleted,
}: CybersecLessonViewProps) {
  const lesson = CYBERSEC_LESSONS[variant];
  const [showSolution, setShowSolution] = useState(false);
  const [answers, setAnswers] = useState<Record<number, number>>({});

  useEffect(() => {
    setShowSolution(false);
    setAnswers({});
  }, [variant]);

  const answeredCount = Object.keys(answers).length;
  const correctCount = lesson.quiz.reduce(
    (sum, q) => (answers[q.id] === q.correctIndex ? sum + 1 : sum),
    0
  );

  return (
    <article className="space-y-12">
      {/* Lesson Header */}
      <header className="p-6 sm:p-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-start justify-between gap-5">
        <div className="space-y-2.5 max-w-[72ch]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono text-sky-700 dark:text-sky-400 font-semibold">
              Урок {lesson.meta.number}
            </span>
            <span aria-hidden="true">·</span>
            <span>{lesson.meta.category}</span>
            <span aria-hidden="true">·</span>
            <span>{lesson.meta.level}</span>
            <span aria-hidden="true">·</span>
            <span>{lesson.meta.duration}</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
            {lesson.meta.title}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {lesson.meta.summary}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleCompleted}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            completed
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/60 dark:border-emerald-700 dark:text-emerald-300'
              : 'bg-sky-700 border-sky-700 text-white hover:bg-sky-800 dark:bg-sky-500 dark:border-sky-500 dark:text-slate-950 dark:hover:bg-sky-400'
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>{completed ? 'Урок пройден' : 'Отметить пройденным'}</span>
        </button>
      </header>

      {/* Lab-only safety notice */}
      <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 flex items-start gap-3 text-sm text-amber-900 dark:text-amber-200">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <span>{lesson.safetyBanner}</span>
      </div>

      {/* 1. Plain Explanation + Concepts */}
      <section className="space-y-5">
        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
          1. Что это и зачем — простыми словами
        </h3>
        <div className="space-y-3 text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-[78ch]">
          {lesson.plainIntro.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>

        <div className="p-5 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/60 space-y-1.5">
          <div className="text-xs font-semibold text-sky-800 dark:text-sky-300">
            {lesson.analogyTitle}
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {lesson.analogyText}
          </p>
        </div>

        <div className="space-y-3 pt-1">
          <h4 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            {lesson.conceptsTitle}
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {lesson.concepts.map((c) => (
              <div
                key={c.title}
                className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <div>
                  <div className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    {c.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {c.subtitle}
                  </div>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {c.body}
                </p>
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-emerald-700 dark:text-emerald-400">
                  <strong>Защита:</strong> {c.defense}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Animated Diagram */}
      <section className="space-y-4">
        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
          2. Интерактивная схема
        </h3>
        <CybersecAnimation variant={variant} />
      </section>

      {/* 3. Defensive Practice Commands */}
      <section className="space-y-4">
        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
          3. Практика и команды (для своего стенда)
        </h3>
        <div className="space-y-4">
          {lesson.commands.map((cmd) => (
            <div
              key={cmd.id}
              className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {cmd.title}
                </h4>
                <CopyButton text={cmd.command} />
              </div>

              <div className="p-5 space-y-4">
                <pre className="p-4 rounded-lg bg-slate-950 text-sky-200 font-mono text-xs overflow-x-auto leading-relaxed">
                  <code>{cmd.command}</code>
                </pre>

                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {cmd.whatItDoes}
                </p>

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Ожидаемый результат
                  </div>
                  <pre className="p-3.5 rounded-lg bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-300 font-mono text-xs overflow-x-auto leading-relaxed">
                    <code>{cmd.expectedOutput}</code>
                  </pre>
                </div>

                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  <strong>Совет:</strong> {cmd.tip}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Common Mistakes */}
      <section className="space-y-4">
        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
          4. Типичные ошибки и как их найти
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {lesson.mistakes.map((m) => (
            <div
              key={m.id}
              className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs"
            >
              <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {m.symptom}
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                <strong className="text-slate-800 dark:text-slate-200">Причина:</strong>{' '}
                {m.cause}
              </p>
              <p className="text-slate-600 dark:text-slate-400">
                <strong className="text-slate-800 dark:text-slate-200">Как найти:</strong>{' '}
                {m.howToFind}
              </p>
              <p className="text-emerald-700 dark:text-emerald-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                <strong>Исправление:</strong> {m.fix}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Lab Task with Hidden Solution */}
      <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="space-y-1.5">
          <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            5. {lesson.lab.title}
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {lesson.lab.scenario}
          </p>
        </div>

        <ol className="list-decimal list-inside space-y-2 text-sm text-slate-700 dark:text-slate-200">
          {lesson.lab.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>

        <div className="pt-2 space-y-3">
          <button
            type="button"
            onClick={() => setShowSolution((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {showSolution ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            <span>{showSolution ? 'Скрыть решение' : 'Показать решение'}</span>
          </button>

          {showSolution && (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-300">
                  {lesson.lab.solutionTitle}
                </span>
                <CopyButton text={lesson.lab.solutionCommands} />
              </div>
              <pre className="text-xs font-mono text-emerald-300 overflow-x-auto leading-relaxed">
                <code>{lesson.lab.solutionCommands}</code>
              </pre>
              <p className="text-xs text-slate-400">{lesson.lab.solutionNotes}</p>
            </div>
          )}
        </div>
      </section>

      {/* 6. Quiz */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              6. Проверка знаний
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Отвечено: {answeredCount} / {lesson.quiz.length}
              {answeredCount > 0 ? ` · Верно: ${correctCount}` : ''}
            </p>
          </div>
          {answeredCount > 0 && (
            <button
              type="button"
              onClick={() => setAnswers({})}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Пройти заново</span>
            </button>
          )}
        </div>

        <div className="space-y-4">
          {lesson.quiz.map((q) => {
            const chosen = answers[q.id];
            const isAnswered = chosen !== undefined;
            const isCorrect = chosen === q.correctIndex;
            return (
              <div
                key={q.id}
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {q.id}. {q.question}
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {q.options.map((opt, idx) => {
                    const selected = chosen === idx;
                    const rightOpt = idx === q.correctIndex;
                    let cls =
                      'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:border-slate-400';
                    if (isAnswered) {
                      if (rightOpt) {
                        cls =
                          'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200';
                      } else if (selected) {
                        cls =
                          'border-red-500 bg-red-50 dark:bg-red-950/50 text-red-900 dark:text-red-200';
                      }
                    }
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: idx }))}
                        className={`text-left px-3.5 py-2.5 text-xs rounded-lg border transition-colors cursor-pointer ${cls}`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
                {isAnswered && (
                  <p
                    className={`text-xs leading-relaxed ${
                      isCorrect
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {isCorrect ? 'Верно. ' : 'Не совсем. '}
                    {q.explanation}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 7. Sources */}
      <section className="p-5 rounded-xl bg-slate-100/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
        <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
          Справочники и проверка фактов
        </h3>
        <div className="space-y-2">
          {lesson.sources.map((src) => (
            <div
              key={src.url}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
            >
              <a
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
              >
                <span>{src.title}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
              <span className="text-slate-500 dark:text-slate-400">{src.status}</span>
            </div>
          ))}
        </div>
      </section>
    </article>
  );
}
