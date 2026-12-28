import { FlightTitle } from './PortalMotion';
import { ExternalLink, Layers, Terminal, Wrench } from 'lucide-react';
import { MiniPacketTracer } from '../features/practice/packet-tracer/MiniPacketTracer';
import { SimulatorSection } from './SimulatorSection';
import { ObsidianPanel, SegmentedTabs } from './ui/ObsidianUI';

export type PracticeTabId =
  | 'linux'
  | 'packet-tracer'
  | 'docker-python'
  | 'netguard-sim'
  | 'config-workbench';

interface ExternalLinkItem {
  label: string;
  url: string;
  note?: string;
}

interface PracticeTabMeta {
  id: PracticeTabId;
  label: string;
  title: string;
  subtitle: string;
  engineNote: string;
  sources: ExternalLinkItem[];
}

const PRACTICE_TABS: PracticeTabMeta[] = [
  {
    id: 'linux',
    label: 'Linux Терминал (WASM)',
    title: 'Linux Терминал (xterm.js + v86 WASM)',
    subtitle:
      'Полноценная песочница Linux с автоподключением образа по CDN и встроенным POSIX fallback для оффлайн-работы.',
    engineNote: 'Планируемый движок: v86 + xterm.js (загрузка образа < 15 MB с CDN по клику)',
    sources: [
      { label: 'labex.io/playgrounds/linux', url: 'https://labex.io/playgrounds/linux' },
      { label: 'vulntech.com/online-linux-terminal', url: 'https://vulntech.com/online-linux-terminal' },
      { label: 'browsercode.io', url: 'https://browsercode.io/' },
      { label: 'webterm.app', url: 'https://webterm.app/' },
      { label: 'alavps.com/online-linux-terminal', url: 'https://alavps.com/online-linux-terminal' },
      { label: 'coddy.tech/playground/terminal', url: 'https://coddy.tech/playground/terminal' },
    ],
  },
  {
    id: 'packet-tracer',
    label: 'Мини-Packet Tracer',
    title: 'Мини-Packet Tracer (Сеть и CLI)',
    subtitle:
      'Собирайте топологии, перетаскивайте узлы, соединяйте интерфейсы кабелями, настраивайте Cisco IOS / MikroTik / VLAN / NAT / ACL и наблюдайте живой пролёт пакетов.',
    engineNote: 'Встроенный движок NetGuard Packet Engine (React + SVG + IPv4/CIDR/ACL/NAT/VLAN симулятор)',
    sources: [
      { label: 'simneta.com', url: 'https://simneta.com/', note: 'открывает .pkt / .pka' },
      { label: 'netforge-ai.com', url: 'https://netforge-ai.com/' },
      { label: 'znetlab.com', url: 'https://znetlab.com/' },
      { label: 'netlab.thecybersecguru.com', url: 'https://netlab.thecybersecguru.com/' },
      { label: 'packetmentor.com/practice', url: 'https://packetmentor.com/practice' },
      { label: 'fullstackdevtutorials.com', url: 'https://fullstackdevtutorials.com/' },
    ],
  },
  {
    id: 'docker-python',
    label: 'Docker & Python',
    title: 'Docker & Python Песочница (Pyodide WASM)',
    subtitle:
      'Интерактивный движок Dockerfile / Compose с визуализацией сетей и настоящий Python 3 в браузере через Pyodide WebAssembly.',
    engineNote: 'Планируемый движок: встроенный Docker Engine Visualizer + Pyodide WASM',
    sources: [
      { label: 'labs.play-with-docker.com', url: 'https://labs.play-with-docker.com/' },
      { label: 'kodekloud.com/playgrounds/playground-docker', url: 'https://kodekloud.com/playgrounds/playground-docker' },
      { label: 'dockerplay.org', url: 'https://dockerplay.org/' },
      { label: 'dockerhol.com', url: 'https://dockerhol.com/' },
      { label: 'deployu.ai/playground/docker', url: 'https://deployu.ai/playground/docker' },
    ],
  },
  {
    id: 'netguard-sim',
    label: 'Симулятор NetGuard',
    title: 'Интерактивный симулятор NetGuard',
    subtitle:
      'Локальный учебный стенд: сканирование LAN (RFC 1918), обнаружение случайных MAC-адресов и опасных портов, живая лента SQLite и генерация HTML-отчёта.',
    engineNote: 'Встроенный учебный симулятор NetGuard (полная Python-версия доступна в разделе «Установка»)',
    sources: [
      { label: 'RFC 1918 — Private IPv4', url: 'https://datatracker.ietf.org/doc/html/rfc1918' },
      { label: 'IANA OUI Registry', url: 'https://www.ieee.org/standards/modules/oui/' },
    ],
  },
  {
    id: 'config-workbench',
    label: 'Конфиги & Data',
    title: 'Конфиги & Data Workbench (встроенный CyberChef)',
    subtitle:
      'Локальный комбайн: цепочки декодирования, Regex Lab на логах, валидатор JSON/YAML, Config Diff и калькулятор CIDR/VLSM.',
    engineNote: 'Планируемый движок: WebCrypto API + js-yaml + клиентский Diff / RegEx',
    sources: [
      { label: 'cyberchef.io', url: 'https://cyberchef.io/' },
      { label: 'regex101.com', url: 'https://regex101.com/' },
      { label: 'jsonformatter.org', url: 'https://jsonformatter.org/' },
      { label: 'textcompare.org', url: 'https://textcompare.org/' },
      { label: 'ipcalc.fr', url: 'https://ipcalc.fr/' },
    ],
  },
];

interface PracticeSectionProps {
  activeTab: PracticeTabId;
  onChangeTab: (tab: PracticeTabId) => void;
}

