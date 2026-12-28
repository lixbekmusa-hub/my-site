import { useMotionDisabled } from './PortalMotion';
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
          <ShieldCheck className="w-4 h-4 text-flame-700 dark:text-flame-400" />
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

      {/* Node Chain */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
        {config.nodes.map((node, idx) => {
          const active = current.activeNodes.includes(idx);
          return (
            <div
              key={node}
              className={`relative p-3.5 rounded-xl border text-center transition-all duration-300 ${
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

      {/* Active Step Explanation */}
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
