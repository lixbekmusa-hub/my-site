/**
 * Pure analytics helpers connecting nutrition, hydration, sodium, sleep,
 * workouts, weight, tape measurements, and face audits across NetGuard.
 */
import type { HealthState } from '../components/health/healthStorage';
import { getTodayLog, sumDailyMacros } from '../components/health/healthStorage';
import { computeCurrentStreak, todayIsoDate, type ProfileData } from '../components/profile/profileStorage';
import type { GoalItem } from '../data/initialGoals';

export interface EdemaContext48h {
  riskLevel: 'low' | 'medium' | 'high';
  score: number; // 0..100 (higher = more bloat risk)
  sodiumAvgMg: number;
  waterAvgMl: number;
  sleepAvgHours: number;
  saltyNights: number;
  fTierItems: number;
  factors: string[];
  summary: string;
}

export function shiftIsoDays(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y || 2027, (m || 1) - 1, d || 1, 12, 0, 0);
  dt.setDate(dt.getDate() + deltaDays);
  return todayIsoDate(dt);
}

/**
 * Evaluates 48-hour physiological bloat factors affecting face audit sharpness.
 */
export function computeEdemaContext48h(state: HealthState, dateKey = todayIsoDate()): EdemaContext48h {
  const keys = [dateKey, shiftIsoDays(dateKey, -1)];
  let sodiumSum = 0;
  let waterSum = 0;
  let sleepSum = 0;
  let sleepDays = 0;
  let saltyNights = 0;
  let fTierItems = 0;

  for (const k of keys) {
    const log = getTodayLog(state, k);
    const m = sumDailyMacros(log);
    sodiumSum += m.sodiumMg;
    waterSum += log.waterMl;
    fTierItems += m.fTierCount;
    if (log.saltyNight) saltyNights += 1;
    if (log.sleepHours > 0) {
      sleepSum += log.sleepHours;
      sleepDays += 1;
    }
  }

  const sodiumAvgMg = Math.round(sodiumSum / keys.length);
  const waterAvgMl = Math.round(waterSum / keys.length);
  const sleepAvgHours = sleepDays > 0 ? Math.round((sleepSum / sleepDays) * 10) / 10 : 0;
  const waterTarget = Math.max(1500, state.passport.waterTargetMl);

  let score = 0;
  const factors: string[] = [];

  if (saltyNights > 0) {
    score += saltyNights * 28;
    factors.push(`Солёное на ночь: ${saltyNights}/2 дн.`);
  }
  if (sodiumAvgMg >= 2600) {
    score += 28;
    factors.push(`Высокий натрий: ~${sodiumAvgMg} мг/дн.`);
  } else if (sodiumAvgMg >= 1900) {
    score += 12;
    factors.push(`Повышенный натрий: ~${sodiumAvgMg} мг/дн.`);
  }
  if (waterAvgMl > 0 && waterAvgMl < waterTarget * 0.7) {
    score += 20;
    factors.push(`Мало воды: ${(waterAvgMl / 1000).toFixed(1)} / ${(waterTarget / 1000).toFixed(1)} л`);
  }
  if (sleepAvgHours > 0 && sleepAvgHours < 6.5) {
    score += 22;
    factors.push(`Недосып: ${sleepAvgHours} ч`);
  }
  if (fTierItems > 0) {
    score += Math.min(20, fTierItems * 8);
    factors.push(`F-Tier / сахар: ${fTierItems} поз.`);
  }

  score = Math.min(100, score);
  const riskLevel: EdemaContext48h['riskLevel'] =
    score >= 55 ? 'high' : score >= 25 ? 'medium' : 'low';

  const summary =
    riskLevel === 'high'
      ? 'Высокий риск временной отёчности — AI-оценка овала и DE-BLOAT может быть занижена относительно костной базы.'
      : riskLevel === 'medium'
        ? 'Умеренные факторы задержки жидкости за 48 ч — учитывайте это при сравнении ДО/ПОСЛЕ.'
        : 'Фон за 48 ч чистый: оптимальное время для эталонного фото-аудита лица.';

  return {
    riskLevel,
    score,
    sodiumAvgMg,
    waterAvgMl,
    sleepAvgHours,
    saltyNights,
    fTierItems,
    factors,
    summary,
  };
}

