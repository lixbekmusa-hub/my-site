import {
  computeDailyTargets,
  getTodayLog,
  sumDailyMacros,
  type HealthState,
} from '../components/health/healthStorage';
import type { ProfileData } from '../components/profile/profileStorage';
import { todayIsoDate } from '../components/profile/profileStorage';
import type { GoalItem } from '../data/initialGoals';
import type { NoteRecord } from '../features/notes/notesTypes';
import type {
  ActivityCategory,
  ActivityEvent,
  DailyNoteDigest,
  DailyRankInfo,
  DailySummary,
} from '../types/daily';

export const DAILY_LOG_PREFIX = 'netguard_daily_log_';
export const DAILY_LOG_EVENT = 'netguard:daily-log';

function storageKeyFor(dateKey: string): string {
  return `${DAILY_LOG_PREFIX}${dateKey}`;
}

export function formatTimeLabel(timestamp: number): string {
  const date = new Date(timestamp);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
  date.setDate(date.getDate() + deltaDays);
  return todayIsoDate(date);
}

export function formatRuDateLabel(dateKey: string, now = new Date()): string {
  const today = todayIsoDate(now);
  if (dateKey === today) return 'Сегодня';
  const yesterday = shiftDateKey(today, -1);
  if (dateKey === yesterday) return 'Вчера';
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'short' });
}

function isValidEvent(value: unknown): value is ActivityEvent {
  if (!value || typeof value !== 'object') return false;
  const e = value as Partial<ActivityEvent>;
  return (
    typeof e.id === 'string' &&
    typeof e.timestamp === 'number' &&
    typeof e.timeLabel === 'string' &&
    typeof e.dateKey === 'string' &&
    typeof e.category === 'string' &&
    typeof e.title === 'string' &&
    typeof e.xpGained === 'number'
  );
}

export function getActivitiesForDate(dateKey: string): ActivityEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKeyFor(dateKey));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidEvent).sort((a, b) => b.timestamp - a.timestamp);
  } catch {
    return [];
  }
}

export function getTodayActivities(): ActivityEvent[] {
  return getActivitiesForDate(todayIsoDate());
}

