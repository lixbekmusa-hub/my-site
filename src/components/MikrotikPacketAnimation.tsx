import { useEffect, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';

interface MtStep {
  step: number;
  title: string;
  summary: string;
  packetX: number;
  packetColor: string;
  packetLabel: string;
  activeWire: 'none' | 'lan' | 'wan';
  srcIp: string;
  dstIp: string;
  connState: string;
  actionText: string;
  activeRuleIdx: number;
  dropped?: boolean;
}

const RULES = [
  { chain: 'srcnat', rule: 'masquerade out-interface-list=WAN' },
  { chain: 'input', rule: 'accept established,related,untracked' },
  { chain: 'input', rule: 'drop in-interface-list=!LAN' },
  { chain: 'forward', rule: 'accept established,related,untracked' },
  { chain: 'forward', rule: 'drop new !dstnat in=WAN' },
];

const LAN_OUT_STEPS: MtStep[] = [
  {
    step: 1,
    title: 'ПК отправляет запрос к сайту (HTTPS)',
    summary:
      'Клиент в LAN (192.168.88.50), получивший адрес по DHCP, хочет открыть сайт 198.51.100.20:443 и отправляет пакет на свой шлюз bridge-lan (192.168.88.1).',
    packetX: 120,
    packetColor: '#0284c7',
    packetLabel: 'NEW',
    activeWire: 'lan',
    srcIp: '192.168.88.50:51234',
    dstIp: '198.51.100.20:443',
    connState: 'new (из LAN)',
    actionText: 'Идёт в forward → выход в WAN',
    activeRuleIdx: -1,
  },
  {
    step: 2,
    title: 'Connection Tracking записывает сессию',
    summary:
      'MikroTik запоминает пару адресов в таблице соединений (conntrack). Поскольку это новый пакет из LAN, firewall пропускает его дальше к этапу NAT.',
    packetX: 430,
    packetColor: '#0284c7',
    packetLabel: 'CONN',
    activeWire: 'none',
    srcIp: '192.168.88.50:51234',
    dstIp: '198.51.100.20:443',
    connState: 'new (сохранено в conntrack)',
    actionText: 'Передаётся в цепочку srcnat',
    activeRuleIdx: -1,
  },
  {
    step: 3,
    title: 'Срабатывает NAT masquerade на ether1',
    summary:
      'Правило srcnat заменяет частный Src IP (192.168.88.50) на внешний адрес порта ether1 (203.0.113.10). Без этого сайт не смог бы ответить в интернет.',
    packetX: 545,
    packetColor: '#d97706',
    packetLabel: 'NAT',
    activeWire: 'wan',
    srcIp: '203.0.113.10:51234 (подменён!)',
    dstIp: '198.51.100.20:443',
    connState: 'new (src-nat active)',
    actionText: 'Выход через ether1 в интернет',
    activeRuleIdx: 0,
  },
  {
    step: 4,
    title: 'Веб-сервер отвечает внешнему IP роутера',
    summary:
      'Сервер видит запрос от 203.0.113.10 и отправляет HTTPS-ответ обратно на внешний порт ether1.',
    packetX: 745,
    packetColor: '#059669',
    packetLabel: 'REPLY',
    activeWire: 'wan',
    srcIp: '198.51.100.20:443',
    dstIp: '203.0.113.10:51234',
    connState: 'established (ответ)',
    actionText: 'Входит на ether1 → проверка firewall',
    activeRuleIdx: -1,
  },
  {
    step: 5,
    title: 'Firewall пропускает ответ по established',
    summary:
      'Так как соединение уже есть в conntrack, срабатывает ПЕРВОЕ правило forward: accept established,related. Затем NAT возвращает Dst IP обратно на 192.168.88.50.',
    packetX: 430,
    packetColor: '#059669',
    packetLabel: 'ALLOW',
    activeWire: 'lan',
    srcIp: '198.51.100.20:443',
    dstIp: '192.168.88.50:51234 (восстановлен!)',
    connState: 'established',
    actionText: 'Разрешено правилом forward #3',
    activeRuleIdx: 3,
  },
  {
    step: 6,
    title: 'ПК успешно получает ответ от сайта',
    summary:
      'Пакет доставлен в локальную сеть на 192.168.88.50. Страница открывается, а все непрошеные подключения снаружи остаются закрытыми.',
    packetX: 120,
    packetColor: '#059669',
    packetLabel: 'OK',
    activeWire: 'none',
    srcIp: '198.51.100.20:443',
    dstIp: '192.168.88.50:51234',
    connState: 'established',
    actionText: 'Успешная доставка в LAN',
    activeRuleIdx: 3,
  },
];

const WAN_BLOCK_STEPS: MtStep[] = [
  {
    step: 1,
    title: 'Внешний сканер стучится на порт SSH/WinBox',
    summary:
      'Неизвестный узел из интернета (198.51.100.99) пытается напрямую подключиться к роутеру 203.0.113.10 на порт 22 или 8291.',
    packetX: 745,
    packetColor: '#dc2626',
    packetLabel: 'SCAN',
    activeWire: 'wan',
    srcIp: '198.51.100.99:44112',
    dstIp: '203.0.113.10:22',
    connState: 'new (непрошеное из WAN)',
    actionText: 'Входит на ether1 → цепочка input',
    activeRuleIdx: -1,
  },
  {
    step: 2,
    title: 'Проверка правила accept established',
    summary:
      'Соединения нет в таблице conntrack — пакет не является ответом на запрос из LAN, поэтому правило #1 (established,related) НЕ совпадает.',
    packetX: 465,
    packetColor: '#dc2626',
    packetLabel: 'CHECK',
    activeWire: 'none',
    srcIp: '198.51.100.99:44112',
    dstIp: '203.0.113.10:22',
    connState: 'new (неизвестное)',
    actionText: 'Идёт проверка следующего правила input',
    activeRuleIdx: 1,
  },
  {
    step: 3,
    title: 'Пакет отброшен правилом drop !LAN',
    summary:
      'Входящий интерфейс ether1 не входит в список LAN. Срабатывает правило input: drop in-interface-list=!LAN — пакет молча уничтожается, роутер защищён!',
    packetX: 465,
    packetColor: '#991b1b',
    packetLabel: 'DROP',
    activeWire: 'none',
    srcIp: '198.51.100.99:44112',
    dstIp: '203.0.113.10:22',
    connState: 'blocked',
    actionText: 'Заблокировано правилом input #2',
    activeRuleIdx: 2,
    dropped: true,
  },
];

const SPEEDS = [
  { label: '0.5×', ms: 3400 },
  { label: '1×', ms: 2100 },
  { label: '1.5×', ms: 1400 },
  { label: '2×', ms: 950 },
];

export function MikrotikPacketAnimation() {
  const [scenario, setScenario] = useState<'lan' | 'wan'>('lan');
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(2100);

  const steps = scenario === 'lan' ? LAN_OUT_STEPS : WAN_BLOCK_STEPS;
  const current = steps[Math.min(stepIdx, steps.length - 1)];

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev + 1 >= steps.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, speedMs);
    return () => window.clearInterval(timer);
  }, [playing, speedMs, steps.length]);

  const switchScenario = (next: 'lan' | 'wan') => {
    setPlaying(false);
    setScenario(next);
    setStepIdx(0);
  };

  const handlePlayPause = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (stepIdx >= steps.length - 1) setStepIdx(0);
    setPlaying(true);
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      {/* Scenario switcher + controls */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePlayPause}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-sky-700 hover:bg-sky-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 text-white cursor-pointer"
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
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
            <span>Шаг назад</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx((i) => Math.min(steps.length - 1, i + 1));
            }}
            disabled={stepIdx === steps.length - 1}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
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
            aria-label="Сбросить анимацию"
            className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => switchScenario('lan')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                scenario === 'lan'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Запрос из LAN (NAT)
            </button>
            <button
              type="button"
              onClick={() => switchScenario('wan')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                scenario === 'wan'
                  ? 'bg-red-600 text-white'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Атака из WAN (Drop)
            </button>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
            {SPEEDS.map((sp) => (
              <button
                key={sp.label}
                type="button"
                onClick={() => setSpeedMs(sp.ms)}
                className={`px-2 py-1 text-[11px] font-mono rounded-md cursor-pointer ${
                  speedMs === sp.ms
                    ? 'bg-sky-700 text-white dark:bg-sky-500 dark:text-slate-950 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {sp.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SVG Stage */}
      <div className="bg-slate-950 px-3 sm:px-5 pt-4 pb-2 overflow-x-auto">
        <svg
          viewBox="0 0 880 250"
          className="w-full min-w-[650px] h-auto block select-none"
          role="img"
          aria-label="Анимация работы NAT masquerade и firewall на MikroTik RouterOS"
        >
          <rect x="24" y="24" width="330" height="200" rx="14" fill="rgba(56,189,248,0.04)" stroke="rgba(56,189,248,0.2)" strokeDasharray="6 5" />
          <text x="42" y="48" fill="#7dd3fc" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
            LAN · bridge-lan · 192.168.88.0/24
          </text>

          <rect x="526" y="24" width="330" height="200" rx="14" fill="rgba(245,158,11,0.04)" stroke="rgba(245,158,11,0.2)" strokeDasharray="6 5" />
          <text x="544" y="48" fill="#fcd34d" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
            WAN · Интернет (ether1)
          </text>

          {/* Wires */}
          <line
            x1="172"
            y1="130"
            x2="375"
            y2="130"
            stroke={current.activeWire === 'lan' ? '#38bdf8' : '#334155'}
            strokeWidth={current.activeWire === 'lan' ? 4 : 2.5}
          />
          <line
            x1="505"
            y1="130"
            x2="690"
            y2="130"
            stroke={
              current.activeWire === 'wan'
                ? scenario === 'wan'
                  ? '#ef4444'
                  : '#f59e0b'
                : '#334155'
            }
            strokeWidth={current.activeWire === 'wan' ? 4 : 2.5}
          />

          {/* PC Node */}
          <rect x="64" y="94" width="108" height="72" rx="10" fill="#0f172a" stroke="#38bdf8" strokeWidth="2" />
          <text x="118" y="124" fill="#f8fafc" fontSize="13.5" fontWeight="700" textAnchor="middle" fontFamily="Manrope, sans-serif">
            PC-LAN
          </text>
          <text x="118" y="144" fill="#94a3b8" fontSize="10" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
            192.168.88.50
          </text>
          <text x="118" y="188" fill="#64748b" fontSize="10" textAnchor="middle">
            DHCP: bound
          </text>

          {/* MikroTik Node */}
          <rect
            x="375"
            y="80"
            width="130"
            height="100"
            rx="14"
            fill="#0f172a"
            stroke={current.dropped ? '#ef4444' : '#38bdf8'}
            strokeWidth={current.dropped ? 3 : 2.2}
          />
          <text x="440" y="114" fill="#f8fafc" fontSize="15" fontWeight="700" textAnchor="middle" fontFamily="Manrope, sans-serif">
            MikroTik
          </text>
          <text x="440" y="134" fill="#7dd3fc" fontSize="10" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
            NAT + Firewall
          </text>
          <text x="440" y="152" fill="#94a3b8" fontSize="9.5" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
            .88.1 | 203.0.113.10
          </text>
          <text x="440" y="202" fill="#64748b" fontSize="10" textAnchor="middle">
            Conntrack активен
          </text>

          {/* External Host Node */}
          <rect
            x="690"
            y="94"
            width="126"
            height="72"
            rx="10"
            fill="#0f172a"
            stroke={scenario === 'wan' ? '#ef4444' : '#34d399'}
            strokeWidth="2"
          />
          <text x="753" y="124" fill="#f8fafc" fontSize="13.5" fontWeight="700" textAnchor="middle" fontFamily="Manrope, sans-serif">
            {scenario === 'wan' ? 'Сканер WAN' : 'Веб-сервер'}
          </text>
          <text x="753" y="144" fill="#94a3b8" fontSize="10" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
            {scenario === 'wan' ? '198.51.100.99' : '198.51.100.20:443'}
          </text>

          {/* Packet */}
          <g
            style={{
              transform: `translate(${current.packetX}px, 68px)`,
              transition: 'transform 620ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <rect
              x="-34"
              y="-14"
              width="68"
              height="26"
              rx="6"
              fill={current.packetColor}
              stroke="#f8fafc"
              strokeWidth="1.2"
            />
            <text x="0" y="3" fill="#ffffff" fontSize="10.5" fontWeight="700" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
              {current.packetLabel}
            </text>
            <line x1="0" y1="12" x2="0" y2="28" stroke="#94a3b8" strokeWidth="1.2" strokeDasharray="3 2" />
          </g>
        </svg>
      </div>

      {/* Step selector */}
      <div className="px-4 sm:px-5 py-3 border-t border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap gap-1.5">
        {steps.map((s, idx) => (
          <button
            key={s.step}
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx(idx);
            }}
            className={`px-2.5 py-1 text-xs font-mono rounded-md cursor-pointer tabular-nums ${
              idx === stepIdx
                ? 'bg-sky-700 text-white dark:bg-sky-500 dark:text-slate-950 font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            Шаг {s.step}
          </button>
        ))}
      </div>

      {/* Details */}
      <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 space-y-2">
          <div className="text-xs font-mono font-semibold text-sky-700 dark:text-sky-400 tabular-nums">
            Шаг {current.step} из {steps.length}
          </div>
          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug">
            {current.title}
          </h3>
          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            {current.summary}
          </p>
        </div>

        <div className="lg:col-span-4 space-y-2 text-xs font-mono">
          <div className="font-sans font-semibold text-slate-900 dark:text-slate-100">
            Состояние пакета
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <div><span className="text-slate-500">Src IP: </span><span className="text-amber-600 dark:text-amber-300">{current.srcIp}</span></div>
            <div><span className="text-slate-500">Dst IP: </span><span className="text-emerald-700 dark:text-emerald-300">{current.dstIp}</span></div>
            <div><span className="text-slate-500">State:  </span><span className="text-sky-700 dark:text-sky-300">{current.connState}</span></div>
            <div className="pt-1 border-t border-slate-200 dark:border-slate-800 font-sans text-slate-700 dark:text-slate-300">
              {current.actionText}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-2 text-xs">
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            Активные правила RouterOS
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-950 font-mono">
            {RULES.map((r, idx) => {
              const active = current.activeRuleIdx === idx;
              const isDrop = r.rule.startsWith('drop');
              return (
                <div
                  key={r.rule}
                  className={`px-3 py-1.5 border-b last:border-b-0 border-slate-200 dark:border-slate-800 flex gap-2 ${
                    active
                      ? isDrop
                        ? 'bg-red-500/20 text-red-700 dark:text-red-300 font-semibold'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <span className="shrink-0 w-14">{r.chain}</span>
                  <span className="truncate">{r.rule}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
