import type { LessonSectionId, ReadyLessonItem } from '../../data/curriculumRegistry';

export const PROFILE_STORAGE_KEY = 'netguard_profile_v1';

export interface DailyActivityEntry {
  lessons: number;
  notes: number;
  checks: number;
  interviews: number;
  titles: string[];
}

export interface ProfileData {
  displayName: string;
  startDate: string; // YYYY-MM-DD
  extraHours: number;
  simulatorRuns: number;
  quizSuccessStreak: number;
  dailyActivity: Record<string, DailyActivityEntry>;
}

export interface RankInfo {
  level: number;
  title: string;
  badge: string;
  exp: number;
  levelFloor: number;
  nextLevelExp: number;
  progressPercent: number;
}

export interface SkillAxis {
  id: string;
  label: string;
  shortLabel: string;
  value: number; // 0..100
  completed: number;
  total: number;
  hint: string;
}

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  progressText: string;
}

export function todayIsoDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function defaultProfileData(): ProfileData {
  return {
    displayName: 'Страж сети',
    startDate: todayIsoDate(),
    extraHours: 0,
    simulatorRuns: 0,
    quizSuccessStreak: 0,
    dailyActivity: {},
  };
}

export function loadProfileData(): ProfileData {
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return defaultProfileData();
    const parsed = JSON.parse(raw) as Partial<ProfileData>;
    return {
      displayName: typeof parsed.displayName === 'string' && parsed.displayName.trim()
        ? parsed.displayName.trim().slice(0, 48)
        : 'Страж сети',
      startDate: typeof parsed.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.startDate)
        ? parsed.startDate
        : todayIsoDate(),
      extraHours: typeof parsed.extraHours === 'number' && Number.isFinite(parsed.extraHours) && parsed.extraHours >= 0
        ? Math.min(9999, parsed.extraHours)
        : 0,
      simulatorRuns: typeof parsed.simulatorRuns === 'number' && Number.isFinite(parsed.simulatorRuns) && parsed.simulatorRuns >= 0
        ? Math.floor(parsed.simulatorRuns)
        : 0,
      quizSuccessStreak: typeof parsed.quizSuccessStreak === 'number' && Number.isFinite(parsed.quizSuccessStreak) && parsed.quizSuccessStreak >= 0
        ? Math.floor(parsed.quizSuccessStreak)
        : 0,
      dailyActivity: parsed.dailyActivity && typeof parsed.dailyActivity === 'object'
        ? parsed.dailyActivity
        : {},
    };
  } catch {
    return defaultProfileData();
  }
}