function StepQueuedPanel({
  stepLabel,
  title,
  description,
  icon,
  onOpenPacketTracer,
}: {
  stepLabel: string;
  title: string;
  description: string;
  icon: 'terminal' | 'layers' | 'wrench';
  onOpenPacketTracer: () => void;
}) {
  const Icon = icon === 'terminal' ? Terminal : icon === 'layers' ? Layers : Wrench;
  return (
    <ObsidianPanel padding="lg" className="space-y-4">
      <div className="flex items-start gap-4">
        <div className="w-11 h-11 rounded-xl border border-flame-500/30 bg-flame-500/10 flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5 text-flame-600 dark:text-flame-400" />
        </div>
        <div className="space-y-1.5 max-w-[68ch]">
          <div className="text-xs font-mono font-semibold text-flame-700 dark:text-flame-400">
            {stepLabel}
          </div>
          <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
            {title}
          </h3>
          <p className="text-sm text-warm-600 dark:text-warm-300 leading-relaxed">
            {description}
          </p>
        </div>
      </div>
      <div className="pt-2">
        <button
          type="button"
          onClick={onOpenPacketTracer}
          className="px-4 py-2 text-xs font-semibold rounded-xl bg-flame-600 text-white hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] dark:hover:bg-flame-300 cursor-pointer transition-colors"
        >
          Открыть рабочий Мини-Packet Tracer
        </button>
      </div>
    </ObsidianPanel>
  );
}

export function PracticeSection({ activeTab, onChangeTab }: PracticeSectionProps) {
  const activeMeta =
    PRACTICE_TABS.find((t) => t.id === activeTab) ?? PRACTICE_TABS[1];

  const tabItems = PRACTICE_TABS.map((t) => ({
    id: t.id,
    label: t.label,
  }));

  return (
    <div className="space-y-6">
      {/* Compact Workspace Header */}
      <div className="space-y-1.5">
        <FlightTitle className="font-display text-2xl sm:text-3xl font-extrabold text-warm-900 dark:text-white text-balance">Практика</FlightTitle>
        <p className="text-xs sm:text-sm text-warm-600 dark:text-warm-400 max-w-[72ch]">
          Встроенные интерактивные стенды прямо внутри браузера. Внешние альтернативы и движки
          вынесены вниз каждой вкладки.
        </p>
      </div>

      {/* 5 Tool Tabs */}
      <SegmentedTabs
        items={tabItems}
        activeId={activeTab}
        onChange={onChangeTab}
        ariaLabel="Интерактивные стенды практики"
      />

      {/* Active Interactive Tool (FIRST, full width) */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold text-warm-900 dark:text-white">
            {activeMeta.title}
          </h2>
          <p className="text-xs sm:text-sm text-warm-600 dark:text-warm-400 max-w-[76ch]">
            {activeMeta.subtitle}
          </p>
        </div>

        {activeTab === 'packet-tracer' && <MiniPacketTracer />}

        {activeTab === 'netguard-sim' && <SimulatorSection />}

        {activeTab === 'linux' && (
          <StepQueuedPanel
            stepLabel="Запланировано на Шаг 2"
            title="Встроенный Linux-терминал (xterm.js + v86 WASM)"
            description="Сейчас полностью готов Шаг 1 (фикс шапки, новый каркас «Практики» и рабочий Мини-Packet Tracer). Напишите «дальше», чтобы встроить настоящий xterm.js-терминал с загрузкой образа v86 WASM, POSIX fallback-интерпретатором и мини-заданиями."
            icon="terminal"
            onOpenPacketTracer={() => onChangeTab('packet-tracer')}
          />
        )}

        {activeTab === 'docker-python' && (
          <StepQueuedPanel
            stepLabel="Запланировано на Шаг 3"
            title="Docker Engine Visualizer и Python Runner (Pyodide WASM)"
            description="В следующем шаге здесь появятся интерактивный парсер Dockerfile/compose.yaml с живой схемой контейнеров и настоящий Python 3 на базе Pyodide WebAssembly."
            icon="layers"
            onOpenPacketTracer={() => onChangeTab('packet-tracer')}
          />
        )}

        {activeTab === 'config-workbench' && (
          <StepQueuedPanel
            stepLabel="Запланировано на Шаг 3"
            title="Конфиги & Data Workbench (встроенный CyberChef)"
            description="В следующем шаге здесь откроются локальный пайплайн декодирования (Base64, Hex, SHA-256, JWT), Regex Lab, валидатор JSON/YAML, Config Diff и калькулятор CIDR/VLSM."
            icon="wrench"
            onOpenPacketTracer={() => onChangeTab('packet-tracer')}
          />
        )}
      </section>

      {/* Bottom Block: Sources & External Sandboxes (STRICTLY AT BOTTOM) */}
      <footer className="pt-4 border-t border-warm-200/80 dark:border-white/[0.08]">
        <ObsidianPanel padding="md" className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-warm-900 dark:text-warm-100">
              Источники и внешние стенды
            </h3>
            <span className="text-[11px] font-mono text-warm-500 dark:text-warm-400">
              {activeMeta.engineNote}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {activeMeta.sources.map((src) => (
              <a
                key={src.url}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-lg border border-warm-200 dark:border-white/[0.09] bg-white/70 dark:bg-white/[0.03] text-warm-700 dark:text-warm-300 hover:border-flame-500/45 hover:text-flame-700 dark:hover:text-flame-300 transition-colors"
              >
                <span>{src.label}</span>
                {src.note && (
                  <span className="font-sans text-[11px] text-warm-400 dark:text-warm-500">
                    ({src.note})
                  </span>
                )}
                <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
              </a>
            ))}
          </div>
        </ObsidianPanel>
      </footer>
    </div>
  );
}
