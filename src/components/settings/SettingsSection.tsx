import { useEffect, useState } from 'react';
import type { AgentConfig } from '../../agent/agentConfig';
import { Bot, Database, Palette, SlidersHorizontal, Volume2, Zap } from 'lucide-react';
import { FlightTitle } from '../PortalMotion';
import { useSettings } from '../../context/SettingsContext';
import { ThemeCustomizer } from './ThemeCustomizer';
import { AudioSettings } from './AudioSettings';
import { AnimationSettings } from './AnimationSettings';
import { AiAgentsSettings } from './AiAgentsSettings';
import { BackupManager } from './BackupManager';

type SettingsTabId = 'theme' | 'audio' | 'animations' | 'ai' | 'backup';

interface SettingsSectionProps {
  activeTab?: SettingsTabId;
  onChangeTab?: (tab: SettingsTabId) => void;
  reducedMotion: boolean;
  onSyncMotionOff: (off: boolean) => void;
  totalLessonsCount: number;
  doneLessonsCount: number;
  onDataRestored: () => void;
  agentConfig?: AgentConfig;
  onUpdateAgentConfig?: (updater: (prev: AgentConfig) => AgentConfig) => void;
  onOpenAgent?: () => void;
  onTriggerProactiveTip?: () => void;
}

const TABS: Array<{ id: SettingsTabId; label: string; icon: typeof Palette }> = [
  { id: 'theme', label: 'Оформление', icon: Palette },
  { id: 'audio', label: 'Звуки (SFX)', icon: Volume2 },
  { id: 'animations', label: 'Анимации', icon: Zap },
  { id: 'ai', label: 'ИИ Агенты & API', icon: Bot },
  { id: 'backup', label: 'Данные & Бэкап', icon: Database },
];

export function SettingsSection({
  activeTab: controlledTab,
  onChangeTab,
  reducedMotion,
  onSyncMotionOff,
  totalLessonsCount,
  doneLessonsCount,
  onDataRestored,
  agentConfig,
  onUpdateAgentConfig,
  onOpenAgent,
  onTriggerProactiveTip,
}: SettingsSectionProps) {
  const { playSound } = useSettings();
  const [localTab, setLocalTab] = useState<SettingsTabId>('theme');
  const activeTab = controlledTab ?? localTab;

  const setActiveTab = (tab: SettingsTabId) => {
    setLocalTab(tab);
    onChangeTab?.(tab);
  };

  useEffect(() => {
    const onNavTab = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: string }>).detail;
      if (!detail?.tab) return;
      if (detail.tab === 'agents' || detail.tab === 'ai') {
        setActiveTab('ai');
      } else if (
        detail.tab === 'theme' ||
        detail.tab === 'audio' ||
        detail.tab === 'animations' ||
        detail.tab === 'backup'
      ) {
        setActiveTab(detail.tab);
      }
    };
    window.addEventListener('netguard:navigate-settings-tab', onNavTab);
    return () => window.removeEventListener('netguard:navigate-settings-tab', onNavTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-6">
      <header className="ng-hero space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-flame-600 dark:text-flame-300">
              <SlidersHorizontal size={14} aria-hidden="true" />
              System Control · Config Hub
            </div>
            <FlightTitle className="ng-hero-title text-warm-900 dark:text-amber-50">
              Настройки
            </FlightTitle>
            <p className="text-sm text-warm-700 dark:text-amber-100/80 leading-relaxed">
              Единый командный центр NetGuard: цветовые темы HUD, звуковой синтезатор, производительность анимаций, статус серверных ИИ-провайдеров и полный локальный бэкап.
            </p>
          </div>
        </div>

        <nav
          aria-label="Разделы настроек"
          className="flex flex-wrap gap-2 pt-2 border-t border-[color:var(--ng-border)]"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setActiveTab(tab.id);
                  playSound('click');
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold border rounded-lg transition-all cursor-pointer ${
                  active
                    ? 'ng-primary border-transparent shadow-[0_0_16px_-6px_var(--ng-display-shadow)]'
                    : 'border-[color:var(--ng-border)] bg-[color:var(--ng-surface)] text-warm-800 dark:text-amber-100 hover:border-[color:var(--ng-accent)]'
                }`}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      <div>
        {activeTab === 'theme' && <ThemeCustomizer />}
        {activeTab === 'audio' && <AudioSettings />}
        {activeTab === 'animations' && (
          <AnimationSettings
            reducedMotion={reducedMotion}
            onSyncMotionOff={onSyncMotionOff}
          />
        )}
        {activeTab === 'ai' && (
          <AiAgentsSettings
            agentConfig={agentConfig}
            onUpdateAgentConfig={onUpdateAgentConfig}
            onOpenAgent={onOpenAgent}
            onTriggerProactiveTip={onTriggerProactiveTip}
          />
        )}
        {activeTab === 'backup' && (
          <BackupManager
            totalLessonsCount={totalLessonsCount}
            doneLessonsCount={doneLessonsCount}
            onDataRestored={onDataRestored}
          />
        )}
      </div>
    </div>
  );
}
