import { useEffect, useState } from 'react';
import { Pause, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import type { CybersecVariant } from '../data/cybersecLessons';

interface AnimStep {
  label: string;
  desc: string;
  activeNodes: number[];
  statusText: string;
}

const ANIM_CONFIG: Record<
  CybersecVariant,
  { title: string; nodes: string[]; steps: AnimStep[] }
> = {
  basics: {
    title: 'Эшелонированная оборона (Defense in Depth)',
    nodes: ['Входящий запрос', 'Firewall (UFW)', 'SSH-ключ / MFA', 'Права (rwx)', 'Логи / Алерт'],
    steps: [
      {
        label: '1. Входящий пакет',
        desc: 'Любой запрос извне сначала воспринимается как недоверенный.',
        activeNodes: [0],
        statusText: 'Проверка источника',
      },
      {
        label: '2. Граница (UFW)',
        desc: 'Политика default deny отбрасывает всё, кроме нужных портов из доверенной подсети.',
        activeNodes: [0, 1],
        statusText: '22/TCP разрешён',
      },
      {
        label: '3. Аутентификация',
        desc: 'Вход по ed25519-ключу проверяет личность без риска подбора простого пароля.',
        activeNodes: [1, 2],
        statusText: 'Ключ подтверждён',
      },
      {
        label: '4. Минимум прав',
        desc: 'Сервис работает от отдельного пользователя и читает только свои файлы (chmod 600/750).',
        activeNodes: [2, 3],
        statusText: 'Нет прав root',
      },
      {
        label: '5. Наблюдаемость',
        desc: 'Событие фиксируется в journald/auth.log и при аномалии уходит уведомление.',
        activeNodes: [3, 4],
        statusText: 'Записано в аудит',
      },
    ],
  },
  attacks: {
    title: 'Цепочка: класс угрозы → точка остановки защитой',
    nodes: ['Разведка', 'Попытка входа', 'Ввод в форму', 'Сервер (права)', 'Реакция защиты'],
    steps: [
      {
        label: '1. Поиск портов',
        desc: 'Атакующий ищет забытые сервисы (OWASP A05). Закрытые порты и UFW резко сужают выбор.',
        activeNodes: [0],
        statusText: 'Слой: Hardening',
      },
      {
        label: '2. Перебор паролей',
        desc: 'На этапе Credential Access (TA0006) ботов останавливают SSH-ключи, MFA и Fail2ban.',
        activeNodes: [1, 4],
        statusText: 'Блок IP в Fail2ban',
      },
      {
        label: '3. Подстановка в ввод',
        desc: 'Попытка SQLi/XSS (OWASP A03) обезвреживается параметризованным запросом и экранированием.',
        activeNodes: [2, 4],
        statusText: 'Ввод = обычный текст',
      },
      {
        label: '4. Запрос чужих данных',
        desc: 'Проверка ролей на сервере отсекает нарушение доступа (OWASP A01).',
        activeNodes: [3, 4],
        statusText: 'HTTP 403 Forbidden',
      },
    ],
  },
  analysis: {
    title: 'Конвейер Blue Team: от пакета до разбора',
    nodes: ['Трафик / Событие', 'Лог / .pcap', 'Фильтр (grep/tshark)', 'Триаж риска', 'Отчёт / Блок'],
    steps: [
      {
        label: '1. Событие в сети',
        desc: 'Попытка входа SSH или DNS-запрос проходит через интерфейс хоста.',
        activeNodes: [0],
        statusText: 'Источник зафиксирован',
      },
      {
        label: '2. Сбор доказательств',
        desc: 'Журнал пишется в auth.log/journald, а пакеты (при отладке) — в .pcap с лимитом -c.',
        activeNodes: [0, 1],
        statusText: 'Время в UTC (NTP)',
      },
      {
        label: '3. Фильтрация шума',
        desc: 'grep, awk и tshark -Y убирают тысячи обычных строк, оставляя аномалии.',
        activeNodes: [1, 2],
        statusText: 'Топ IP по ошибкам',
      },
      {
        label: '4. Оценка риска',
        desc: 'Аналитик сверяет: были ли ошибки входа, за которыми последовал Accepted?',
        activeNodes: [2, 3],
        statusText: 'Проверка корреляции',
      },
      {
        label: '5. Реагирование',
        desc: 'Фиксация выводов в отчёте, блокировка источника и обновление правил защиты.',
        activeNodes: [3, 4],
        statusText: 'Инцидент закрыт',
      },
    ],
  },
};

export function CybersecAnimation({ variant }: { variant: CybersecVariant }) {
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
          <ShieldCheck className="w-4 h-4 text-sky-700 dark:text-sky-400" />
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

      {/* Node Chain */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
        {config.nodes.map((node, idx) => {
          const active = current.activeNodes.includes(idx);
          return (
            <div
              key={node}
              className={`relative p-3.5 rounded-xl border text-center transition-all duration-300 ${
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

      {/* Active Step Explanation */}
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

      {/* Stepper buttons */}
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
