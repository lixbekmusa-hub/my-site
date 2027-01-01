import type { FoodTier } from '../../data/foodCatalog';
import { todayIsoDate } from '../profile/profileStorage';
import { safeSetLocalStorage } from '../../services/storageQuotaGuard';

export const HEALTH_STORAGE_KEY = 'netguard_health_v1';

export type Somatotype = 'ectomorph' | 'mesomorph' | 'endomorph';
export type ActivityLevel = 'low' | 'moderate' | 'high';
export type PhysiqueGoal = 'cut' | 'maintain' | 'bulk';

export interface FoodLogEntry {
  id: string;
  foodId: string;
  name: string;
  tier: FoodTier;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  grams: number;
  timestamp: number;
  sodiumMg?: number;
  fiber?: number;
  sugar?: number;
  source?: 'catalog' | 'ai-scan';
  bloatRisk?: 'low' | 'medium' | 'high';
}

export interface DailyHealthLog {
  foods: FoodLogEntry[];
  waterMl: number;
  saltyNight: boolean;
  morningStepsDone: string[];
  eveningStepsDone: string[];
  workoutDone: boolean;
  sleepHours: number;
}

export interface WeightEntry {
  id: string;
  date: string; // YYYY-MM-DD
  weightKg: number;
}

export interface TapeMeasurementEntry {
  id: string;
  date: string; // YYYY-MM-DD
  neckCm: number;
  chestCm: number;
  bicepsCm: number;
  waistCm: number;
  hipsCm: number;
}

export interface BodyPassport {
  heightCm: number;
  currentWeightKg: number;
  targetWeightKg: number;
  bodyFatPercent: number;
  age: number;
  somatotype: Somatotype;
  activity: ActivityLevel;
  goal: PhysiqueGoal;
  waterTargetMl: number;
}

export interface FaceAuditObservation {
  edema: string;
  jawline: string;
  posture: string;
  skinAndSymmetry: string;
}

export interface FaceAuditPlanTask {
  title: string;
  action: string;
  category: 'вода' | 'сон' | 'лимфодренаж' | 'осанка' | 'питание';
  done?: boolean;
}

export type BiometricMetricId =
  | 'debloat'
  | 'jawline'
  | 'jawline_ramus'
  | 'eyes'
  | 'orbital_vector'
  | 'midface'
  | 'posture'
  | 'neck_cervical'
  | 'skin'
  | 'dermal_matrix';

export type BiometricMetricStatus = 'good' | 'warning' | 'danger';
export type AestheticTier =
  | 'Sub 3'
  | 'Sub 5'
  | 'LTN'
  | 'MTN'
  | 'HTN'
  | 'Chad'
  | 'True Adam'
  | 'Sub-5'
  | 'Chadlite'
  | 'Chad / Ascended';

export interface MorphologyBreakdown {
  facialThirds: string;
  canthalTilt: string;
  gonialAngleEst: string;
  fwhrRatio: string;
}

export interface DeepPhysiologicalAnalysis {
  boneVsFat: string;
  fluidRetentionEtiology: string;
  postureImpact: string;
}

export interface BiometricMetricItem {
  id: BiometricMetricId;
  name: string;
  score: number; // 0..10
  status: BiometricMetricStatus;
  verdict: string;
  findings?: string;
  physiologicalCause?: string;
}

export interface SystemDiagnosticItem {
  system: string;
  cause: string;
  mechanism: string;
  fix: string;
}

export interface AscendProtocolStep {
  area: string;
  timeframe?: string;
  action: string;
  impact?: string;
  done?: boolean;
}

export type DeficiencyZoneId =
  | 'orbital'
  | 'midface_edema'
  | 'jawline_ramus'
  | 'chin_projection'
  | 'neck_fhp'
  | 'skin_dermal'
  | 'asymmetry';

export type DeficiencyPriority = 'critical' | 'moderate' | 'minor';

export interface DeficiencyZoneItem {
  zone: DeficiencyZoneId;
  priority: DeficiencyPriority;
  title: string;
  reason: string;
  mechanism: string;
  fix: string;
}

export interface GroomingAdvice {
  hairstyle: string;
  beard: string;
  eyebrows: string;
}

