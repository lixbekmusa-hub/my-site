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
  PACKET_TRACER_LAB,
  ROUTER_COMMANDS,
  ROUTER_LESSON_META,
  ROUTER_MISTAKES,
  ROUTER_QUIZ,
  ROUTER_SOURCES,
} from '../data/routerLesson';
import { RouterPacketAnimation } from './RouterPacketAnimation';

interface RouterLessonViewProps {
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

export function RouterLessonView({
  completed,
  onToggleCompleted,
}: RouterLessonViewProps) {
  const [platform, setPlatform] = useState<'cisco' | 'mikrotik'>('cisco');
  const [showSolution, setShowSolution] = useState(false);
  const [answers, setAnswers] = useState<Record<number, number>>({});

  const visibleCommands = ROUTER_COMMANDS.filter((c) => c.platform === platform);

  const answeredCount = Object.keys(answers).length;
  const correctCount = ROUTER_QUIZ.reduce(
    (sum, q) => (answers[q.id] === q.correctIndex ? sum + 1 : sum),
    0
  );

  const handleAnswer = (questionId: number, optionIndex: number) => {
    if (answers[questionId] !== undefined) return;
    setAnswers((prev) => ({ ...prev, [questionId]: optionIndex }));
  };

  return (
    <article className="space-y-12">
      {/* Lesson Title Header */}
      <header className="p-6 sm:p-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-start justify-between gap-5">
        <div className="space-y-2.5 max-w-[72ch]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono text-sky-700 dark:text-sky-400 font-semibold">Урок 01</span>
            <span aria-hidden="true">·</span>
            <span>{ROUTER_LESSON_META.category}</span>
            <span aria-hidden="true">·</span>
            <span>{ROUTER_LESSON_META.level}</span>
            <span aria-hidden="true">·</span>
            <span>{ROUTER_LESSON_META.duration}</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
            {ROUTER_LESSON_META.title}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {ROUTER_LESSON_META.summary}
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

      {/* 1. Что это и зачем */}
      <section className="space-y-4">
        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
          1. Что это и зачем — простыми словами
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <p>
              <strong>Роутер (маршрутизатор)</strong> — это устройство, которое соединяет{' '}
              <strong>разные IP-сети</strong> и решает, через какой порт отправить каждый пришедший пакет.
              Внутри одной комнаты (одной подсети) компьютеры общаются напрямую через свитч. Как только нужно
              дотянуться до другой подсети (например, офисного сервера или интернета), пакет идёт к роутеру.
            </p>
            <p>
              <strong>Пример из жизни:</strong> представь письмо. На самом письме написаны{' '}
              <em>город и квартира</em> отправителя и получателя — это <strong>IP-адреса</strong>, они не меняются
              по дороге. А вот <em>почтовый грузовик</em> (конверт от отделения до отделения) на каждом
              сортировочном центре новый — это <strong>MAC-адреса</strong> канального уровня. Роутер как раз
              работает таким сортировочным центром: читает адрес назначения, смотрит в свою карту
              (<strong>таблицу маршрутизации</strong>), уменьшает счётчик переходов (<strong>TTL</strong>) и
              кладёт письмо в новый грузовик до следующего участка пути.
            </p>
          </div>

          <div className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-sm">
            <div className="font-display font-semibold text-slate-900 dark:text-slate-100">
              Главное отличие свитча от роутера
            </div>
            <ul className="space-y-2.5 text-slate-600 dark:text-slate-300 text-xs leading-relaxed">
              <li>
                <strong className="text-slate-900 dark:text-slate-100">Свитч (L2):</strong> работает
                внутри одной подсети. Читает только MAC-адреса и не трогает IP.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-slate-100">Роутер (L3):</strong> стоит на
                границе разных подсетей. Читает Dst IP, ищет строку в таблице маршрутизации, снижает TTL
                на 1 и переписывает MAC-адреса.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-slate-100">Важно (без NAT):</strong> обычный
                роутер <strong>не меняет</strong> Src IP и Dst IP — иначе получатель не поймёт, кому отвечать.
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* 2. Анимированная схема */}
      <section className="space-y-4">
        <div>
          <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            2. Анимированная схема: путь пакета от PC1 к серверу
          </h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Нажимайте «Старт» или листайте по шагам, чтобы увидеть, на каком этапе меняются MAC-адреса,
            снижается TTL и какая строка таблицы маршрутизации срабатывает.
          </p>
        </div>
        <RouterPacketAnimation />
      </section>

      {/* 3. Практика: Cisco IOS и MikroTik RouterOS */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              3. Практика: команды Cisco IOS и MikroTik RouterOS
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Команды оставлены в оригинале (как в терминале), ниже — объяснение и ожидаемый вывод.
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => setPlatform('cisco')}
              className={`px-4 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                platform === 'cisco'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Cisco IOS
            </button>
            <button
              type="button"
              onClick={() => setPlatform('mikrotik')}
              className={`px-4 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                platform === 'mikrotik'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              MikroTik RouterOS
            </button>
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

              <div className="px-4 py-2.5 rounded-lg bg-slate-950 text-sky-300 font-mono text-sm overflow-x-auto">
                <code>{cmd.command}</code>
              </div>

              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {cmd.whatItDoes}
              </p>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Что должно получиться:
                </div>
                <pre className="p-4 rounded-lg bg-slate-950 text-slate-200 font-mono text-xs overflow-x-auto leading-relaxed">
                  <code>{cmd.expectedOutput}</code>
                </pre>
              </div>

              <p className="text-xs text-emerald-700 dark:text-emerald-400">
                Как читать: {cmd.tip}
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
          {ROUTER_MISTAKES.map((err) => (
            <div
              key={err.id}
              className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 text-sm"
            >
              <div className="flex items-start gap-2 font-display font-semibold text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{err.symptom}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <strong className="text-slate-900 dark:text-slate-100">Причина:</strong> {err.cause}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <strong className="text-slate-900 dark:text-slate-100">Как найти:</strong> {err.howToFind}
              </p>
              <p className="text-xs text-emerald-700 dark:text-emerald-400 leading-relaxed">
                <strong className="text-emerald-800 dark:text-emerald-300">Решение:</strong> {err.fix}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Задание для Packet Tracer со скрытым решением */}
      <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="space-y-1.5">
          <p className="text-xs font-mono font-medium text-sky-700 dark:text-sky-400">
            Практика в Cisco Packet Tracer
          </p>
          <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            5. Лабораторная: {PACKET_TRACER_LAB.title}
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {PACKET_TRACER_LAB.goal}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-sm">
          <div className="space-y-2">
            <h4 className="font-semibold text-slate-900 dark:text-slate-100">Схема подключения</h4>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 font-mono leading-relaxed">
              {PACKET_TRACER_LAB.topology.map((line) => (
                <li key={line}>• {line}</li>
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <h4 className="font-semibold text-slate-900 dark:text-slate-100">Что нужно сделать</h4>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {PACKET_TRACER_LAB.tasks.map((t) => (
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
            <span>{showSolution ? 'Скрыть решение' : 'Показать решение (Cisco IOS)'}</span>
          </button>

          {showSolution && (
            <div className="space-y-3">
              <div className="relative">
                <div className="absolute right-3 top-3">
                  <CopyButton text={PACKET_TRACER_LAB.solutionCisco} />
                </div>
                <pre className="p-4 pr-28 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed">
                  <code>{PACKET_TRACER_LAB.solutionCisco}</code>
                </pre>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Проверка: {PACKET_TRACER_LAB.verifyNote}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 6. Тест из 5 вопросов */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              6. Тест для самопроверки (5 вопросов)
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
              Отвечено: {answeredCount} / {ROUTER_QUIZ.length} · Правильно: {correctCount}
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
          {ROUTER_QUIZ.map((q) => {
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
                        onClick={() => handleAnswer(q.id, idx)}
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

      {/* Sources & honest status */}
      <footer className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          Источники и честный статус проверки
        </h3>
        <ul className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          {ROUTER_SOURCES.map((src) => (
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
