import { useEffect, useMemo, useState } from 'react';
import { Camera, Dna, Droplets, Flame, Salad, Scale, ScanFace, Zap } from 'lucide-react';
import { todayIsoDate } from '../profile/profileStorage';
import { ObsidianPanel } from '../ui/ObsidianUI';
import { BodyMetrics } from './BodyMetrics';
import { FaceAesthetics } from './FaceAesthetics';
import { FoodScanner } from './FoodScanner';
import { FoodTierList } from './FoodTierList';
import {
  computeWaterStreak,
  getTodayLog,
  sumDailyMacros,
  type HealthState,
} from './healthStorage';
import { WorkoutProtocols } from './WorkoutProtocols';

export type HealthTabId = 'food' | 'scanner' | 'body' | 'face' | 'training';

const TABS: Array<{ id: HealthTabId; label: string; icon: typeof Salad }> = [
  { id: 'food', label: 'Продукты и БЖУ', icon: Salad },
  { id: 'scanner', label: 'Едамер (AI-Сканер)', icon: Camera },
  { id: 'body', label: 'Тело и Метрики', icon: Scale },
  { id: 'face', label: 'Лицо и AI-Аудит', icon: ScanFace },
  { id: 'training', label: 'Техника и Тренировки', icon: Zap },
];

interface HealthSectionProps {
  state: HealthState;
  onUpdateState: (updater: (prev: HealthState) => HealthState) => void;
  onLogHealthAction?: (label: string) => void;
  onSaveHealthNote?: (folderId: 'health:audits' | 'health:measurements' | 'health:protocols', title: string, body: string) => Promise<void>;
}

