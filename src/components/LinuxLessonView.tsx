import { useState } from 'react';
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
import {
  LINUX_COMMANDS,
  LINUX_LAB,
  LINUX_LESSON_META,
  LINUX_MISTAKES,
  LINUX_QUIZ,
  LINUX_SOURCES,
} from '../data/linuxLesson';
import { LinuxSystemAnimation } from './LinuxSystemAnimation';

interface LinuxLessonViewProps {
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
      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
      <span>{copied ? 'Скопировано' : 'Копировать'}</span>
    </button>
  );
}

const SECTION_TABS = [
  { id: 'all', label: 'Все команды' },
  { id: 'files', label: 'Файлы и права' },
  { id: 'proc_net', label: 'Процессы и сеть' },
  { id: 'ssh_sys', label: 'SSH, службы и логи' },
  { id: 'bash', label: 'Bash-скрипт' },
] as const;

export function LinuxLessonView({
  completed,
  onToggleCompleted,
}: LinuxLessonViewProps) {
  const [cmdSection, setCmdSection] = useState<'all' | 'files' | 'proc_net' | 'ssh_sys' | 'bash'>('all');
  const [showSolution, setShowSolution] = useState(false);
  const [answers, setAnswers] = useState<Record<number, number>>({});

  const visibleCommands =
    cmdSection === 'all'
      ? LINUX_COMMANDS
      : LINUX_COMMANDS.filter((c) => c.section === cmdSection);

  const answeredCount = Object.keys(answers).length;
  const correctCount = LINUX_QUIZ.reduce(
    (sum, q) => (answers[q.id] === q.correctIndex ? sum + 1 : sum),
    0
  );

  return (
    <article className="space-y-12">
      <header className="p-6 sm:p-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-start justify-between gap-5">
        <div className="space-y-2.5 max-w-[72ch]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono text-sky-700 dark:text-sky-400 font-semibold">
              Урок {LINUX_LESSON_META.number}
            </span>
            <span aria-hidden="true">·</span>
            <span>{LINUX_LESSON_META.category}</span>
            <span aria-hidden="true">·</span>
            <span>{LINUX_LESSON_META.level}</span>
            <span aria-hidden="true">·</span>
            <span>{LINUX_LESSON_META.duration}</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
            {LINUX_LESSON_META.title}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {LINUX_LESSON_META.summary}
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

      {/* 1. Объяснение */}
      <section className="space-y-4">
        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
          1. Что это и зачем — простыми словами
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <p>
              Большинство серверов, сетевых сканеров и Docker/Kubernetes-узлов работают на{' '}
              <strong>Linux</strong> — чаще всего без графического рабочего стола, только через терминал.
              Уметь читать права файлов, находить занятые порты, заходить по SSH и смотреть логи — главный
              навык любого инженера.
            </p>
            <p>
              <strong>Пример из жизни:</strong> представь сервер как <em>диспетчерскую</em>.
              <strong> SSH-ключ</strong> — именной пропуск (вместо общего пароля на двери).
              <strong> Права файлов (rwx)</strong> — кому можно читать и менять папки с документами.
              <strong> systemd</strong> следит, чтобы важные программы работали и перезапускались после сбоя,
              а <strong>journalctl</strong> — журнал, куда записано каждое событие за день.
            </p>
          </div>
          <div className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs leading-relaxed">
            <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Цифры прав (шпаргалка)
            </div>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-300 font-mono">
              <li><strong className="text-slate-900 dark:text-slate-100">r = 4</strong> — чтение файла / список папки</li>
              <li><strong className="text-slate-900 dark:text-slate-100">w = 2</strong> — изменение / создание</li>
              <li><strong className="text-slate-900 dark:text-slate-100">x = 1</strong> — запуск скрипта / вход в папку</li>
              <li className="pt-1 border-t border-slate-200 dark:border-slate-800">
                <span className="text-emerald-700 dark:text-emerald-400">600</span> (.env, ssh key) · <span className="text-sky-700 dark:text-sky-400">700</span> (~/.ssh) · <span className="text-amber-600 dark:text-amber-400">750</span> (скрипты)
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* 2. Анимированная схема */}
      <section className="space-y-4">
        <div>
          <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            2. Анимированная схема: работа админа на Linux-сервере
          </h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Пройдите путь от входа по SSH-ключу до проверки открытых портов и чтения журнала journald.
          </p>
        </div>
        <LinuxSystemAnimation />
      </section>

      {/* 3. Команды */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              3. Практика: команды Linux и Bash
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Команды оставлены без перевода — удобно копировать и пробовать на своей VM.
            </p>
          </div>
          <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {SECTION_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setCmdSection(t.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                  cmdSection === t.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {visibleCommands.map((cmd) => (
            <div
              key={cmd.id}
              className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  {cmd.title}
                </h4>
                <CopyButton text={cmd.command} />
              </div>
              <pre className="px-4 py-3 rounded-lg bg-slate-950 text-sky-300 font-mono text-xs sm:text-[13px] overflow-x-auto leading-relaxed">
                <code>{cmd.command}</code>
              </pre>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {cmd.whatItDoes}
              </p>
              <pre className="p-4 rounded-lg bg-slate-950 text-slate-200 font-mono text-xs overflow-x-auto leading-relaxed">
                <code>{cmd.expectedOutput}</code>
              </pre>
              <p className="text-xs text-emerald-700 dark:text-emerald-400">
                Совет: {cmd.tip}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Типичные ошибки */}
      <section className="space-y-4">
        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
          4. Типичные ошибки и как их найти
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {LINUX_MISTAKES.map((err) => (
            <div
              key={err.id}
              className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 text-sm"
            >
              <div className="flex items-start gap-2 font-display font-semibold text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{err.symptom}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                <strong className="text-slate-900 dark:text-slate-100">Причина:</strong> {err.cause}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                <strong className="text-slate-900 dark:text-slate-100">Как найти:</strong> {err.howToFind}
              </p>
              <p className="text-xs text-emerald-700 dark:text-emerald-400">
                <strong className="text-emerald-800 dark:text-emerald-300">Решение:</strong> {err.fix}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Лабораторная со скрытым решением */}
      <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="space-y-1.5">
          <p className="text-xs font-mono font-medium text-sky-700 dark:text-sky-400">
            Практика на Ubuntu / Debian (VM или учебный сервер)
          </p>
          <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            5. Лабораторная: {LINUX_LAB.title}
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-300">{LINUX_LAB.goal}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-sm">
          <div className="space-y-2">
            <h4 className="font-semibold text-slate-900 dark:text-slate-100">Окружение</h4>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 font-mono leading-relaxed">
              {LINUX_LAB.topology.map((line) => (
                <li key={line}>• {line}</li>
              ))}
            </ul>
          </div>
          <div className="space-y-2">
            <h4 className="font-semibold text-slate-900 dark:text-slate-100">Задание</h4>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {LINUX_LAB.tasks.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <button
            type="button"
            onClick={() => setShowSolution((s) => !s)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {showSolution ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            <span>{showSolution ? 'Скрыть решение' : 'Показать решение (server_audit.sh)'}</span>
          </button>

          {showSolution && (
            <div className="space-y-3">
              <div className="relative">
                <div className="absolute right-3 top-3">
                  <CopyButton text={LINUX_LAB.solutionBash} />
                </div>
                <pre className="p-4 pr-28 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed">
                  <code>{LINUX_LAB.solutionBash}</code>
                </pre>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Проверка: {LINUX_LAB.verifyNote}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 6. Тест */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              6. Тест для самопроверки (5 вопросов)
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
              Отвечено: {answeredCount} / {LINUX_QUIZ.length} · Правильно: {correctCount}
            </p>
          </div>
          {answeredCount > 0 && (
            <button
              type="button"
              onClick={() => setAnswers({})}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Пройти заново</span>
            </button>
          )}
        </div>

        <div className="space-y-4">
          {LINUX_QUIZ.map((q) => {
            const chosen = answers[q.id];
            const isAnswered = chosen !== undefined;
            return (
              <div
                key={q.id}
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  <span className="font-mono text-sky-700 dark:text-sky-400 mr-2 tabular-nums">
                    {q.id}.
                  </span>
                  {q.question}
                </div>
                <div className="space-y-2">
                  {q.options.map((opt, idx) => {
                    const isCorrect = idx === q.correctIndex;
                    const isChosen = idx === chosen;
                    let cls =
                      'bg-slate-50 border-slate-200 text-slate-800 hover:border-sky-500 dark:bg-slate-950 dark:border-slate-800 dark:text-slate-200';
                    if (isAnswered && isCorrect) {
                      cls =
                        'bg-emerald-50 border-emerald-600 text-emerald-900 dark:bg-emerald-950/60 dark:border-emerald-500 dark:text-emerald-200';
                    } else if (isAnswered && isChosen && !isCorrect) {
                      cls =
                        'bg-red-50 border-red-600 text-red-900 dark:bg-red-950/60 dark:border-red-500 dark:text-red-200';
                    }
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          if (chosen !== undefined) return;
                          setAnswers((prev) => ({ ...prev, [q.id]: idx }));
                        }}
                        className={`w-full text-left px-4 py-3 rounded-lg border text-sm transition-colors cursor-pointer ${cls}`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
                {isAnswered && (
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed pt-1">
                    <strong className={chosen === q.correctIndex ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                      {chosen === q.correctIndex ? 'Верно! ' : 'Не совсем: '}
                    </strong>
                    {q.explanation}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Sources */}
      <footer className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          Источники
        </h3>
        <ul className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          {LINUX_SOURCES.map((src) => (
            <li key={src.url} className="py-2.5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <div className="space-y-0.5">
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                >
                  <span>{src.title}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <p className="text-slate-500 dark:text-slate-400">{src.status}</p>
              </div>
              <span className="font-mono text-slate-400 shrink-0">{src.domain}</span>
            </li>
          ))}
        </ul>
      </footer>
    </article>
  );
}