export interface FaceAuditRecord {
  id: string;
  photoId: string;
  photoIds?: string[];
  anglesUsed?: Array<'front' | 'left' | 'right'>;
  sourceLabel?: string;
  weekKey: string;
  angle: 'front' | 'left' | 'right';
  analyzedAt: string;
  model: string;
  routeMeta?: import('../../services/aiRouterClient').AiRouteMeta;
  edemaScore: number; // 0..10 (lower = better, derived as 10 - debloat for legacy achievements)
  jawlineScore: number; // 0..10
  postureScore: number; // 0..10
  skinScore: number; // 0..10
  symmetryScore: number; // 0..10
  overallScore: number; // 0..10
  potentialScore?: number; // 0..10
  confidence?: number; // 0..100
  tier?: AestheticTier | string;
  potentialTier?: string;
  focalLengthWarning?: string;
  morphologyBreakdown?: MorphologyBreakdown;
  deepAnalysis?: DeepPhysiologicalAnalysis;
  systemDiagnostics?: SystemDiagnosticItem[];
  deficiencyZones?: DeficiencyZoneItem[];
  groomingAdvice?: GroomingAdvice;
  biometrics3D?: import('../../services/faceBiometrics3D').Biometrics3D;
  usedBiometrics3D?: boolean;
  phase2Status?: 'pending' | 'complete' | 'failed';
  phase2Error?: string;
  summary: string;
  metrics?: BiometricMetricItem[];
  ascendProtocol?: AscendProtocolStep[];
  observations: FaceAuditObservation;
  sevenDayPlan: FaceAuditPlanTask[];
  photoLimitNote: string;
}

export type FaceCompareVerdict = 'improved' | 'no_change' | 'regressed' | 'inconclusive';

export interface FaceCompareMetricDelta {
  id: BiometricMetricId;
  name: string;
  beforeScore: number;
  afterScore: number;
  delta: number;
  status: 'improved' | 'stable' | 'worsened';
  observation: string;
}

export interface FaceCompareKeyChange {
  area: string;
  change: string;
  likelyCause: string;
}

export interface FaceCompareRecord {
  id: string;
  beforePhotoId: string;
  afterPhotoId: string;
  beforePhotoIds?: string[];
  afterPhotoIds?: string[];
  beforeDate: string;
  afterDate: string;
  beforeDateKey?: string;
  afterDateKey?: string;
  daysBetween: number;
  angle: 'front' | 'left' | 'right';
  anglesCount?: number;
  anglesUsed?: string[];
  missingAngles?: string[];
  analyzedAt: string;
  model: string;
  verdict: FaceCompareVerdict;
  headline: string;
  confidence: number;
  shootingConditions: {
    comparable: boolean;
    lightingDeltaNote: string;
    poseDeltaNote: string;
    warning: string;
  };
  overallScoreBefore: number;
  overallScoreAfter: number;
  deltaScore: number;
  summary: string;
  metricsDelta: FaceCompareMetricDelta[];
  keyChanges: FaceCompareKeyChange[];
  nextSteps: string[];
}

export interface MealTemplateItem {
  id: string;
  name: string;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  sodiumMg?: number;
  grams?: number;
  tier: FoodTier;
}

export interface HealthState {
  version: 1;
  passport: BodyPassport;
  dailyLogs: Record<string, DailyHealthLog>;
  weightHistory: WeightEntry[];
  measurements: TapeMeasurementEntry[];
  exerciseWeights: Record<string, number>;
  audits: FaceAuditRecord[];
  comparisons?: FaceCompareRecord[];
  foodScanHistory?: import('../../services/foodScanService').FoodScanHistoryItem[];
  mealTemplates?: MealTemplateItem[];
  strictness: 'strict' | 'balanced';
}

export interface BodySkillAxis {
  id: string;
  label: string;
  shortLabel: string;
  value: number; // 0..100
  detail: string;
  hint: string;
}

export interface HealthAchievement {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  progressText: string;
}

export function emptyDailyLog(): DailyHealthLog {
  return {
    foods: [],
    waterMl: 0,
    saltyNight: false,
    morningStepsDone: [],
    eveningStepsDone: [],
    workoutDone: false,
    sleepHours: 0,
  };
}