export function HealthSection({
  state,
  onUpdateState,
  onLogHealthAction,
  onSaveHealthNote,
}: HealthSectionProps) {
  const [activeTab, setActiveTab] = useState<HealthTabId>('food');
  const [scannerPrefill, setScannerPrefill] = useState<string | undefined>(undefined);

  useEffect(() => {
    const onNavTab = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: string; prefillFoodText?: string }>).detail;
      if (!detail?.tab) return;
      const normalized = detail.tab === 'food-scan' ? 'scanner' : detail.tab;
      if (
        normalized === 'food' ||
        normalized === 'scanner' ||
        normalized === 'body' ||
        normalized === 'face' ||
        normalized === 'training'
      ) {
        setActiveTab(normalized);
      }
      if (typeof detail.prefillFoodText === 'string' && detail.prefillFoodText.trim()) {
        setScannerPrefill(detail.prefillFoodText.trim());
      }
    };
    window.addEventListener('netguard:navigate-health-tab', onNavTab);
    return () => window.removeEventListener('netguard:navigate-health-tab', onNavTab);
  }, []);

  const today = getTodayLog(state, todayIsoDate());
  const macros = useMemo(() => sumDailyMacros(today), [today]);
  const waterStreak = useMemo(() => computeWaterStreak(state), [state]);
  const latestAudit = state.audits[0];
  const morningDone = today.morningStepsDone.length;

  return (
    <div className="space-y-7">
      {/* Bio-Vital Header */}
      <ObsidianPanel padding="lg" className="relative overflow-hidden border-emerald-500/30">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5 min-w-0">
            <div className="inline-flex items-center gap-2 font-mono text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
              <Dna size={15} aria-hidden="true" />
              <span>BioGuard · Кибер-Здоровье</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-warm-900 dark:text-white">
              Здоровье и эстетика
            </h1>
            <p className="text-sm text-warm-600 dark:text-amber-200/75 max-w-2xl">
              Питание без отёков, динамика тела, локальные чек-ины лица с AI-аудитом и ежедневные протоколы восстановления — синхронизировано с Характеристикой, Целями и Заметками.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-3 shrink-0 text-xs tabular-nums">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5">
              <div className="text-emerald-800 dark:text-emerald-200/80 inline-flex items-center gap-1">
                <Droplets size={12} aria-hidden="true" /> Вода сегодня
              </div>
              <div className="font-display text-lg font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5">
                {(today.waterMl / 1000).toFixed(2)} л
              </div>
            </div>
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5">
              <div className="text-amber-800 dark:text-amber-200/80 inline-flex items-center gap-1">
                <Flame size={12} aria-hidden="true" /> Белок / Стрик
              </div>
              <div className="font-display text-lg font-extrabold text-flame-700 dark:text-amber-200 mt-0.5">
                {macros.protein}г · {waterStreak}д
              </div>
            </div>
            <div className="rounded-xl border border-warm-200 dark:border-white/10 bg-warm-100/60 dark:bg-white/[0.04] px-3.5 py-2.5">
              <div className="text-warm-600 dark:text-amber-200/70">Утро-протокол</div>
              <div className="font-display text-lg font-extrabold text-warm-900 dark:text-white mt-0.5">
                {morningDone} / 4
              </div>
            </div>
            <div className="rounded-xl border border-warm-200 dark:border-white/10 bg-warm-100/60 dark:bg-white/[0.04] px-3.5 py-2.5">
              <div className="text-warm-600 dark:text-amber-200/70">AI-аудит лица</div>
              <div className="font-display text-lg font-extrabold text-warm-900 dark:text-white mt-0.5">
                {latestAudit ? `${latestAudit.overallScore.toFixed(1)}/10` : '—'}
              </div>
            </div>
          </div>
        </div>
      </ObsidianPanel>

      {/* Glass 4-station tab bar */}
      <nav
        role="tablist"
        aria-label="Модули раздела Здоровье"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl obsidian-panel border-emerald-500/20 w-fit max-w-full"
      >
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = id === activeTab;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(id)}
              className={`px-3.5 py-2.5 text-xs font-semibold rounded-xl transition-all cursor-pointer inline-flex items-center gap-2 whitespace-nowrap ${
                active
                  ? 'bg-emerald-600 text-white shadow-[0_0_20px_-4px_rgba(16,185,129,0.65)] dark:bg-emerald-500/20 dark:text-emerald-200 dark:ring-1 dark:ring-emerald-400/50'
                  : 'text-warm-700 hover:text-warm-900 hover:bg-warm-200/60 dark:text-amber-100/75 dark:hover:text-white dark:hover:bg-white/[0.06]'
              }`}
            >
              <Icon size={15} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Station */}
      {activeTab === 'food' && (
        <FoodTierList
          state={state}
          onUpdateState={onUpdateState}
          onLogHealthAction={onLogHealthAction}
          onOpenScanner={() => setActiveTab('scanner')}
        />
      )}
      {activeTab === 'scanner' && (
        <FoodScanner
          state={state}
          onUpdateState={onUpdateState}
          onLogHealthAction={onLogHealthAction}
          onOpenDailyLog={() => setActiveTab('food')}
          initialDescription={scannerPrefill}
        />
      )}
      {activeTab === 'body' && (
        <BodyMetrics
          state={state}
          onUpdateState={onUpdateState}
          onSaveMeasurementNote={
            onSaveHealthNote
              ? (md) => onSaveHealthNote('health:measurements', `Замеры тела ${todayIsoDate()}`, md)
              : undefined
          }
        />
      )}
      {activeTab === 'face' && (
        <FaceAesthetics
          state={state}
          onUpdateState={onUpdateState}
          onLogHealthAction={onLogHealthAction}
          onSaveAuditNote={
            onSaveHealthNote
              ? (title, md) => onSaveHealthNote('health:audits', title, md)
              : undefined
          }
        />
      )}
      {activeTab === 'training' && (
        <WorkoutProtocols
          state={state}
          onUpdateState={onUpdateState}
          onLogHealthAction={onLogHealthAction}
          onSaveProtocolNote={
            onSaveHealthNote
              ? (md) => onSaveHealthNote('health:protocols', `Протокол тренировок ${todayIsoDate()}`, md)
              : undefined
          }
        />
      )}
    </div>
  );
}
