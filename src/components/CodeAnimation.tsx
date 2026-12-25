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
  const [playing, setPlaying] = useState(true);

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
    <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Code2 className="w-4 h-4 text-sky-700 dark:text-sky-400" />
          <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            {config.title}
          </h4>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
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
                  ? 'bg-sky-50 border-sky-600 text-sky-900 dark:bg-sky-950/60 dark:border-sky-400 dark:text-sky-100 scale-[1.02]'
                  : 'bg-slate-50 border-slate-200 text-slate-500 dark:bg-slate-950/60 dark:border-slate-800 dark:text-slate-400'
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

      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-sky-700 dark:text-sky-400">
            {current.label}
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-300">{current.desc}</p>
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
                ? 'bg-sky-700 text-white border-sky-700 dark:bg-sky-500 dark:text-slate-950 dark:border-sky-500'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800'
            }`}
          >
            Шаг {idx + 1}
          </button>
        ))}
      </div>
    </div>
  );
}