export function logActivity(
  category: ActivityCategory,
  title: string,
  details = '',
  xpGained = 0,
  extra?: { noteId?: string; dateKey?: string; timestamp?: number },
): ActivityEvent {
  const timestamp = extra?.timestamp ?? Date.now();
  const dateKey = extra?.dateKey ?? todayIsoDate(new Date(timestamp));
  const event: ActivityEvent = {
    id: `${timestamp}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp,
    timeLabel: formatTimeLabel(timestamp),
    dateKey,
    category,
    title: title.trim().slice(0, 140),
    details: details.trim().slice(0, 280),
    xpGained: Math.max(0, Math.round(xpGained)),
    noteId: extra?.noteId,
  };

  if (typeof window !== 'undefined') {
    const current = getActivitiesForDate(dateKey);
    const next = [event, ...current].slice(0, 250);
    try {
      window.localStorage.setItem(storageKeyFor(dateKey), JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(DAILY_LOG_EVENT, { detail: event }));
    } catch {
      // Ignore storage quota issues cleanly.
    }
  }
  return event;
}

export function subscribeDailyLog(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = () => listener();
  window.addEventListener(DAILY_LOG_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(DAILY_LOG_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function computeDailyRank(input: {
  lessonsDoneToday: number;
  waterMl: number;
  waterTargetMl: number;
  goalsCompletedToday: number;
  fTierCount: number;
  morningStepsDone: number;
  notesCount: number;
  practiceEventsToday: number;
  totalEvents: number;
}): DailyRankInfo {
  const waterOk = input.waterMl >= input.waterTargetMl;
  const cleanNutrition = input.fTierCount === 0;

  let score = 0;
  score += Math.min(35, input.lessonsDoneToday * 12);
  score += Math.min(20, Math.round((input.waterMl / Math.max(1, input.waterTargetMl)) * 20));
  score += input.goalsCompletedToday > 0 ? 15 : 0;
  score += Math.min(12, input.morningStepsDone * 3);
  score += Math.min(10, input.notesCount * 5);
  score += Math.min(8, input.practiceEventsToday * 4);
  if (input.fTierCount > 0) score = Math.max(0, score - input.fTierCount * 12);
  score = Math.min(100, score);

  if (
    input.lessonsDoneToday >= 3 &&
    waterOk &&
    input.goalsCompletedToday >= 1 &&
    cleanNutrition
  ) {
    return {
      letter: 'S',
      title: 'S-Ранг · Легендарный день',
      subtitle: 'Закрыты уроки, норма воды, цель дня и чистое питание.',
      score: Math.max(92, score),
      accent: '#FEF08A',
    };
  }
  if (score >= 55 || (input.lessonsDoneToday >= 2 && waterOk)) {
    return {
      letter: 'A',
      title: 'A-Ранг · Продуктивный удар',
      subtitle: 'Мощный темп дня. Добей воду, цель или ещё урок для S-Ранга.',
      score,
      accent: '#F59E0B',
    };
  }
  if (score >= 20 || input.totalEvents > 0) {
    return {
      letter: 'B',
      title: 'B-Ранг · Штатный режим',
      subtitle: 'Начало положено. Закрой ещё пару ключевых чек-поинтов.',
      score,
      accent: '#34D399',
    };
  }
  return {
    letter: 'C',
    title: 'C-Ранг · День простоя / Восстановление',
    subtitle: 'Пока нет зафиксированных действий. Начни с +250 мл воды или 1 урока.',
    score: 0,
    accent: '#A8A29E',
  };
}

export function getDailyMetrics(input: {
  dateKey?: string;
  profile: ProfileData;
  healthState: HealthState;
  goals: readonly GoalItem[];
  notes: readonly NoteRecord[];
}): DailySummary {
  const todayKey = todayIsoDate();
  const dateKey = input.dateKey ?? todayKey;
  const isToday = dateKey === todayKey;
  const events = getActivitiesForDate(dateKey);

  const dayHealth = getTodayLog(input.healthState, dateKey);
  const macros = sumDailyMacros(dayHealth);
  const targets = computeDailyTargets(input.healthState.passport);

  const profileDay = input.profile.dailyActivity[dateKey];
  const logLessons = events.filter((e) => e.category === 'study').length;
  const lessonsDoneToday = Math.max(logLessons, profileDay?.lessons ?? 0);

  const practiceEventsToday = events.filter(
    (e) => e.category === 'practice' || e.category === 'command',
  ).length;
  const interviewToday = Math.max(
    events.filter((e) => e.category === 'interview').length,
    profileDay?.interviews ?? 0,
  );
  const setupChecksToday = events.filter((e) => e.category === 'setup').length;

  const weightForDay =
    input.healthState.weightHistory.find((entry) => entry.date === dateKey)?.weightKg ?? null;

  const notesUpdatedToday: DailyNoteDigest[] = input.notes
    .filter((note) => todayIsoDate(new Date(note.updatedAt)) === dateKey)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((note) => ({
      id: note.id,
      title: note.title,
      preview: note.body.replace(/[#*_`>[\]]/g, '').trim().slice(0, 140),
      wordCount: countWords(note.body),
      updatedAt: note.updatedAt,
    }));

  const totalWordsToday = notesUpdatedToday.reduce((sum, item) => sum + item.wordCount, 0);

  const goalsCompletedToday = input.goals.filter(
    (goal) => goal.done && goal.completedAt && todayIsoDate(new Date(goal.completedAt)) === dateKey,
  ).length;

  const dueToday = input.goals
    .filter((goal) => !goal.done && goal.deadline === dateKey)
    .sort((a, b) => a.priority.localeCompare(b.priority));
  const fallbackPriority = input.goals
    .filter((goal) => !goal.done && goal.deadline !== dateKey)
    .sort((a, b) => a.priority.localeCompare(b.priority) || a.deadline.localeCompare(b.deadline));
  const completedTodayList = input.goals.filter(
    (goal) => goal.done && goal.completedAt && todayIsoDate(new Date(goal.completedAt)) === dateKey,
  );
  const focusGoals = [...completedTodayList, ...dueToday, ...fallbackPriority].slice(0, 3);

  const xpFromEvents = events.reduce((sum, e) => sum + e.xpGained, 0);
  const xpFallback =
    (profileDay?.lessons ?? 0) * 100 +
    (profileDay?.interviews ?? 0) * 45 +
    (profileDay?.notes ?? 0) * 25;
  const xpToday = Math.max(xpFromEvents, xpFallback);

  const commandsLoggedToday = events.filter((e) => e.category === 'command');

  const rank = computeDailyRank({
    lessonsDoneToday,
    waterMl: dayHealth.waterMl,
    waterTargetMl: input.healthState.passport.waterTargetMl,
    goalsCompletedToday,
    fTierCount: macros.fTierCount,
    morningStepsDone: dayHealth.morningStepsDone.length,
    notesCount: notesUpdatedToday.length,
    practiceEventsToday,
    totalEvents: events.length + (profileDay ? profileDay.lessons + profileDay.checks + profileDay.interviews + profileDay.notes : 0),
  });

  return {
    dateKey,
    isToday,
    events,
    xpToday,
    lessonsDoneToday,
    practiceEventsToday,
    interviewToday,
    setupChecksToday,
    waterMl: dayHealth.waterMl,
    waterTargetMl: input.healthState.passport.waterTargetMl,
    foods: dayHealth.foods,
    kcal: macros.kcal,
    protein: macros.protein,
    fat: macros.fat,
    carbs: macros.carbs,
    targetKcal: targets.targetKcal,
    targetProtein: targets.proteinG,
    fTierCount: macros.fTierCount,
    morningStepsDone: dayHealth.morningStepsDone.length,
    eveningStepsDone: dayHealth.eveningStepsDone.length,
    workoutDone: dayHealth.workoutDone,
    sleepHours: dayHealth.sleepHours,
    saltyNight: dayHealth.saltyNight,
    weightKg: weightForDay,
    notesUpdatedToday,
    totalWordsToday,
    focusGoals,
    goalsCompletedToday,
    commandsLoggedToday,
    rank,
  };
}