export interface PeriodMetricsSummary {
  label: string;
  startDate: string;
  endDate: string;
  days: number;
  activeDays: number;
  avgKcal: number;
  avgProtein: number;
  avgSodiumMg: number;
  avgWaterMl: number;
  avgSleepHours: number;
  workouts: number;
  saltyNights: number;
  cleanDays: number;
  fTierCount: number;
  avgWeightKg: number | null;
  avgFaceScore: number | null;
}

export function summarizePeriod(
  state: HealthState,
  endDate: string,
  days: number,
  label: string,
): PeriodMetricsSummary {
  const startDate = shiftIsoDays(endDate, -(days - 1));
  let kcalSum = 0;
  let proteinSum = 0;
  let sodiumSum = 0;
  let waterSum = 0;
  let sleepSum = 0;
  let sleepDays = 0;
  let activeDays = 0;
  let workouts = 0;
  let saltyNights = 0;
  let cleanDays = 0;
  let fTierCount = 0;

  for (let i = 0; i < days; i += 1) {
    const k = shiftIsoDays(startDate, i);
    const log = state.dailyLogs[k];
    if (!log) continue;
    const m = sumDailyMacros(log);
    const hasData = m.kcal > 0 || log.waterMl > 0 || log.sleepHours > 0 || log.workoutDone;
    if (hasData) activeDays += 1;
    if (m.kcal > 0 || log.waterMl > 0) {
      kcalSum += m.kcal;
      proteinSum += m.protein;
      sodiumSum += m.sodiumMg;
      waterSum += log.waterMl;
    }
    if (log.foods.length > 0 && m.fTierCount === 0) cleanDays += 1;
    fTierCount += m.fTierCount;
    if (log.workoutDone) workouts += 1;
    if (log.saltyNight) saltyNights += 1;
    if (log.sleepHours > 0) {
      sleepSum += log.sleepHours;
      sleepDays += 1;
    }
  }

  const weights = state.weightHistory.filter((w) => w.date >= startDate && w.date <= endDate);
  const avgWeightKg = weights.length > 0
    ? Math.round((weights.reduce((s, w) => s + w.weightKg, 0) / weights.length) * 10) / 10
    : null;

  const audits = state.audits.filter((a) => {
    const d = a.analyzedAt.slice(0, 10);
    return d >= startDate && d <= endDate;
  });
  const avgFaceScore = audits.length > 0
    ? Math.round((audits.reduce((s, a) => s + a.overallScore, 0) / audits.length) * 10) / 10
    : null;

  const denom = Math.max(1, activeDays);
  return {
    label,
    startDate,
    endDate,
    days,
    activeDays,
    avgKcal: activeDays > 0 ? Math.round(kcalSum / denom) : 0,
    avgProtein: activeDays > 0 ? Math.round(proteinSum / denom) : 0,
    avgSodiumMg: activeDays > 0 ? Math.round(sodiumSum / denom) : 0,
    avgWaterMl: activeDays > 0 ? Math.round(waterSum / denom) : 0,
    avgSleepHours: sleepDays > 0 ? Math.round((sleepSum / sleepDays) * 10) / 10 : 0,
    workouts,
    saltyNights,
    cleanDays,
    fTierCount,
    avgWeightKg,
    avgFaceScore,
  };
}

