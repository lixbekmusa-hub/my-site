import { useMemo } from 'react';
import { CalendarDays } from 'lucide-react';
import type { HealthState } from '../health/healthStorage';
import type { ProfileData } from '../profile/profileStorage';
import { buildStreakHeatmap } from '../../services/healthAnalytics';
import { ObsidianPanel } from '../ui/ObsidianUI';

interface StreakHeatmapCardProps {
  healthState: HealthState;
  profile: ProfileData;
  onSelectDate?: (dateKey: string) => void;
}

export function StreakHeatmapCard({
  healthState,
  profile,
  onSelectDate,
}: StreakHeatmapCardProps) {
  const days = useMemo(
    () => buildStreakHeatmap(healthState, profile, 30),
    [healthState, profile],
  );

  const colorFor = (score: number) => {
    if (score >= 4) return 'bg-emerald-400 border-emerald-300/60';
    if (score === 3) return 'bg-emerald-500/75 border-emerald-400/50';
    if (score === 2) return 'bg-amber-500/60 border-amber-400/40';
    if (score === 1) return 'bg-amber-500/25 border-amber-400/25';
    return 'bg-warm-200/70 dark:bg-white/[0.05] border-warm-300/50 dark:border-white/10';
  };

  return (
    <ObsidianPanel padding="md" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-xs font-bold text-warm-900 dark:text-amber-50">
          <CalendarDays size={15} className="text-amber-400" aria-hidden="true" />
          <span>Календарь дисциплины (30 дней)</span>
        </div>
        <div className="text-[10px] font-mono text-warm-500 dark:text-amber-200/60">
          Вода · Чистое питание · Сон/Спорт · Урок
        </div>
      </div>

      <div className="grid grid-cols-10 sm:grid-cols-[repeat(15,minmax(0,1fr))] gap-1.5" role="list" aria-label="Последние 30 дней">
        {days.map((d) => (
          <button
            key={d.date}
            type="button"
            onClick={() => onSelectDate?.(d.date)}
            title={`${d.date}: ${d.score}/4 (${[
              d.waterOk ? 'вода' : null,
              d.cleanFood ? 'питание' : null,
              d.workout ? 'спорт' : d.sleepOk ? 'сон 7+' : null,
              d.lessonDone ? 'урок' : null,
            ].filter(Boolean).join(', ') || 'нет отметок'})`}
            className={`aspect-square rounded-md border transition-transform hover:scale-110 cursor-pointer ${colorFor(d.score)}`}
            aria-label={`${d.date}: ${d.score} из 4`}
          />
        ))}
      </div>
    </ObsidianPanel>
  );
}
