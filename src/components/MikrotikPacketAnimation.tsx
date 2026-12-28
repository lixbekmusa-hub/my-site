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
    packetColor: 'var(--ng-accent-ink)',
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
    packetColor: 'var(--ng-accent-ink)',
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
    packetColor: 'var(--ng-accent-ink)',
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
    packetColor: 'var(--ng-success)',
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
    packetColor: 'var(--ng-success)',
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
    packetColor: 'var(--ng-success)',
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
    packetColor: 'var(--ng-error)',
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
    packetColor: 'var(--ng-error)',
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
    packetColor: 'var(--ng-error-ink)',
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
    <div className="rounded-2xl border border-warm-200 dark:border-warm-800 bg-white dark:bg-warm-900 overflow-hidden">
      {/* Scenario switcher + controls */}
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
              setStepIdx((i) => Math.min(steps.length - 1, i + 1));
            }}
            disabled={stepIdx === steps.length - 1}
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
            aria-label="Сбросить анимацию"
            className="p-1.5 rounded-lg border border-warm-300 dark:border-warm-700 text-warm-600 dark:text-warm-300 hover:bg-warm-100 dark:hover:bg-warm-800 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="inline-flex rounded-lg border border-warm-200 dark:border-warm-700 p-0.5 bg-warm-50 dark:bg-warm-950">
            <button
              type="button"
              onClick={() => switchScenario('lan')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                scenario === 'lan'
                  ? 'bg-emerald-600 text-white'
                  : 'text-warm-500 dark:text-warm-400 hover:text-warm-900 dark:hover:text-warm-100'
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
                  : 'text-warm-500 dark:text-warm-400 hover:text-warm-900 dark:hover:text-warm-100'
              }`}
            >
              Атака из WAN (Drop)
            </button>
          </div>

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

      {/* SVG Stage */}
      <div className="bg-warm-950 px-3 sm:px-5 pt-4 pb-2 overflow-x-auto">
        <svg
          viewBox="0 0 880 250"
          className="w-full min-w-[650px] h-auto block select-none"
          role="img"
          aria-label="Анимация работы NAT masquerade и firewall на MikroTik RouterOS"
        >
          <rect x="24" y="24" width="330" height="200" rx="14" fill="color-mix(in srgb,var(--ng-accent) 4%,transparent)" stroke="color-mix(in srgb,var(--ng-accent) 20%,transparent)" strokeDasharray="6 5" />
          <text x="42" y="48" fill="var(--ng-flame-light)" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
            LAN · bridge-lan · 192.168.88.0/24
          </text>

          <rect x="526" y="24" width="330" height="200" rx="14" fill="color-mix(in srgb,var(--ng-flame-mid) 4%,transparent)" stroke="color-mix(in srgb,var(--ng-flame-mid) 20%,transparent)" strokeDasharray="6 5" />
          <text x="544" y="48" fill="var(--ng-flame-light)" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
            WAN · Интернет (ether1)
          </text>

          {/* Wires */}
          <line
            x1="172"
            y1="130"
            x2="375"
            y2="130"
            stroke={current.activeWire === 'lan' ? 'var(--ng-accent)' : 'var(--ng-line)'}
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
                  ? 'var(--ng-error)'
                  : 'var(--ng-flame-mid)'
                : 'var(--ng-line)'
            }
            strokeWidth={current.activeWire === 'wan' ? 4 : 2.5}
          />

          {/* PC Node */}
          <rect x="64" y="94" width="108" height="72" rx="10" fill="var(--ng-console-raised)" stroke="var(--ng-accent)" strokeWidth="2" />
          <text x="118" y="124" fill="var(--ng-console-text)" fontSize="13.5" fontWeight="700" textAnchor="middle" fontFamily="Manrope, sans-serif">
            PC-LAN
          </text>
          <text x="118" y="144" fill="var(--ng-console-muted)" fontSize="10" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
            192.168.88.50
          </text>
          <text x="118" y="188" fill="var(--ng-line)" fontSize="10" textAnchor="middle">
            DHCP: bound
          </text>

          {/* MikroTik Node */}
          <rect
            x="375"
            y="80"
            width="130"
            height="100"
            rx="14"
            fill="var(--ng-console-raised)"
            stroke={current.dropped ? 'var(--ng-error)' : 'var(--ng-accent)'}
            strokeWidth={current.dropped ? 3 : 2.2}
          />
          <text x="440" y="114" fill="var(--ng-console-text)" fontSize="15" fontWeight="700" textAnchor="middle" fontFamily="Manrope, sans-serif">
            MikroTik
          </text>
          <text x="440" y="134" fill="var(--ng-flame-light)" fontSize="10" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
            NAT + Firewall
          </text>
          <text x="440" y="152" fill="var(--ng-console-muted)" fontSize="9.5" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
            .88.1 | 203.0.113.10
          </text>
          <text x="440" y="202" fill="var(--ng-line)" fontSize="10" textAnchor="middle">
            Conntrack активен
          </text>

          {/* External Host Node */}
          <rect
            x="690"
            y="94"
            width="126"
            height="72"
            rx="10"
            fill="var(--ng-console-raised)"
            stroke={scenario === 'wan' ? 'var(--ng-error)' : 'var(--ng-success)'}
            strokeWidth="2"
          />
          <text x="753" y="124" fill="var(--ng-console-text)" fontSize="13.5" fontWeight="700" textAnchor="middle" fontFamily="Manrope, sans-serif">
            {scenario === 'wan' ? 'Сканер WAN' : 'Веб-сервер'}
          </text>
          <text x="753" y="144" fill="var(--ng-console-muted)" fontSize="10" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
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
              stroke="var(--ng-console-text)"
              strokeWidth="1.2"
            />
            <text x="0" y="3" fill="var(--ng-console-text)" fontSize="10.5" fontWeight="700" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
              {current.packetLabel}
            </text>
            <line x1="0" y1="12" x2="0" y2="28" stroke="var(--ng-console-muted)" strokeWidth="1.2" strokeDasharray="3 2" />
          </g>
        </svg>
      </div>

      {/* Step selector */}
      <div className="px-4 sm:px-5 py-3 border-t border-b border-warm-200 dark:border-warm-800 bg-warm-50 dark:bg-warm-950/60 flex flex-wrap gap-1.5">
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
                ? 'bg-flame-700 text-white dark:bg-flame-500 dark:text-warm-950 font-semibold'
                : 'text-warm-600 dark:text-warm-400 hover:bg-warm-200 dark:hover:bg-warm-800'
            }`}
          >
            Шаг {s.step}
          </button>
        ))}
      </div>

      {/* Details */}
      <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 space-y-2">
          <div className="text-xs font-mono font-semibold text-flame-700 dark:text-flame-400 tabular-nums">
            Шаг {current.step} из {steps.length}
          </div>
          <h3 className="font-display text-lg font-bold text-warm-900 dark:text-warm-100 leading-snug">
            {current.title}
          </h3>
          <p className="text-sm text-warm-700 dark:text-warm-300 leading-relaxed">
            {current.summary}
          </p>
        </div>

        <div className="lg:col-span-4 space-y-2 text-xs font-mono">
          <div className="font-sans font-semibold text-warm-900 dark:text-warm-100">
            Состояние пакета
          </div>
          <div className="p-3 rounded-lg bg-warm-50 dark:bg-warm-950 border border-warm-200 dark:border-warm-800 space-y-1.5">
            <div><span className="text-warm-500">Src IP: </span><span className="text-flame-600 dark:text-flame-300">{current.srcIp}</span></div>
            <div><span className="text-warm-500">Dst IP: </span><span className="text-emerald-700 dark:text-emerald-300">{current.dstIp}</span></div>
            <div><span className="text-warm-500">State:  </span><span className="text-flame-700 dark:text-flame-300">{current.connState}</span></div>
            <div className="pt-1 border-t border-warm-200 dark:border-warm-800 font-sans text-warm-700 dark:text-warm-300">
              {current.actionText}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-2 text-xs">
          <div className="font-semibold text-warm-900 dark:text-warm-100">
            Активные правила RouterOS
          </div>
          <div className="rounded-lg border border-warm-200 dark:border-warm-800 overflow-hidden bg-warm-50 dark:bg-warm-950 font-mono">
            {RULES.map((r, idx) => {
              const active = current.activeRuleIdx === idx;
              const isDrop = r.rule.startsWith('drop');
              return (
                <div
                  key={r.rule}
                  className={`px-3 py-1.5 border-b last:border-b-0 border-warm-200 dark:border-warm-800 flex gap-2 ${
                    active
                      ? isDrop
                        ? 'bg-red-500/20 text-red-700 dark:text-red-300 font-semibold'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                      : 'text-warm-500 dark:text-warm-400'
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