export function saveProfileData(profile: ProfileData): void {
  try {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

export function recordDailyActivity(
  profile: ProfileData,
  kind: 'lessons' | 'notes' | 'checks' | 'interviews',
  label?: string,
  date = new Date(),
): ProfileData {
  const key = todayIsoDate(date);
  const existing = profile.dailyActivity[key] ?? {
    lessons: 0,
    notes: 0,
    checks: 0,
    interviews: 0,
    titles: [],
  };
  const nextTitles = label && !existing.titles.includes(label)
    ? [...existing.titles.slice(-9), label]
    : existing.titles;

  const updated: ProfileData = {
    ...profile,
    dailyActivity: {
      ...profile.dailyActivity,
      [key]: {
        ...existing,
        [kind]: existing[kind] + 1,
        titles: nextTitles,
      },
    },
  };
  saveProfileData(updated);
  return updated;
}

const RANK_TIERS = [
  { minLevel: 1, title: 'Новичок (Script Kiddie)', badge: 'Ранг E' },
  { minLevel: 3, title: 'Младший падаван сетей', badge: 'Ранг D' },
  { minLevel: 6, title: 'Системный дозорный', badge: 'Ранг C' },
  { minLevel: 10, title: 'Архитектор NetGuard', badge: 'Ранг A' },
  { minLevel: 15, title: 'Кибер-легенда', badge: 'Ранг S' },
] as const;

export function computeRank(exp: number): RankInfo {
  const safeExp = Math.max(0, Math.round(exp));
  const step = 450;
  const level = Math.floor(safeExp / step) + 1;
  const levelFloor = (level - 1) * step;
  const nextLevelExp = level * step;
  const progressPercent = Math.min(100, Math.round(((safeExp - levelFloor) / step) * 100));

  let tier: (typeof RANK_TIERS)[number] = RANK_TIERS[0];
  for (const candidate of RANK_TIERS) {
    if (level >= candidate.minLevel) tier = candidate;
  }

  return {
    level,
    title: tier.title,
    badge: tier.badge,
    exp: safeExp,
    levelFloor,
    nextLevelExp,
    progressPercent,
  };
}

export function computeCurrentStreak(dailyActivity: Record<string, DailyActivityEntry>, now = new Date()): number {
  const hasActivity = (date: Date) => {
    const entry = dailyActivity[todayIsoDate(date)];
    return Boolean(entry && entry.lessons + entry.notes + entry.checks + entry.interviews > 0);
  };

  let streak = 0;
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);

  // Allow today to still be in progress if yesterday had activity.
  if (!hasActivity(cursor)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (hasActivity(cursor) && streak < 365) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function computeSkillAxes(
  lessons: readonly ReadyLessonItem[],
  completedLessonIds: readonly string[],
  masteredInterviewCount: number,
  totalInterviewCount: number,
): SkillAxis[] {
  const doneSet = new Set(completedLessonIds);
  const countSection = (section: LessonSectionId) => {
    const items = lessons.filter((l) => l.section === section);
    const completed = items.filter((l) => doneSet.has(l.id)).length;
    const total = Math.max(1, items.length);
    return { completed, total, value: Math.round((completed / total) * 100) };
  };

  const networks = countSection('networks');
  const linux = countSection('linux');
  const cybersec = countSection('cybersec');
  const code = countSection('code');
  const devops = countSection('devops');
  const totalTheory = Math.max(1, totalInterviewCount);
  const theoryValue = Math.round((masteredInterviewCount / totalTheory) * 100);

  return [
    { id: 'networks', label: 'L2/L3 Сети', shortLabel: 'Сети', ...networks, hint: 'Cisco, MikroTik, маршрутизация' },
    { id: 'linux', label: 'Hardening & Linux', shortLabel: 'Linux', ...linux, hint: 'Права, службы, ядро' },
    { id: 'cybersec', label: 'Blue Team & Def', shortLabel: 'Защита', ...cybersec, hint: 'Логи, firewall, мониторинг' },
    { id: 'code', label: 'Скриптинг', shortLabel: 'Код', ...code, hint: 'Python, Bash, Netmiko' },
    { id: 'devops', label: 'DevOps & Контейнеры', shortLabel: 'DevOps', ...devops, hint: 'Docker, Git, K8s' },
    {
      id: 'theory',
      label: 'Теория & Архитектура',
      shortLabel: 'Теория',
      completed: masteredInterviewCount,
      total: totalTheory,
      value: theoryValue,
      hint: 'RFC, OSI, протоколы',
    },
  ];
}

export function computeAchievements(input: {
  lessons: readonly ReadyLessonItem[];
  completedLessonIds: readonly string[];
  notesCount: number;
  linkedNotesCount: number;
  simulatorRuns: number;
  quizSuccessStreak: number;
  streakDays: number;
  nightSession: boolean;
}): AchievementItem[] {
  const doneSet = new Set(input.completedLessonIds);
  const firewallDone = input.lessons.some(
    (l) =>
      doneSet.has(l.id) &&
      (l.id.toLowerCase().includes('ufw') ||
        l.id.toLowerCase().includes('firewall') ||
        l.title.toLowerCase().includes('firewall') ||
        l.title.toLowerCase().includes('ufw')),
  );

  return [
    {
      id: 'first-ping',
      title: 'Первый пинг',
      description: 'Открыть раздел практики или запустить симулятор сети.',
      unlocked: input.simulatorRuns > 0,
      progressText: input.simulatorRuns > 0 ? 'Открыто' : '0 / 1',
    },
    {
      id: 'ufw-master',
      title: 'UFW Мастер',
      description: 'Отметить пройденным урок по firewall или UFW.',
      unlocked: firewallDone,
      progressText: firewallDone ? 'Открыто' : '0 / 1',
    },
    {
      id: 'chronicler',
      title: 'Летописец',
      description: 'Создать 10 заметок в базе знаний NetGuard.',
      unlocked: input.notesCount >= 10,
      progressText: `${Math.min(10, input.notesCount)} / 10`,
    },
    {
      id: 'linked-mind',
      title: 'Архитектор связей',
      description: 'Связать 3 заметки через ссылки [[Название]].',
      unlocked: input.linkedNotesCount >= 3,
      progressText: `${Math.min(3, input.linkedNotesCount)} / 3`,
    },
    {
      id: 'streak-7',
      title: 'Боевой ритм',
      description: 'Поддерживать серию занятий 7 дней подряд.',
      unlocked: input.streakDays >= 7,
      progressText: `${Math.min(7, input.streakDays)} / 7 дн.`,
    },
    {
      id: 'night-hacker',
      title: 'Ночной страж',
      description: 'Заниматься в портале после полуночи (00:00–05:00).',
      unlocked: input.nightSession,
      progressText: input.nightSession ? 'Открыто' : 'После 00:00',
    },
  ];
}
