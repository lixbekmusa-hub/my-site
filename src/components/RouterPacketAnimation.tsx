import { useEffect, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';

interface AnimStep {
  step: number;
  title: string;
  summary: string;
  activeWire: 'none' | 'pc-sw' | 'sw-r1' | 'r1-srv';
  packetX: number; // SVG x position
  packetY: number; // SVG y position
  activeNodes: string[];
  srcMac: string;
  dstMac: string;
  macChanged: boolean;
  srcIp: string;
  dstIp: string;
  ttl: string;
  ttlChanged: boolean;
  selectedRouteIndex: number; // -1 none, 0..2 row index
}

const ROUTING_TABLE_ROWS = [
  { code: 'C', prefix: '192.168.10.0/24', target: 'напрямую, G0/0 (ether1)' },
  { code: 'L', prefix: '192.168.10.1/32', target: 'локальный интерфейс R1' },
  { code: 'C', prefix: '10.20.30.0/24', target: 'напрямую, G0/1 (ether2)' },
];

const STEPS: AnimStep[] = [
  {
    step: 1,
    title: 'ПК понимает, что сервер в другой сети',
    summary:
      'PC1 сравнивает 10.20.30.50 со своей подсетью 192.168.10.0/24 — не совпадает. Поэтому Dst IP остаётся серверным, а в Dst MAC ставится адрес шлюза R1 (G0/0), полученный по ARP.',
    activeWire: 'none',
    packetX: 110,
    packetY: 138,
    activeNodes: ['pc'],
    srcMac: 'AA:AA:AA:11:11:11 (PC1)',
    dstMac: 'BB:BB:BB:01:01:01 (R1 G0/0)',
    macChanged: false,
    srcIp: '192.168.10.10',
    dstIp: '10.20.30.50',
    ttl: '64',
    ttlChanged: false,
    selectedRouteIndex: -1,
  },
  {
    step: 2,
    title: 'Свитч прозрачно передаёт кадр на L2',
    summary:
      'Свитч SW1 не смотрит в IP-адреса и не открывает таблицу маршрутизации. Он читает Dst MAC (BB:BB:BB:01:01:01) и пересылает кадр в порт, ведущий к роутеру R1.',
    activeWire: 'pc-sw',
    packetX: 310,
    packetY: 138,
    activeNodes: ['sw'],
    srcMac: 'AA:AA:AA:11:11:11 (PC1)',
    dstMac: 'BB:BB:BB:01:01:01 (R1 G0/0)',
    macChanged: false,
    srcIp: '192.168.10.10',
    dstIp: '10.20.30.50',
    ttl: '64',
    ttlChanged: false,
    selectedRouteIndex: -1,
  },
  {
    step: 3,
    title: 'Роутер снимает L2-кадр и снижает TTL',
    summary:
      'R1 принимает кадр на G0/0 (MAC совпал с его портом), снимает старый Ethernet-заголовок, читает Dst IP 10.20.30.50 и уменьшает TTL на 1 (64 → 63), защищая сеть от петель.',
    activeWire: 'sw-r1',
    packetX: 525,
    packetY: 138,
    activeNodes: ['r1'],
    srcMac: 'снят (вход G0/0)',
    dstMac: 'снят (вход G0/0)',
    macChanged: true,
    srcIp: '192.168.10.10',
    dstIp: '10.20.30.50',
    ttl: '64 → 63',
    ttlChanged: true,
    selectedRouteIndex: -1,
  },
  {
    step: 4,
    title: 'Выбор строки в таблице маршрутизации',
    summary:
      'R1 ищет лучшее совпадение для Dst IP 10.20.30.50 и выбирает строку C 10.20.30.0/24 — значит, пакет нужно выпустить через правый интерфейс G0/1 (на MikroTik — ether2).',
    activeWire: 'none',
    packetX: 525,
    packetY: 138,
    activeNodes: ['r1'],
    srcMac: 'ожидает переупаковки',
    dstMac: 'ожидает переупаковки',
    macChanged: true,
    srcIp: '192.168.10.10',
    dstIp: '10.20.30.50',
    ttl: '63',
    ttlChanged: false,
    selectedRouteIndex: 2,
  },
  {
    step: 5,
    title: 'Новый L2-кадр на выходе G0/1 (IP прежние!)',
    summary:
      'R1 оборачивает пакет в НОВЫЙ Ethernet-кадр: Src MAC теперь CC:CC:CC:02:02:02 (G0/1), а Dst MAC — DD:DD:DD:55:55:55 (SRV1, из ARP-кэша). IP-адреса не изменились!',
    activeWire: 'r1-srv',
    packetX: 675,
    packetY: 138,
    activeNodes: ['r1'],
    srcMac: 'CC:CC:CC:02:02:02 (R1 G0/1)',
    dstMac: 'DD:DD:DD:55:55:55 (SRV1)',
    macChanged: true,
    srcIp: '192.168.10.10',
    dstIp: '10.20.30.50',
    ttl: '63',
    ttlChanged: false,
    selectedRouteIndex: 2,
  },
  {
    step: 6,
    title: 'Сервер получает пакет от исходного IP',
    summary:
      'SRV1 проверяет Dst MAC и Dst IP — оба совпадают. Благодаря тому, что Src IP остался 192.168.10.10, сервер знает, кому отправить ответ (через свой шлюз 10.20.30.1).',
    activeWire: 'none',
    packetX: 810,
    packetY: 138,
    activeNodes: ['srv'],
    srcMac: 'CC:CC:CC:02:02:02 (R1 G0/1)',
    dstMac: 'DD:DD:DD:55:55:55 (SRV1)',
    macChanged: false,
    srcIp: '192.168.10.10',
    dstIp: '10.20.30.50',
    ttl: '63',
    ttlChanged: false,
    selectedRouteIndex: 2,
  },
];

const SPEEDS = [
  { label: '0.5×', ms: 3400 },
  { label: '1×', ms: 2100 },
  { label: '1.5×', ms: 1400 },
  { label: '2×', ms: 950 },
];

export function RouterPacketAnimation() {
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
    if (stepIdx >= STEPS.length - 1) {
      setStepIdx(0);
    }
    setPlaying(true);
  };

  const handleStepBack = () => {
    setPlaying(false);
    setStepIdx((i) => Math.max(0, i - 1));
  };

  const handleStepForward = () => {
    setPlaying(false);
    setStepIdx((i) => Math.min(STEPS.length - 1, i + 1));
  };

  const handleReset = () => {
    setPlaying(false);
    setStepIdx(0);
  };

  const nodeActive = (id: string) => current.activeNodes.includes(id);

  return (
    <div className="rounded-2xl border border-warm-200 dark:border-warm-800 bg-white dark:bg-warm-900 overflow-hidden">
      {/* Controls Bar */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-warm-200 dark:border-warm-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePlayPause}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-flame-700 hover:bg-flame-800 dark:bg-flame-500 dark:text-warm-950 dark:hover:bg-flame-400 text-white transition-colors cursor-pointer"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? 'Пауза' : 'Старт'}</span>
          </button>

          <button
            type="button"
            onClick={handleStepBack}
            disabled={stepIdx === 0}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-warm-300 dark:border-warm-700 text-warm-700 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-warm-800 disabled:opacity-40 cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
            <span>Шаг назад</span>
          </button>

          <button
            type="button"
            onClick={handleStepForward}
            disabled={stepIdx === STEPS.length - 1}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-warm-300 dark:border-warm-700 text-warm-700 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-warm-800 disabled:opacity-40 cursor-pointer"
          >
            <span>Шаг вперёд</span>
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleReset}
            aria-label="С начала"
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
                className={`px-2 py-1 text-[11px] font-mono rounded-md cursor-pointer transition-colors ${
                  speedMs === sp.ms
                    ? 'bg-flame-700 text-white dark:bg-flame-500 dark:text-warm-950 font-semibold'
                    : 'text-warm-500 dark:text-warm-400 hover:text-warm-900 dark:hover:text-warm-100'
                }`}
              >
                {sp.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SVG Topology Stage */}
      <div className="bg-warm-950 px-3 sm:px-5 pt-4 pb-2 overflow-x-auto">
        <svg
          viewBox="0 0 920 265"
          className="w-full min-w-[680px] h-auto block select-none"
          role="img"
          aria-label="Анимация прохождения пакета от PC1 через свитч и роутер R1 к серверу SRV1"
        >
          {/* Subnet backdrop labels */}
          <rect
            x="24"
            y="24"
            width="450"
            height="218"
            rx="14"
            fill="color-mix(in srgb,var(--ng-accent) 4%,transparent)"
            stroke="color-mix(in srgb,var(--ng-accent) 18%,transparent)"
            strokeDasharray="6 5"
          />
          <text x="42" y="48" fill="var(--ng-flame-light)" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
            Подсеть A · 192.168.10.0/24
          </text>

          <rect
            x="576"
            y="24"
            width="320"
            height="218"
            rx="14"
            fill="color-mix(in srgb,var(--ng-success) 4%,transparent)"
            stroke="color-mix(in srgb,var(--ng-success) 18%,transparent)"
            strokeDasharray="6 5"
          />
          <text x="594" y="48" fill="var(--ng-success)" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
            Подсеть B · 10.20.30.0/24
          </text>

          {/* Wires */}
          <line
            x1="158"
            y1="138"
            x2="262"
            y2="138"
            stroke={current.activeWire === 'pc-sw' ? 'var(--ng-accent)' : 'var(--ng-line)'}
            strokeWidth={current.activeWire === 'pc-sw' ? 4 : 2.5}
          />
          <line
            x1="358"
            y1="138"
            x2="470"
            y2="138"
            stroke={current.activeWire === 'sw-r1' ? 'var(--ng-accent)' : 'var(--ng-line)'}
            strokeWidth={current.activeWire === 'sw-r1' ? 4 : 2.5}
          />
          <line
            x1="580"
            y1="138"
            x2="762"
            y2="138"
            stroke={current.activeWire === 'r1-srv' ? 'var(--ng-success)' : 'var(--ng-line)'}
            strokeWidth={current.activeWire === 'r1-srv' ? 4 : 2.5}
          />

          {/* Interface labels on Router */}
          <text x="454" y="122" fill="var(--ng-console-muted)" fontSize="10" textAnchor="end" fontFamily="JetBrains Mono, monospace">
            G0/0 · .1
          </text>
          <text x="454" y="160" fill="var(--ng-line)" fontSize="9.5" textAnchor="end" fontFamily="JetBrains Mono, monospace">
            BB:BB:01
          </text>
          <text x="596" y="122" fill="var(--ng-console-muted)" fontSize="10" textAnchor="start" fontFamily="JetBrains Mono, monospace">
            G0/1 · .1
          </text>
          <text x="596" y="160" fill="var(--ng-line)" fontSize="9.5" textAnchor="start" fontFamily="JetBrains Mono, monospace">
            CC:CC:02
          </text>

          {/* PC1 Node */}
          <g>
            <rect
              x="62"
              y="102"
              width="96"
              height="72"
              rx="10"
              fill="var(--ng-console-raised)"
              stroke={nodeActive('pc') ? 'var(--ng-accent)' : 'var(--ng-line)'}
              strokeWidth={nodeActive('pc') ? 2.5 : 1.5}
            />
            <text x="110" y="132" fill="var(--ng-console-text)" fontSize="14" fontWeight="700" textAnchor="middle" fontFamily="Manrope, sans-serif">
              PC1
            </text>
            <text x="110" y="152" fill="var(--ng-console-muted)" fontSize="10" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
              192.168.10.10
            </text>
            <text x="110" y="196" fill="var(--ng-line)" fontSize="10" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
              AA:AA:AA:11:11:11
            </text>
            <text x="110" y="212" fill="var(--ng-line)" fontSize="10" textAnchor="middle">
              GW: 192.168.10.1
            </text>
          </g>

          {/* Switch SW1 Node */}
          <g>
            <rect
              x="262"
              y="108"
              width="96"
              height="60"
              rx="10"
              fill="var(--ng-console-raised)"
              stroke={nodeActive('sw') ? 'var(--ng-accent)' : 'var(--ng-line)'}
              strokeWidth={nodeActive('sw') ? 2.5 : 1.5}
            />
            <text x="310" y="136" fill="var(--ng-console-text)" fontSize="13.5" fontWeight="700" textAnchor="middle" fontFamily="Manrope, sans-serif">
              SW1
            </text>
            <text x="310" y="154" fill="var(--ng-console-muted)" fontSize="10" textAnchor="middle">
              L2 свитч
            </text>
            <text x="310" y="196" fill="var(--ng-line)" fontSize="10" textAnchor="middle">
              Только MAC-таблица
            </text>
          </g>

          {/* Router R1 Node */}
          <g>
            <circle
              cx="525"
              cy="138"
              r="55"
              fill="var(--ng-console-raised)"
              stroke={nodeActive('r1') ? 'var(--ng-flame-mid)' : 'var(--ng-accent)'}
              strokeWidth={nodeActive('r1') ? 3 : 2}
            />
            <text x="525" y="134" fill="var(--ng-console-text)" fontSize="16" fontWeight="700" textAnchor="middle" fontFamily="Manrope, sans-serif">
              R1
            </text>
            <text x="525" y="152" fill="var(--ng-console-muted)" fontSize="10.5" textAnchor="middle">
              Роутер (L3)
            </text>
            <text x="525" y="216" fill="var(--ng-console-muted)" fontSize="10" textAnchor="middle">
              Меняет L2-кадр · TTL - 1
            </text>
          </g>

          {/* Server SRV1 Node */}
          <g>
            <rect
              x="762"
              y="102"
              width="98"
              height="72"
              rx="10"
              fill="var(--ng-console-raised)"
              stroke={nodeActive('srv') ? 'var(--ng-success)' : 'var(--ng-line)'}
              strokeWidth={nodeActive('srv') ? 2.5 : 1.5}
            />
            <text x="811" y="132" fill="var(--ng-console-text)" fontSize="14" fontWeight="700" textAnchor="middle" fontFamily="Manrope, sans-serif">
              SRV1
            </text>
            <text x="811" y="152" fill="var(--ng-console-muted)" fontSize="10" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
              10.20.30.50
            </text>
            <text x="811" y="196" fill="var(--ng-line)" fontSize="10" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
              DD:DD:DD:55:55:55
            </text>
            <text x="811" y="212" fill="var(--ng-line)" fontSize="10" textAnchor="middle">
              GW: 10.20.30.1
            </text>
          </g>

          {/* Animated Packet Badge */}
          <g
            style={{
              transform: `translate(${current.packetX}px, ${current.packetY - 56}px)`,
              transition: 'transform 620ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <rect
              x="-34"
              y="-14"
              width="68"
              height="26"
              rx="6"
              fill={current.step >= 5 ? 'var(--ng-success)' : current.step === 3 || current.step === 4 ? 'var(--ng-accent-ink)' : 'var(--ng-accent-ink)'}
              stroke="var(--ng-console-text)"
              strokeWidth="1.2"
            />
            <text
              x="0"
              y="3"
              fill="var(--ng-console-text)"
              fontSize="10.5"
              fontWeight="700"
              textAnchor="middle"
              fontFamily="JetBrains Mono, monospace"
            >
              ПАКЕТ
            </text>
            <line x1="0" y1="12" x2="0" y2="30" stroke="var(--ng-console-muted)" strokeWidth="1.2" strokeDasharray="3 2" />
          </g>
        </svg>
      </div>

      {/* Step selector strip */}
      <div className="px-4 sm:px-5 py-3 border-t border-b border-warm-200 dark:border-warm-800 bg-warm-50 dark:bg-warm-950/60 flex flex-wrap items-center gap-1.5">
        {STEPS.map((s, idx) => (
          <button
            key={s.step}
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx(idx);
            }}
            className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors cursor-pointer tabular-nums ${
              idx === stepIdx
                ? 'bg-flame-700 text-white dark:bg-flame-500 dark:text-warm-950 font-semibold'
                : 'text-warm-600 dark:text-warm-400 hover:bg-warm-200 dark:hover:bg-warm-800'
            }`}
          >
            Шаг {s.step}
          </button>
        ))}
      </div>

      {/* Step explanation + Packet Headers + Routing Table */}
      <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-2">
          <div className="text-xs font-mono font-semibold text-flame-700 dark:text-flame-400 tabular-nums">
            Шаг {current.step} из {STEPS.length}
          </div>
          <h3 className="font-display text-lg font-bold text-warm-900 dark:text-warm-100 leading-snug">
            {current.title}
          </h3>
          <p className="text-sm text-warm-700 dark:text-warm-300 leading-relaxed">
            {current.summary}
          </p>
        </div>

        {/* Packet fields */}
        <div className="lg:col-span-3 space-y-2 text-xs font-mono">
          <div className="font-sans font-semibold text-warm-900 dark:text-warm-100">
            Что внутри пакета
          </div>
          <div className="space-y-1.5 p-3 rounded-lg bg-warm-50 dark:bg-warm-950 border border-warm-200 dark:border-warm-800">
            <div>
              <span className="text-warm-500">Src MAC: </span>
              <span className={current.macChanged ? 'text-flame-600 dark:text-flame-400 font-semibold' : 'text-warm-800 dark:text-warm-200'}>
                {current.srcMac}
              </span>
            </div>
            <div>
              <span className="text-warm-500">Dst MAC: </span>
              <span className={current.macChanged ? 'text-flame-600 dark:text-flame-400 font-semibold' : 'text-warm-800 dark:text-warm-200'}>
                {current.dstMac}
              </span>
            </div>
            <div className="pt-1 border-t border-warm-200 dark:border-warm-800">
              <span className="text-warm-500">Src IP:  </span>
              <span className="text-flame-700 dark:text-flame-300">{current.srcIp}</span>
            </div>
            <div>
              <span className="text-warm-500">Dst IP:  </span>
              <span className="text-emerald-700 dark:text-emerald-300">{current.dstIp}</span>
            </div>
            <div>
              <span className="text-warm-500">TTL:     </span>
              <span className={current.ttlChanged ? 'text-flame-600 dark:text-flame-400 font-semibold' : 'text-warm-800 dark:text-warm-200'}>
                {current.ttl}
              </span>
            </div>
          </div>
        </div>

        {/* Routing Table */}
        <div className="lg:col-span-4 space-y-2 text-xs">
          <div className="font-semibold text-warm-900 dark:text-warm-100">
            Таблица маршрутизации R1
          </div>
          <div className="rounded-lg border border-warm-200 dark:border-warm-800 overflow-hidden bg-warm-50 dark:bg-warm-950 font-mono">
            {ROUTING_TABLE_ROWS.map((row, idx) => {
              const selected = current.selectedRouteIndex === idx;
              return (
                <div
                  key={row.prefix}
                  className={`px-3 py-2 flex items-center justify-between gap-2 border-b last:border-b-0 border-warm-200 dark:border-warm-800 transition-colors ${
                    selected
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                      : 'text-warm-600 dark:text-warm-400'
                  }`}
                >
                  <span>
                    <span className="mr-2 font-bold">{row.code}</span>
                    {row.prefix}
                  </span>
                  <span className="text-[11px] truncate">{row.target}</span>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-warm-500 dark:text-warm-400">
            {current.selectedRouteIndex === 2
              ? 'Выбрана строка C 10.20.30.0/24 — выход через G0/1 (ether2).'
              : 'Роутер обращается к таблице на шагах 4–6.'}
          </p>
        </div>
      </div>
    </div>
  );
}
