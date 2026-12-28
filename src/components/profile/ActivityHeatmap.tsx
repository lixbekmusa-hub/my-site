import { useMemo, useState } from 'react';
import { todayIsoDate, type DailyActivityEntry } from './profileStorage';

interface ActivityHeatmapProps {
  dailyActivity: Record<string, DailyActivityEntry>;
}

interface DayCell {
  iso: string;
  dateLabel: string;
  count: number;
  entry?: DailyActivityEntry;
  weekday: number;
}

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function activityCount(entry?: DailyActivityEntry): number {
  if (!entry) return 0;
  return entry.lessons + entry.notes + entry.checks + entry.interviews;
}

function heatLevelClass(count: number): string {
  if (count <= 0) return 'bg-warm-200/80 dark:bg-[#1F170E] border-warm-300/60 dark:border-white/[0.05]';
  if (count === 1) return 'bg-amber-200 dark:bg-amber-900/70 border-amber-300 dark:border-amber-700/60';
  if (count <= 3) return 'bg-amber-400 dark:bg-amber-600/80 border-amber-500 dark:border-amber-500/70';
  if (count <= 5) return 'bg-flame-500 dark:bg-amber-500 border-flame-600 dark:border-amber-400';
  return 'bg-flame-400 dark:bg-[#FEF08A] border-flame-600 dark:border-amber-300 shadow-[0_0_8px_rgba(245,158,11,0.45)]';
}

export function ActivityHeatmap({ dailyActivity }: ActivityHeatmapProps) {
  const [selectedDay, setSelectedDay] = useState<DayCell | null>(null);

  const { weeks, weekdayTotals, maxWeekday, totalActions } = useMemo(() => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const totalDays = 26 * 7; // 6 months
    const start = new Date(today);
    start.setDate(start.getDate() - (totalDays - 1));
    // Align start to Monday
    const shift = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - shift);

    const formatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
    const builtWeeks: DayCell[][] = [];
    const perWeekday = [0, 0, 0, 0, 0, 0, 0];
    let total = 0;

    const cursor = new Date(start);
    while (cursor <= today || builtWeeks.length < 26) {
      const col: DayCell[] = [];
      for (let d = 0; d < 7; d += 1) {
        const iso = todayIsoDate(cursor);
        const entry = dailyActivity[iso];
        const count = activityCount(entry);
        const weekday = (cursor.getDay() + 6) % 7;
        if (cursor <= today) {
          perWeekday[weekday] += count;
          total += count;
        }
        col.push({
          iso,
          dateLabel: formatter.format(cursor),
          count,
          entry,
          weekday,
        });
        cursor.setDate(cursor.getDate() + 1);
      }
      builtWeeks.push(col);
      if (builtWeeks.length >= 26 && cursor > today) break;
    }

    return {
      weeks: builtWeeks,
      weekdayTotals: perWeekday,
      maxWeekday: Math.max(1, ...perWeekday),
      totalActions: total,
    };
  }, [dailyActivity]);

  return (
    <div className="space-y-6">
      {/* Contribution Heatmap */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-warm-600 dark:text-amber-200/75 tabular-nums">
            Действий за последние 6 месяцев: <strong className="text-warm-900 dark:text-amber-200">{totalActions}</strong>
          </span>
          <div className="flex items-center gap-1.5 text-[11px] text-warm-500 dark:text-amber-200/60">
            <span>Меньше</span>
            {[0, 1, 2, 4, 6].map((lvl) => (
              <span
                key={lvl}
                aria-hidden="true"
                className={`inline-block w-3 h-3 rounded-[3px] border ${heatLevelClass(lvl)}`}
              />
            ))}
            <span>Больше</span>
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="inline-flex gap-1.5 min-w-max">
            <div className="grid grid-rows-7 gap-1.5 pr-1 text-[10px] text-warm-500 dark:text-amber-200/55 items-center select-none">
              {WEEKDAYS.map((day, idx) => (
                <span key={day} className="h-3.5 leading-3.5">
                  {idx % 2 === 0 ? day : ''}
                </span>
              ))}
            </div>
            {weeks.map((week, wIdx) => (
              <div key={wIdx} className="grid grid-rows-7 gap-1.5">
                {week.map((cell) => {
                  const selected = selectedDay?.iso === cell.iso;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => setSelectedDay((prev) => (prev?.iso === cell.iso ? null : cell))}
                      aria-label={`${cell.dateLabel}: ${cell.count} действий`}
                      title={`${cell.dateLabel}: ${cell.count} действий`}
                      className={`w-3.5 h-3.5 rounded-[3px] border transition-transform hover:scale-125 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${heatLevelClass(cell.count)} ${
                        selected ? 'ring-2 ring-amber-400 scale-125' : ''
                      }`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <div className="min-h-[2.75rem] px-3.5 py-2.5 rounded-xl border border-warm-200 dark:border-amber-500/20 bg-warm-100/70 dark:bg-[#18120B]/80 text-xs">
          {selectedDay ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-warm-900 dark:text-amber-100">
                {selectedDay.dateLabel}
              </span>
              {selectedDay.count > 0 && selectedDay.entry ? (
                <span className="text-warm-700 dark:text-amber-200/80 tabular-nums">
                  Уроки: {selectedDay.entry.lessons} · Заметки: {selectedDay.entry.notes} · Чек-лист: {selectedDay.entry.checks} · Собеседование: {selectedDay.entry.interviews}
                </span>
              ) : (
                <span className="text-warm-500 dark:text-amber-200/60">За этот день активности не записано.</span>
              )}
              {selectedDay.entry && selectedDay.entry.titles.length > 0 && (
                <div className="w-full text-[11px] text-warm-600 dark:text-amber-200/70">
                  {selectedDay.entry.titles.join(' · ')}
                </div>
              )}
            </div>
          ) : (
            <span className="text-warm-600 dark:text-amber-200/70">
              Нажмите на любую ячейку матрицы, чтобы посмотреть уроки и действия за эту дату.
            </span>
          )}
        </div>
      </div>

      {/* Weekday Efficiency Bars */}
      <div className="space-y-2.5 pt-2 border-t border-warm-200/80 dark:border-white/[0.07]">
        <div className="text-xs font-semibold text-warm-800 dark:text-amber-100">
          Активность по дням недели
        </div>
        <div className="grid grid-cols-7 gap-2 items-end h-24">
          {WEEKDAYS.map((day, idx) => {
            const val = weekdayTotals[idx];
            const pct = val === 0 ? 6 : Math.max(12, Math.round((val / maxWeekday) * 100));
            return (
              <div key={day} className="flex flex-col items-center justify-end gap-1.5 h-full">
                <span className="text-[10px] font-mono text-warm-500 dark:text-amber-200/60 tabular-nums">
                  {val}
                </span>
                <div className="w-full max-w-[2.25rem] flex-1 flex items-end">
                  <div
                    className={`w-full rounded-t-md transition-all duration-300 ${
                      val > 0
                        ? 'bg-gradient-to-t from-flame-600 via-amber-500 to-flame-300 dark:from-amber-600 dark:via-amber-400 dark:to-[#FEF08A]'
                        : 'bg-warm-200 dark:bg-white/[0.07]'
                    }`}
                    style={{ height: `${pct}%` }}
                    title={`${day}: ${val}`}
                  />
                </div>
                <span className="text-[11px] font-medium text-warm-600 dark:text-amber-200/75">
                  {day}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