export function computePeriodComparison(
  state: HealthState,
  windowDays: 7 | 14 = 7,
  todayKey = todayIsoDate(),
): { current: PeriodMetricsSummary; previous: PeriodMetricsSummary } {
  const current = summarizePeriod(state, todayKey, windowDays, `Последние ${windowDays} дн.`);
  const prevEnd = shiftIsoDays(todayKey, -windowDays);
  const previous = summarizePeriod(state, prevEnd, windowDays, `Предыдущие ${windowDays} дн.`);
  return { current, previous };
}

export interface StreakDayPoint {
  date: string;
  waterOk: boolean;
  cleanFood: boolean;
  workout: boolean;
  sleepOk: boolean;
  lessonDone: boolean;
  score: number; // 0..4 intensity
}

export function buildStreakHeatmap(
  state: HealthState,
  profile: ProfileData,
  days = 30,
  todayKey = todayIsoDate(),
): StreakDayPoint[] {
  const targetWater = Math.max(1500, state.passport.waterTargetMl);
  const out: StreakDayPoint[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = shiftIsoDays(todayKey, -i);
    const log = state.dailyLogs[date];
    const pDay = profile.dailyActivity[date];
    const waterOk = (log?.waterMl ?? 0) >= targetWater;
    const macros = log ? sumDailyMacros(log) : null;
    const cleanFood = Boolean(log && log.foods.length > 0 && (macros?.fTierCount ?? 0) === 0);
    const workout = Boolean(log?.workoutDone);
    const sleepOk = (log?.sleepHours ?? 0) >= 7;
    const lessonDone = (pDay?.lessons ?? 0) > 0;
    const score =
      (waterOk ? 1 : 0) +
      (cleanFood ? 1 : 0) +
      (workout || sleepOk ? 1 : 0) +
      (lessonDone ? 1 : 0);
    out.push({ date, waterOk, cleanFood, workout, sleepOk, lessonDone, score });
  }
  return out;
}

export function buildWeeklyReviewSnapshot(input: {
  healthState: HealthState;
  profile: ProfileData;
  goals: readonly GoalItem[];
  todayKey?: string;
}) {
  const todayKey = input.todayKey ?? todayIsoDate();
  const cmp = computePeriodComparison(input.healthState, 7, todayKey);
  let lessons7d = 0;
  let interviews7d = 0;
  let notes7d = 0;
  for (let i = 0; i < 7; i += 1) {
    const k = shiftIsoDays(todayKey, -i);
    const d = input.profile.dailyActivity[k];
    if (!d) continue;
    lessons7d += d.lessons ?? 0;
    interviews7d += d.interviews ?? 0;
    notes7d += d.notes ?? 0;
  }
  const doneGoals7d = input.goals.filter(
    (g) => g.done && g.completedAt && todayIsoDate(new Date(g.completedAt)) >= shiftIsoDays(todayKey, -6),
  );
  const activeGoals = input.goals.filter((g) => !g.done).slice(0, 6);

  return {
    period: `${cmp.current.startDate} .. ${cmp.current.endDate}`,
    thisWeek: cmp.current,
    previousWeek: cmp.previous,
    edema48h: computeEdemaContext48h(input.healthState, todayKey),
    study: {
      lessons7d,
      interviews7d,
      notes7d,
      streakDays: computeCurrentStreak(input.profile.dailyActivity),
    },
    goals: {
      completedThisWeek: doneGoals7d.map((g) => g.title),
      activeTop: activeGoals.map((g) => ({ title: g.title, progress: g.progress, deadline: g.deadline })),
    },
    latestFaceAudits: input.healthState.audits.slice(0, 4).map((a) => ({
      date: a.analyzedAt.slice(0, 10),
      overallScore: a.overallScore,
      edemaScore: a.edemaScore,
      jawlineScore: a.jawlineScore,
      tier: a.tier,
    })),
    passport: {
      goal: input.healthState.passport.goal,
      currentWeightKg: input.healthState.passport.currentWeightKg,
      targetWeightKg: input.healthState.passport.targetWeightKg,
      waterTargetMl: input.healthState.passport.waterTargetMl,
    },
  };
}
