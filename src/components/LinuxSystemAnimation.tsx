import { useEffect, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';

interface LinuxFlowStep {
  step: number;
  title: string;
  summary: string;
  activeStage: number; // 0..4
  commandLine: string;
  outputLine: string;
  securityNote: string;
}

const STAGES = [
  { id: 'client', title: 'SSH-клиент', sub: 'id_ed25519' },
  { id: 'perm', title: 'sshd и права', sub: '700 / 600' },
  { id: 'systemd', title: 'systemd', sub: 'netguard.service' },
  { id: 'ports', title: 'Сокет и процесс', sub: 'ss -tulpn' },
  { id: 'journal', title: 'journald', sub: 'journalctl -u' },
];

const STEPS: LinuxFlowStep[] = [
  {
    step: 1,
    title: 'Клиент инициирует SSH-подключение по ключу',
    summary:
      'Вместо отправки пароля клиент доказывает владение приватным ключом id_ed25519 (он никогда не покидает ваш компьютер).',
    activeStage: 0,
    commandLine: 'ssh netadmin@192.168.10.20',
    outputLine: 'Offering public key: ~/.ssh/id_ed25519 ED25519',
    securityNote: 'Приватный ключ хранится только на клиенте; на сервер копируется только .pub.',
  },
  {
    step: 2,
    title: 'Проверка прав на ~/.ssh и authorized_keys',
    summary:
      'Демон sshd сверяет публичный ключ и строго проверяет права файлов: если папка ~/.ssh доступна чужим на запись, вход будет отклонён.',
    activeStage: 1,
    commandLine: 'ls -ld ~/.ssh && ls -l ~/.ssh/authorized_keys',
    outputLine: 'drwx------ 700 ~/.ssh | -rw------- 600 authorized_keys',
    securityNote: 'Если права шире 700/600, sshd игнорирует файл ключа ради защиты от подмены.',
  },
  {
    step: 3,
    title: 'Управление службой через systemd',
    summary:
      'После входа администратор проверяет статус сервиса, перезагружает конфигурацию или включает автозапуск при старте ОС.',
    activeStage: 2,
    commandLine: 'sudo systemctl status netguard --no-pager',
    outputLine: 'Active: active (running) · User=netguard · ProtectSystem=strict',
    securityNote: 'Служба работает от отдельного пользователя без прав root (least privilege).',
  },
  {
    step: 4,
    title: 'Проверка процесса и слушающего порта',
    summary:
      'С помощью ss -tulpn админ убеждается, что служба слушает именно 127.0.0.1:8765, а не открыта всему интернету на 0.0.0.0.',
    activeStage: 3,
    commandLine: 'ss -tulpn | grep 8765',
    outputLine: 'tcp LISTEN 127.0.0.1:8765 users:(("python3",pid=1422))',
    securityNote: 'Лишние слушающие порты на 0.0.0.0 — частая причина взломов серверов.',
  },
  {
    step: 5,
    title: 'Анализ событий и ошибок в journald',
    summary:
      'Любой запуск, вход по SSH и ошибка приложения фиксируются в системном журнале — всё читается одной командой journalctl.',
    activeStage: 4,
    commandLine: 'sudo journalctl -u netguard -n 10 --no-pager',
    outputLine: 'Dec 23 10:15:02 lab-srv netguard[1422]: Сканирование завершено: 4 устройства',
    securityNote: 'Регулярная проверка логов помогает заметить подбор паролей и падения служб.',
  },
];

const SPEEDS = [
  { label: '0.5×', ms: 3400 },
  { label: '1×', ms: 2100 },
  { label: '1.5×', ms: 1400 },
  { label: '2×', ms: 950 },
];

export function LinuxSystemAnimation() {
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(2100);

  const current = STEPS[stepIdx];

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev + 1 >= STEPS.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, speedMs);
    return () => window.clearInterval(timer);
  }, [playing, speedMs]);

  const handlePlayPause = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (stepIdx >= STEPS.length - 1) setStepIdx(0);
    setPlaying(true);
  };

  return (
    <div className="rounded-2xl border border-warm-200 dark:border-warm-800 bg-white dark:bg-warm-900 overflow-hidden">
      {/* Controls */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-warm-200 dark:border-warm-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePlayPause}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-flame-700 hover:bg-flame-800 dark:bg-flame-500 dark:text-warm-950 dark:hover:bg-flame-400 text-white cursor-pointer"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? 'Пауза' : 'Старт'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx((i) => Math.max(0, i - 1));
            }}
            disabled={stepIdx === 0}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-warm-300 dark:border-warm-700 text-warm-700 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-warm-800 disabled:opacity-40 cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
            <span>Шаг назад</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx((i) => Math.min(STEPS.length - 1, i + 1));
            }}
            disabled={stepIdx === STEPS.length - 1}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-warm-300 dark:border-warm-700 text-warm-700 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-warm-800 disabled:opacity-40 cursor-pointer"
          >
            <span>Шаг вперёд</span>
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx(0);
            }}
            aria-label="Сбросить"
            className="p-1.5 rounded-lg border border-warm-300 dark:border-warm-700 text-warm-600 dark:text-warm-300 hover:bg-warm-100 dark:hover:bg-warm-800 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-warm-500 dark:text-warm-400">Скорость:</span>
          <div className="inline-flex rounded-lg border border-warm-200 dark:border-warm-700 p-0.5 bg-warm-50 dark:bg-warm-950">
            {SPEEDS.map((sp) => (
              <button
                key={sp.label}
                type="button"
                onClick={() => setSpeedMs(sp.ms)}
                className={`px-2 py-1 text-[11px] font-mono rounded-md cursor-pointer ${
                  speedMs === sp.ms
                    ? 'bg-flame-700 text-white dark:bg-flame-500 dark:text-warm-950 font-semibold'
                    : 'text-warm-500 dark:text-warm-400'
                }`}
              >
                {sp.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SVG Pipeline */}
      <div className="bg-warm-950 px-3 sm:px-5 pt-5 pb-3 overflow-x-auto">
        <svg
          viewBox="0 0 900 185"
          className="w-full min-w-[660px] h-auto block select-none"
          role="img"
          aria-label="Анимация цепочки администрирования Linux: SSH, права, systemd, порты и логи"
        >
          {/* Connector track */}
          <line x1="95" y1="98" x2="805" y2="98" stroke="var(--ng-line)" strokeWidth="3" />
          <line
            x1="95"
            y1="98"
            x2={95 + current.activeStage * 177.5}
            y2="98"
            stroke="var(--ng-accent)"
            strokeWidth="3.5"
            style={{ transition: 'all 520ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />

          {/* Stage boxes */}
          {STAGES.map((stage, idx) => {
            const cx = 95 + idx * 177.5;
            const active = idx === current.activeStage;
            const done = idx < current.activeStage;
            return (
              <g key={stage.id}>
                <rect
                  x={cx - 66}
                  y="62"
                  width="132"
                  height="72"
                  rx="12"
                  fill="var(--ng-console-raised)"
                  stroke={active ? 'var(--ng-accent)' : done ? 'var(--ng-success)' : 'var(--ng-line)'}
                  strokeWidth={active ? 2.5 : 1.5}
                />
                <text x={cx} y="92" fill="var(--ng-console-text)" fontSize="13" fontWeight="700" textAnchor="middle" fontFamily="Manrope, sans-serif">
                  {stage.title}
                </text>
                <text x={cx} y="113" fill={active ? 'var(--ng-flame-light)' : 'var(--ng-console-muted)'} fontSize="10.5" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
                  {stage.sub}
                </text>
              </g>
            );
          })}

          {/* Animated marker */}
          <g
            style={{
              transform: `translate(${95 + current.activeStage * 177.5}px, 34px)`,
              transition: 'transform 520ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <rect x="-28" y="-12" width="56" height="22" rx="6" fill="var(--ng-accent-ink)" stroke="var(--ng-console-text)" strokeWidth="1" />
            <text x="0" y="3" fill="#fff" fontSize="10" fontWeight="700" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
              ШАГ {current.step}
            </text>
          </g>
        </svg>
      </div>

      {/* Step selector */}
      <div className="px-4 sm:px-5 py-3 border-t border-b border-warm-200 dark:border-warm-800 bg-warm-50 dark:bg-warm-950/60 flex flex-wrap gap-1.5">
        {STEPS.map((s, idx) => (
          <button
            key={s.step}
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx(idx);
            }}
            className={`px-2.5 py-1 text-xs font-mono rounded-md cursor-pointer tabular-nums ${
              idx === stepIdx
                ? 'bg-flame-700 text-white dark:bg-flame-500 dark:text-warm-950 font-semibold'
                : 'text-warm-600 dark:text-warm-400 hover:bg-warm-200 dark:hover:bg-warm-800'
            }`}
          >
            Шаг {s.step}
          </button>
        ))}
      </div>

      {/* Explanation + terminal */}
      <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-2">
          <div className="text-xs font-mono font-semibold text-flame-700 dark:text-flame-400 tabular-nums">
            Шаг {current.step} из {STEPS.length}
          </div>
          <h3 className="font-display text-lg font-bold text-warm-900 dark:text-warm-100">
            {current.title}
          </h3>
          <p className="text-sm text-warm-700 dark:text-warm-300 leading-relaxed">
            {current.summary}
          </p>
        </div>

        <div className="lg:col-span-7 space-y-2.5">
          <div className="p-4 rounded-lg bg-warm-950 border border-warm-800 font-mono text-xs space-y-2 overflow-x-auto">
            <div className="text-flame-300">$ {current.commandLine}</div>
            <div className="text-emerald-300">{current.outputLine}</div>
          </div>
          <p className="text-xs text-flame-700 dark:text-flame-400">
            Безопасность: {current.securityNote}
          </p>
        </div>
      </div>
    </div>
  );
}