export function defaultHealthState(): HealthState {
  return {
    version: 1,
    passport: {
      heightCm: 178,
      currentWeightKg: 76,
      targetWeightKg: 74,
      bodyFatPercent: 16,
      age: 24,
      somatotype: 'mesomorph',
      activity: 'moderate',
      goal: 'cut',
      waterTargetMl: 3000,
    },
    dailyLogs: {},
    weightHistory: [],
    measurements: [],
    exerciseWeights: {},
    audits: [],
    strictness: 'strict',
  };
}

export function loadHealthState(): HealthState {
  try {
    const raw = window.localStorage.getItem(HEALTH_STORAGE_KEY);
    if (!raw) return defaultHealthState();
    const parsed = JSON.parse(raw) as Partial<HealthState>;
    const base = defaultHealthState();
    return {
      version: 1,
      passport: parsed.passport && typeof parsed.passport === 'object'
        ? { ...base.passport, ...parsed.passport }
        : base.passport,
      dailyLogs: parsed.dailyLogs && typeof parsed.dailyLogs === 'object' ? parsed.dailyLogs : {},
      weightHistory: Array.isArray(parsed.weightHistory) ? parsed.weightHistory : [],
      measurements: Array.isArray(parsed.measurements) ? parsed.measurements : [],
      exerciseWeights: parsed.exerciseWeights && typeof parsed.exerciseWeights === 'object' ? parsed.exerciseWeights : {},
      audits: Array.isArray(parsed.audits) ? parsed.audits : [],
      comparisons: Array.isArray(parsed.comparisons) ? parsed.comparisons : [],
      foodScanHistory: Array.isArray(parsed.foodScanHistory) ? parsed.foodScanHistory : [],
      mealTemplates: Array.isArray(parsed.mealTemplates) ? parsed.mealTemplates : [],
      strictness: parsed.strictness === 'balanced' ? 'balanced' : 'strict',
    };
  } catch {
    return defaultHealthState();
  }
}

export function saveHealthState(state: HealthState): void {
  safeSetLocalStorage(HEALTH_STORAGE_KEY, JSON.stringify(state));
}

export function getTodayLog(state: HealthState, dateKey = todayIsoDate()): DailyHealthLog {
  return state.dailyLogs[dateKey] ?? emptyDailyLog();
}

export function sumDailyMacros(log: DailyHealthLog): {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  sodiumMg: number;
  fTierCount: number;
  cleanCount: number;
} {
  let kcal = 0;
  let protein = 0;
  let fat = 0;
  let carbs = 0;
  let sodiumMg = 0;
  let fTierCount = 0;
  let cleanCount = 0;
  for (const item of log.foods) {
    kcal += item.kcal;
    protein += item.protein;
    fat += item.fat;
    carbs += item.carbs;
    sodiumMg += item.sodiumMg ?? 0;
    if (item.tier === 'F') fTierCount += 1;
    if (item.tier === 'S' || item.tier === 'A') cleanCount += 1;
  }
  return {
    kcal: Math.round(kcal),
    protein: Math.round(protein * 10) / 10,
    fat: Math.round(fat * 10) / 10,
    carbs: Math.round(carbs * 10) / 10,
    sodiumMg: Math.round(sodiumMg),
    fTierCount,
    cleanCount,
  };
}

export function computeBmi(weightKg: number, heightCm: number): number {
  const h = heightCm / 100;
  if (h <= 0 || weightKg <= 0) return 0;
  return Math.round((weightKg / (h * h)) * 10) / 10;
}

export function computeBmr(passport: BodyPassport): number {
  // Mifflin-St Jeor (male baseline; editable age/height/weight)
  const raw = 10 * passport.currentWeightKg + 6.25 * passport.heightCm - 5 * passport.age + 5;
  return Math.max(1000, Math.round(raw));
}

export function computeDailyTargets(passport: BodyPassport): {
  bmr: number;
  tdee: number;
  targetKcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
} {
  const bmr = computeBmr(passport);
  const mult = passport.activity === 'high' ? 1.72 : passport.activity === 'moderate' ? 1.52 : 1.3;
  const tdee = Math.round(bmr * mult);
  const targetKcal =
    passport.goal === 'cut'
      ? Math.max(1400, tdee - 380)
      : passport.goal === 'bulk'
        ? tdee + 280
        : tdee;
  const proteinG = Math.round(passport.currentWeightKg * 2.0);
  const fatG = Math.round(passport.currentWeightKg * 0.9);
  const carbsG = Math.max(50, Math.round((targetKcal - proteinG * 4 - fatG * 9) / 4));
  return { bmr, tdee, targetKcal, proteinG, fatG, carbsG };
}

