import { useMotionDisabled } from './PortalMotion';
import { useEffect, useState } from 'react';
import { Code2, Pause, Play, RotateCcw } from 'lucide-react';
import type { CodeVariant } from '../data/codeLessons';

interface AnimStep {
  label: string;
  desc: string;
  activeNodes: number[];
  statusText: string;
}

const ANIM_CONFIG: Record<
  CodeVariant,
  { title: string; nodes: string[]; steps: AnimStep[] }
> = {
  python: {
    title: 'Конвейер Python-скрипта для сети',
    nodes: ['.venv (изоляция)', 'devices.json', 'ipaddress (проверка)', 'Логика (socket)', 'Отчёт / JSON'],
    steps: [
      {
        label: '1. Изоляция среды',
        desc: 'Активация .venv гарантирует, что проект использует свои версии пакетов.',
        activeNodes: [0],
        statusText: 'source .venv/bin/activate',
      },
      {
        label: '2. Чтение инвентаря',
        desc: 'pathlib + json загружают список устройств отдельно от исходного кода.',
        activeNodes: [0, 1],
        statusText: 'UTF-8 OK',
      },
      {
        label: '3. Валидация подсетей',
        desc: 'Модуль ipaddress проверяет, что цели находятся в разрешённой частной сети.',
        activeNodes: [1, 2],
        statusText: 'is_private == True',
      },
      {
        label: '4. Действие с таймаутом',
        desc: 'Сетевая проверка с явным timeout=1.0 не зависает на выключенном хосте.',
        activeNodes: [2, 3],
        statusText: 'connect_ex == 0',
      },
      {
        label: '5. Вывод результата',
        desc: 'Итог сохраняется в аккуратный файл отчёта или отправляется в уведомление.',
        activeNodes: [3, 4],
        statusText: 'Готово',
      },
    ],
  },
  netmiko: {
    title: 'Цикл безопасного SSH-опроса через netmiko',
    nodes: ['env / getpass', 'inventory.json', 'ConnectHandler', 'show / export', 'backups/*.rsc'],
    steps: [
      {
        label: '1. Секреты вне кода',
        desc: 'Логин и пароль берутся из getpass() или переменных окружения, не из Git.',
        activeNodes: [0],
        statusText: 'Без хардкода',
      },
      {
        label: '2. Выбор драйвера',
        desc: 'inventory.json задаёт host и точный device_type (cisco_ios / mikrotik_routeros).',
        activeNodes: [0, 1],
        statusText: 'device_type проверен',
      },
      {
        label: '3. SSH-сессия (with)',
        desc: 'ConnectHandler открывает SSH и гарантированно закрывает линию по выходу из with.',
        activeNodes: [1, 2],
        statusText: 'Prompt получен',
      },
      {
        label: '4. Команда чтения',
        desc: 'send_command() аккуратно собирает весь многостраничный вывод без --More--.',
        activeNodes: [2, 3],
        statusText: 'Read-only OK',
      },
      {
        label: '5. Резервная копия',
        desc: 'Файл конфигурации сохраняется с текущей датой; ошибки таймаута перехватываются.',
        activeNodes: [3, 4],
        statusText: 'Сохранено на диск',
      },
    ],
  },
  go: {
    title: 'Путь DevOps-утилиты на Go',
    nodes: ['go mod init', 'main.go + flag', 'net.DialTimeout', 'go build', '1 бинарник'],
    steps: [
      {
        label: '1. Инициализация модуля',
        desc: 'go mod init создаёт go.mod для фиксации версии Go и зависимостей.',
        activeNodes: [0],
        statusText: 'go.mod создан',
      },
      {
        label: '2. Флаги CLI',
        desc: 'Пакет flag автоматически парсит -host, -port и -timeout с подсказкой --help.',
        activeNodes: [0, 1],
        statusText: 'Аргументы готовы',
      },
      {
        label: '3. Сетевой вызов + err',
        desc: 'Явная проверка if err != nil гарантирует, что сбой сети не пройдёт незамеченным.',
        activeNodes: [1, 2],
        statusText: 'defer conn.Close()',
      },
      {
        label: '4. Компиляция',
        desc: 'go build проверяет типы и неиспользуемые импорты до запуска на сервере.',
        activeNodes: [2, 3],
        statusText: 'Типы проверены',
      },
      {
        label: '5. Запуск без зависимостей',
        desc: 'Один файл portprobe работает на целевом сервере без Python, venv и pip.',
        activeNodes: [3, 4],
        statusText: '2–3 MB бинарник',
      },
    ],
  },
};

export function CodeAnimation({ variant }: { variant: CodeVariant }) {
  const config = ANIM_CONFIG[variant];
  const [stepIdx, setStepIdx] = useState(0);
  const stopped = useMotionDisabled();
  const [playing, setPlaying] = useState(!stopped);

  useEffect(() => {
    if (stopped) setPlaying(false);
  }, [stopped]);

  useEffect(() => {
    setStepIdx(0);
  }, [variant]);

  useEffect(() => {
    if (!playing) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % config.steps.length);
    }, 2600);
    return () => window.clearInterval(id);
  }, [playing, config.steps.length]);

  const current = config.steps[stepIdx] ?? config.steps[0];

  return (
    <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-warm-900 border border-warm-200 dark:border-warm-800 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Code2 className="w-4 h-4 text-flame-700 dark:text-flame-400" />
          <h4 className="font-display text-sm font-bold text-warm-900 dark:text-warm-100">
            {config.title}
          </h4>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-warm-300 dark:border-warm-700 bg-warm-50 dark:bg-warm-950 text-warm-800 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-warm-800 cursor-pointer"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? 'Пауза' : 'Старт'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx(0);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-warm-300 dark:border-warm-700 bg-warm-50 dark:bg-warm-950 text-warm-600 dark:text-warm-400 hover:text-warm-900 dark:hover:text-warm-100 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Сброс</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
        {config.nodes.map((node, idx) => {
          const active = current.activeNodes.includes(idx);
          return (
            <div
              key={node}
              className={`p-3.5 rounded-xl border text-center transition-all duration-300 ${
                active
                  ? 'bg-flame-50 border-flame-600 text-flame-900 dark:bg-flame-950/60 dark:border-flame-400 dark:text-flame-100 scale-[1.02]'
                  : 'bg-warm-50 border-warm-200 text-warm-500 dark:bg-warm-950/60 dark:border-warm-800 dark:text-warm-400'
              }`}
            >
              <div className="font-mono text-[11px] opacity-65 tabular-nums">
                0{idx + 1}
              </div>
              <div className="mt-1 text-xs font-semibold leading-snug">{node}</div>
            </div>
          );
        })}
      </div>

      <div className="p-4 rounded-xl bg-warm-50 dark:bg-warm-950 border border-warm-200 dark:border-warm-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-flame-700 dark:text-flame-400">
            {current.label}
          </div>
          <p className="text-sm text-warm-700 dark:text-warm-300">{current.desc}</p>
        </div>
        <div className="font-mono text-xs text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
          {current.statusText}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {config.steps.map((s, idx) => (
          <button
            key={s.label}
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx(idx);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              stepIdx === idx
                ? 'bg-flame-700 text-white border-flame-700 dark:bg-flame-500 dark:text-warm-950 dark:border-flame-500'
                : 'bg-white text-warm-600 border-warm-200 hover:border-warm-400 dark:bg-warm-900 dark:text-warm-300 dark:border-warm-800'
            }`}
          >
            Шаг {idx + 1}
          </button>
        ))}
      </div>
    </div>
  );
}