export function buildWeightTrend(
  entries: readonly WeightEntry[],
  windowDays: 30 | 180,
): Array<{ date: string; weightKg: number; avg: number }> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - windowDays);
  const cutoffIso = todayIsoDate(cutoff);
  const sorted = [...entries]
    .filter((entry) => entry.date >= cutoffIso)
    .sort((a, b) => a.date.localeCompare(b.date));
  return sorted.map((entry, idx) => {
    const start = Math.max(0, idx - 2);
    const slice = sorted.slice(start, idx + 1);
    const avg = slice.reduce((acc, item) => acc + item.weightKg, 0) / slice.length;
    return {
      date: entry.date,
      weightKg: entry.weightKg,
      avg: Math.round(avg * 10) / 10,
    };
  });
}

function lastNDates(count: number, now = new Date()): string[] {
  const list: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    list.push(todayIsoDate(d));
  }
  return list;
}

export function computeWaterStreak(state: HealthState): number {
  const target = Math.max(1500, state.passport.waterTargetMl);
  let streak = 0;
  const cursor = new Date();
  const todayDone = (state.dailyLogs[todayIsoDate(cursor)]?.waterMl ?? 0) >= target;
  if (!todayDone) cursor.setDate(cursor.getDate() - 1);
  while (streak < 365) {
    const key = todayIsoDate(cursor);
    const log = state.dailyLogs[key];
    if (!log || log.waterMl < target) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function computeSugarFreeDays(state: HealthState, days = 7): number {
  const dates = lastNDates(days);
  let cleanDays = 0;
  for (const key of dates) {
    const log = state.dailyLogs[key];
    if (!log || log.foods.length === 0) continue;
    const hasF = log.foods.some((f) => f.tier === 'F');
    if (!hasF) cleanDays += 1;
  }
  return cleanDays;
}

export function computeBodyRadarAxes(state: HealthState): BodySkillAxis[] {
  const today = getTodayLog(state);
  const macros = sumDailyMacros(today);
  const targets = computeDailyTargets(state.passport);
  const waterPct = Math.min(100, Math.round((today.waterMl / Math.max(1, state.passport.waterTargetMl)) * 100));

  const nutritionScore = today.foods.length === 0
    ? 0
    : Math.max(
        0,
        Math.min(
          100,
          Math.round(
            Math.min(1, macros.protein / Math.max(1, targets.proteinG)) * 65 +
              (macros.fTierCount === 0 ? 35 : Math.max(0, 35 - macros.fTierCount * 15)),
          ),
        ),
      );

  const latestAudit = state.audits[0];
  const postureFromAudit = latestAudit
    ? Math.round(((latestAudit.jawlineScore + latestAudit.postureScore) / 2) * 10)
    : 0;
  const protocolBonus = Math.round(((today.morningStepsDone.length + today.eveningStepsDone.length) / 8) * 100);
  const ovalScore = latestAudit ? Math.round((postureFromAudit * 0.65) + (protocolBonus * 0.35)) : protocolBonus;

  const weekDates = lastNDates(7);
  const workoutsWeek = weekDates.filter((d) => state.dailyLogs[d]?.workoutDone).length;
  const strengthScore = Math.min(100, Math.round((workoutsWeek / 3) * 100));

  const loggedSleepDays = weekDates.map((d) => state.dailyLogs[d]?.sleepHours ?? 0).filter((h) => h > 0);
  const avgSleep = loggedSleepDays.length
    ? loggedSleepDays.reduce((a, b) => a + b, 0) / loggedSleepDays.length
    : 0;
  const sleepScore = avgSleep > 0 ? Math.min(100, Math.round((avgSleep / 8) * 100)) : 0;

  const cleanDays = computeSugarFreeDays(state, 7);
  const cleanStreakScore = Math.min(100, Math.round((cleanDays / 7) * 100));

  return [
    {
      id: 'nutrition',
      label: 'Режим питания (БЖУ)',
      shortLabel: 'БЖУ',
      value: nutritionScore,
      detail: `${macros.protein} / ${targets.proteinG} г белка`,
      hint: 'Белковая норма и отсутствие F-Tier сегодня',
    },
    {
      id: 'hydration',
      label: 'Гидратация',
      shortLabel: 'Вода',
      value: waterPct,
      detail: `${(today.waterMl / 1000).toFixed(2)} / ${(state.passport.waterTargetMl / 1000).toFixed(1)} л`,
      hint: 'Суточная норма чистой воды',
    },
    {
      id: 'oval',
      label: 'Овал лица / Осанка',
      shortLabel: 'Осанка',
      value: ovalScore,
      detail: latestAudit ? `Аудит ${latestAudit.overallScore.toFixed(1)}/10` : `${today.morningStepsDone.length + today.eveningStepsDone.length}/8 шагов`,
      hint: 'Протоколы де-паффинга и AI-аудиты',
    },
    {
      id: 'strength',
      label: 'Сила / Тренировки',
      shortLabel: 'Сила',
      value: strengthScore,
      detail: `${workoutsWeek} / 3 за 7 дн.`,
      hint: 'Выполненные силовые тренировки за неделю',
    },
    {
      id: 'sleep',
      label: 'Сон / Восстановление',
      shortLabel: 'Сон',
      value: sleepScore,
      detail: avgSleep > 0 ? `${avgSleep.toFixed(1)} ч в среднем` : 'Нет записей сна',
      hint: 'Средний сон за последние 7 дней (цель 8 ч)',
    },
    {
      id: 'sugarfree',
      label: 'Стрик без сахара',
      shortLabel: 'Чистота',
      value: cleanStreakScore,
      detail: `${cleanDays} / 7 чистых дн.`,
      hint: 'Дней без F-Tier продуктов за неделю',
    },
  ];
}

export function computeCyberAthleteBonus(
  state: HealthState,
  studyActiveToday: boolean,
): { active: boolean; multiplier: number; label: string } {
  const today = getTodayLog(state);
  const waterOk = today.waterMl >= state.passport.waterTargetMl;
  const morningOk = today.morningStepsDone.length >= 4;
  const active = studyActiveToday && waterOk && morningOk;
  return {
    active,
    multiplier: active ? 1.15 : 1,
    label: active ? 'Кибер-Атлет: +15% к скорости прокачки' : 'Закройте урок, норму воды и утренний протокол для +15%',
  };
}

export function computeHealthAchievements(state: HealthState): HealthAchievement[] {
  const waterStreak = computeWaterStreak(state);
  const cleanDays = computeSugarFreeDays(state, 7);

  // Check 3 consecutive audits with declining edemaScore (e.g., older >= newer >= newest)
  const orderedAudits = [...state.audits].sort((a, b) => a.analyzedAt.localeCompare(b.analyzedAt));
  let decreasingStreak = 0;
  for (let i = 2; i < orderedAudits.length; i += 1) {
    const a = orderedAudits[i - 2];
    const b = orderedAudits[i - 1];
    const c = orderedAudits[i];
    if (b.edemaScore < a.edemaScore && c.edemaScore < b.edemaScore) {
      decreasingStreak = 3;
      break;
    }
  }
  const sculptorUnlocked = decreasingStreak >= 3;

  return [
    {
      id: 'jaw-sculptor',
      title: 'Скульптор челюсти',
      description: '3 AI-аудита подряд с уменьшением индекса отёчности.',
      unlocked: sculptorUnlocked,
      progressText: sculptorUnlocked ? 'Открыто' : `${Math.min(3, state.audits.length)} / 3 ауд.`,
    },
    {
      id: 'water-balance',
      title: 'Водный баланс',
      description: '7 дней подряд закрывать суточную норму чистой воды.',
      unlocked: waterStreak >= 7,
      progressText: `${Math.min(7, waterStreak)} / 7 дн.`,
    },
    {
      id: 'clean-diet',
      title: 'Чистый рацион',
      description: '0 срывов на F-Tier продукты за 7 записанных дней.',
      unlocked: cleanDays >= 7,
      progressText: `${Math.min(7, cleanDays)} / 7 дн.`,
    },
  ];
}
