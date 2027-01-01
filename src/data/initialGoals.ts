export type GoalCategory =
  | 'Сети'
  | 'Linux'
  | 'Сертификация'
  | 'Пет-проект'
  | 'Собеседования'
  | 'Здоровье';

export type GoalPriority = 'S' | 'A' | 'B';
export type GoalScope = 'month' | 'year' | 'sprint';
export type MilestoneStatus = 'in_progress' | 'done' | 'paused';

export type GoalAutoMetric =
  | 'weight'
  | 'water_streak'
  | 'clean_days_7'
  | 'workouts_week'
  | 'lessons_done'
  | 'face_score';

export const AUTO_METRIC_LABELS: Record<GoalAutoMetric, string> = {
  weight: 'Вес (кг)',
  water_streak: 'Серия воды (дней)',
  clean_days_7: 'Чистые дни (за 7 дн.)',
  workouts_week: 'Тренировки (за 7 дн.)',
  lessons_done: 'Пройденные уроки',
  face_score: 'Оценка лица (1–10)',
};

export interface GoalItem {
  id: string;
  title: string;
  description: string;
  category: GoalCategory;
  deadline: string; // YYYY-MM-DD or YYYY-MM
  priority: GoalPriority;
  progress: number; // 0..100
  done: boolean;
  scope: GoalScope;
  createdAt: number;
  completedAt?: number;
  autoMetric?: GoalAutoMetric;
  autoTarget?: number;
}

export interface GoalMilestone {
  id: string;
  title: string;
  deadline: string;
  status: MilestoneStatus;
  subtasksDone: number;
  subtasksTotal: number;
}

export interface GoalsStoragePayload {
  version: 1;
  goals: GoalItem[];
  milestones: GoalMilestone[];
}

export const GOALS_STORAGE_KEY = 'netguard_goals_v1';

export const GOAL_CATEGORIES: readonly GoalCategory[] = [
  'Сети',
  'Linux',
  'Сертификация',
  'Пет-проект',
  'Собеседования',
  'Здоровье',
];

export const PRIORITY_LABELS: Record<GoalPriority, string> = {
  S: 'Критический (S-Ранг)',
  A: 'Высокий (A-Ранг)',
  B: 'Базовый (B-Ранг)',
};

export const SCOPE_LABELS: Record<GoalScope, string> = {
  month: 'Этот месяц',
  year: 'План на год',
  sprint: 'Спринт',
};

function currentMonthOffset(offsetMonths: number, day = 15): string {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + offsetMonths);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(day, lastDay);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function createInitialGoals(): GoalItem[] {
  const now = Date.now();
  return [
    {
      id: 'goal-networks-30',
      title: 'Пройти 30 уроков по сетям',
      description: 'Освоить адресацию, VLAN, NAT, маршрутизацию и работу роутеров на практике.',
      category: 'Сети',
      deadline: currentMonthOffset(1, 20),
      priority: 'S',
      progress: 35,
      done: false,
      scope: 'year',
      createdAt: now - 86_400_000 * 6,
      autoMetric: 'lessons_done',
      autoTarget: 30,
    },
    {
      id: 'goal-cisco-sim',
      title: 'Собрать топологию Cisco в симуляторе',
      description: 'Поднять VLAN 10/20, настроить trunk, DHCP и проверить ping между подсетями.',
      category: 'Сети',
      deadline: currentMonthOffset(0, 26),
      priority: 'A',
      progress: 60,
      done: false,
      scope: 'sprint',
      createdAt: now - 86_400_000 * 5,
    },
    {
      id: 'goal-netguard-linux',
      title: 'Настроить монитор NetGuard на Linux',
      description: 'Развернуть Python-скрипт как systemd-службу с базой SQLite WAL и уведомлениями.',
      category: 'Пет-проект',
      deadline: currentMonthOffset(0, 28),
      priority: 'S',
      progress: 45,
      done: false,
      scope: 'month',
      createdAt: now - 86_400_000 * 4,
    },
    {
      id: 'goal-linux-hardening',
      title: 'Усилить права доступа и UFW на VPS',
      description: 'Настроить вход только по SSH-ключам, fail2ban и правила firewall.',
      category: 'Linux',
      deadline: currentMonthOffset(1, 10),
      priority: 'A',
      progress: 20,
      done: false,
      scope: 'month',
      createdAt: now - 86_400_000 * 3,
    },
    {
      id: 'goal-cert-plan',
      title: 'Подготовить базу к CCNA / Network+',
      description: 'Закрыть все конспекты OSI, TCP/IP и прогнать вопросы для собеседования.',
      category: 'Сертификация',
      deadline: currentMonthOffset(4, 15),
      priority: 'S',
      progress: 15,
      done: false,
      scope: 'year',
      createdAt: now - 86_400_000 * 2,
    },
    {
      id: 'goal-interview-50',
      title: 'Разобрать 30 вопросов к собеседованию',
      description: 'Проговорить своими словами ARP, DHCP, DNS, TLS и диагностику сбоев.',
      category: 'Собеседования',
      deadline: currentMonthOffset(2, 1),
      priority: 'B',
      progress: 100,
      done: true,
      scope: 'sprint',
      createdAt: now - 86_400_000 * 10,
      completedAt: now - 86_400_000,
    },
    ...createSyncedHealthGoals(now),
  ];
}

export function createSyncedHealthGoals(now = Date.now()): GoalItem[] {
  return [
    {
      id: 'goal-health-weight-74',
      title: 'Сбросить вес до 74 кг к 1 августа',
      description: 'Держать умеренный дефицит калорий, норму белка 2 г/кг и утреннее взвешивание.',
      category: 'Здоровье',
      deadline: '2027-08-01',
      priority: 'S',
      progress: 0,
      done: false,
      scope: 'year',
      createdAt: now - 86_400_000 * 2,
      autoMetric: 'weight',
      autoTarget: 74,
    },
    {
      id: 'goal-health-no-sugar',
      title: '30 дней без сахара и соусов на ночь',
      description: 'Исключить F-Tier продукты и поздний натрий для чистого лица и острых скул.',
      category: 'Здоровье',
      deadline: currentMonthOffset(1, 15),
      priority: 'A',
      progress: 0,
      done: false,
      scope: 'month',
      createdAt: now - 86_400_000,
      autoMetric: 'clean_days_7',
      autoTarget: 7,
    },
    {
      id: 'goal-health-chin-tucks',
      title: 'Убрать передний наклон шеи (Chin Tucks каждый день)',
      description: 'Выполнять вечерний протокол и 3×12 втягиваний подбородка для линии челюсти.',
      category: 'Здоровье',
      deadline: currentMonthOffset(1, 28),
      priority: 'A',
      progress: 0,
      done: false,
      scope: 'sprint',
      createdAt: now,
    },
  ];
}

export function createInitialMilestones(): GoalMilestone[] {
  return [
    {
      id: 'ms-base',
      title: 'Фундамент сетей',
      deadline: currentMonthOffset(0, 28),
      status: 'in_progress',
      subtasksDone: 3,
      subtasksTotal: 5,
    },
    {
      id: 'ms-linux',
      title: 'Linux и сервер',
      deadline: currentMonthOffset(1, 25),
      status: 'in_progress',
      subtasksDone: 2,
      subtasksTotal: 5,
    },
    {
      id: 'ms-project',
      title: 'Запуск NetGuard',
      deadline: currentMonthOffset(2, 20),
      status: 'paused',
      subtasksDone: 1,
      subtasksTotal: 4,
    },
    {
      id: 'ms-career',
      title: 'Портфолио и оффер',
      deadline: currentMonthOffset(4, 15),
      status: 'paused',
      subtasksDone: 0,
      subtasksTotal: 4,
    },
  ];
}

export function loadGoalsState(): GoalsStoragePayload {
  try {
    const raw = window.localStorage.getItem(GOALS_STORAGE_KEY);
    if (!raw) {
      return {
        version: 1,
        goals: createInitialGoals(),
        milestones: createInitialMilestones(),
      };
    }
    const parsed = JSON.parse(raw) as Partial<GoalsStoragePayload>;
    const rawGoals = Array.isArray(parsed.goals) ? parsed.goals.filter(isValidGoal) : createInitialGoals();
    const existingIds = new Set(rawGoals.map((g) => g.id));
    const missingHealth = createSyncedHealthGoals().filter((g) => !existingIds.has(g.id));
    const goals = missingHealth.length ? [...rawGoals, ...missingHealth] : rawGoals;
    const milestones = Array.isArray(parsed.milestones)
      ? parsed.milestones.filter(isValidMilestone)
      : createInitialMilestones();
    return { version: 1, goals, milestones };
  } catch {
    return {
      version: 1,
      goals: createInitialGoals(),
      milestones: createInitialMilestones(),
    };
  }
}

export function saveGoalsState(payload: GoalsStoragePayload): void {
  try {
    window.localStorage.setItem(GOALS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

export interface SmartGoalContext {
  currentWeightKg?: number;
  startWeightKg?: number;
  waterStreakDays?: number;
  cleanDays7d?: number;
  workouts7d?: number;
  lessonsDoneCount?: number;
  latestFaceScore?: number | null;
}

export function computeSmartGoalProgress(
  goal: GoalItem,
  ctx: SmartGoalContext,
): { pct: number; label: string } | null {
  if (!goal.autoMetric || typeof goal.autoTarget !== 'number' || !Number.isFinite(goal.autoTarget) || goal.autoTarget <= 0) {
    return null;
  }
  const target = goal.autoTarget;
  switch (goal.autoMetric) {
    case 'weight': {
      const cur = ctx.currentWeightKg;
      if (typeof cur !== 'number' || cur <= 0) return null;
      const start = typeof ctx.startWeightKg === 'number' && ctx.startWeightKg > 0 ? ctx.startWeightKg : cur;
      if (Math.abs(start - target) < 0.1) {
        return { pct: Math.abs(cur - target) <= 0.5 ? 100 : 50, label: `${cur.toFixed(1)} → ${target} кг` };
      }
      const raw = start > target ? (start - cur) / (start - target) : (cur - start) / (target - start);
      const pct = Math.max(0, Math.min(100, Math.round(raw * 100)));
      return { pct, label: `${cur.toFixed(1)} → ${target} кг` };
    }
    case 'water_streak': {
      const cur = Math.max(0, ctx.waterStreakDays ?? 0);
      return { pct: Math.min(100, Math.round((cur / target) * 100)), label: `${cur} / ${target} дн.` };
    }
    case 'clean_days_7': {
      const cur = Math.max(0, ctx.cleanDays7d ?? 0);
      return { pct: Math.min(100, Math.round((cur / target) * 100)), label: `${cur} / ${target} чист. дн.` };
    }
    case 'workouts_week': {
      const cur = Math.max(0, ctx.workouts7d ?? 0);
      return { pct: Math.min(100, Math.round((cur / target) * 100)), label: `${cur} / ${target} трен.` };
    }
    case 'lessons_done': {
      const cur = Math.max(0, ctx.lessonsDoneCount ?? 0);
      return { pct: Math.min(100, Math.round((cur / target) * 100)), label: `${cur} / ${target} ур.` };
    }
    case 'face_score': {
      const cur = ctx.latestFaceScore;
      if (typeof cur !== 'number' || cur <= 0) return null;
      return { pct: Math.min(100, Math.round((cur / target) * 100)), label: `${cur.toFixed(1)} / ${target.toFixed(1)}` };
    }
    default:
      return null;
  }
}

function isValidGoal(value: unknown): value is GoalItem {
  if (!value || typeof value !== 'object') return false;
  const g = value as Partial<GoalItem>;
  return (
    typeof g.id === 'string' &&
    typeof g.title === 'string' &&
    typeof g.category === 'string' &&
    typeof g.deadline === 'string' &&
    (g.priority === 'S' || g.priority === 'A' || g.priority === 'B') &&
    typeof g.progress === 'number' &&
    typeof g.done === 'boolean'
  );
}

function isValidMilestone(value: unknown): value is GoalMilestone {
  if (!value || typeof value !== 'object') return false;
  const m = value as Partial<GoalMilestone>;
  return (
    typeof m.id === 'string' &&
    typeof m.title === 'string' &&
    typeof m.deadline === 'string' &&
    (m.status === 'in_progress' || m.status === 'done' || m.status === 'paused') &&
    typeof m.subtasksDone === 'number' &&
    typeof m.subtasksTotal === 'number'
  );
}

/* ---------- Serialization & Smart Parser (CSV/Excel, TXT/MD, JSON) ---------- */

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return /[",\r\n;]/.test(safe) ? `"${safe}"` : safe;
}

export function exportGoalsToCsv(goals: readonly GoalItem[]): string {
  const header = ['ID', 'Название', 'Категория', 'Дедлайн', 'Приоритет', 'Прогресс', 'Статус', 'Описание'];
  const rows = goals.map((g) => [
    g.id,
    g.title,
    g.category,
    g.deadline,
    g.priority,
    `${Math.round(g.progress)}%`,
    g.done ? 'Завершено' : 'В процессе',
    g.description,
  ]);
  return `\uFEFF${[header, ...rows].map((row) => row.map(escapeCsvCell).join(';')).join('\r\n')}`;
}

export function exportGoalsToTxt(goals: readonly GoalItem[]): string {
  return goals
    .map(
      (g) =>
        `[${g.done ? 'x' : ' '}] ${g.deadline || 'Без срока'} | ${g.title} | ${g.category} | Приоритет: ${g.priority} | Прогресс: ${Math.round(g.progress)}%`,
    )
    .join('\n');
}

export function exportGoalsToJson(payload: GoalsStoragePayload): string {
  return JSON.stringify(payload, null, 2);
}

function normalizeCategory(raw: string): GoalCategory {
  const lower = raw.trim().toLowerCase();
  if (lower.includes('лин') || lower.includes('linux') || lower.includes('ufw') || lower.includes('ssh')) return 'Linux';
  if (lower.includes('серт') || lower.includes('ccna') || lower.includes('exam') || lower.includes('экзам')) return 'Сертификация';
  if (lower.includes('пет') || lower.includes('проект') || lower.includes('project') || lower.includes('netguard')) return 'Пет-проект';
  if (lower.includes('здоров') || lower.includes('health') || lower.includes('вес') || lower.includes('сахар') || lower.includes('ше') || lower.includes('осанк') || lower.includes('вод')) return 'Здоровье';
  if (lower.includes('собес') || lower.includes('интерв') || lower.includes('interview')) return 'Собеседования';
  return 'Сети';
}

function normalizePriority(raw: string): GoalPriority {
  const upper = raw.toUpperCase();
  if (upper.includes('S') || upper.includes('КРИТ') || upper.includes('CRITICAL')) return 'S';
  if (upper.includes('B') || upper.includes('БАЗ') || upper.includes('LOW')) return 'B';
  return 'A';
}

function parsePercent(raw: string, fallback: number): number {
  const match = /(\d{1,3})\s*%?/.exec(raw);
  if (!match) return fallback;
  return Math.max(0, Math.min(100, Number(match[1])));
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export interface ParsedImportResult {
  goals: GoalItem[];
  skippedLines: number;
  errors: string[];
}

export function parseGoalsImport(rawInput: string): ParsedImportResult {
  const text = rawInput.replace(/^\uFEFF/, '').trim();
  if (!text) return { goals: [], skippedLines: 0, errors: ['Файл или поле ввода пусто.'] };

  // JSON backup import (do not confuse Markdown checkboxes like "[x] ..." with JSON arrays)
  if (text.startsWith('{') || /^\[\s*(?:\{|\]|")/.test(text)) {
    try {
      const parsed: unknown = JSON.parse(text);
      const list: unknown[] = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { goals?: unknown[] }).goals)
          ? (parsed as { goals: unknown[] }).goals
          : [];
      const goals: GoalItem[] = [];
      let skippedLines = 0;
      const now = Date.now();
      for (const item of list) {
        if (!item || typeof item !== 'object') {
          skippedLines += 1;
          continue;
        }
        const raw = item as Partial<GoalItem>;
        if (typeof raw.title !== 'string' || !raw.title.trim()) {
          skippedLines += 1;
          continue;
        }
        const done = Boolean(raw.done);
        goals.push({
          id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : crypto.randomUUID(),
          title: raw.title.trim().slice(0, 140),
          description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 400) : '',
          category: typeof raw.category === 'string' ? normalizeCategory(raw.category) : 'Сети',
          deadline: typeof raw.deadline === 'string' && raw.deadline.trim() ? raw.deadline.trim() : currentMonthOffset(1, 15),
          priority: raw.priority === 'S' || raw.priority === 'A' || raw.priority === 'B' ? raw.priority : 'A',
          progress: done ? 100 : typeof raw.progress === 'number' && Number.isFinite(raw.progress) ? Math.max(0, Math.min(100, Math.round(raw.progress))) : 0,
          done,
          scope: raw.scope === 'month' || raw.scope === 'year' || raw.scope === 'sprint' ? raw.scope : 'month',
          createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
          completedAt: done ? raw.completedAt ?? now : undefined,
          autoMetric:
            raw.autoMetric === 'weight' ||
            raw.autoMetric === 'water_streak' ||
            raw.autoMetric === 'clean_days_7' ||
            raw.autoMetric === 'workouts_week' ||
            raw.autoMetric === 'lessons_done' ||
            raw.autoMetric === 'face_score'
              ? raw.autoMetric
              : undefined,
          autoTarget: typeof raw.autoTarget === 'number' && Number.isFinite(raw.autoTarget) ? raw.autoTarget : undefined,
        });
      }
      if (!goals.length) return { goals: [], skippedLines, errors: ['В JSON не найдено подходящих целей.'] };
      return { goals, skippedLines, errors: [] };
    } catch {
      return { goals: [], skippedLines: 0, errors: ['Не удалось разобрать JSON. Проверьте синтаксис.'] };
    }
  }

  // TXT / Markdown / CSV parser
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const goals: GoalItem[] = [];
  let skippedLines = 0;
  const now = Date.now();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    // Skip CSV header row
    if (i === 0 && /^(?:id|название|title)[;,]/i.test(line)) {
      skippedLines += 1;
      continue;
    }

    // Markdown / TXT checkbox format: [x] 2025-05 | Title | Category | Приоритет: S | Прогресс: 100%
    if (line.includes('|') || /^\[[ xX\-]\]/.test(line) || /^[-*]\s+\[[ xX\-]\]/.test(line)) {
      const cleaned = line.replace(/^[-*]\s+/, '');
      const checkMatch = /^\[([ xX\-])\]\s*/.exec(cleaned);
      const done = checkMatch ? checkMatch[1].toLowerCase() === 'x' : false;
      const body = checkMatch ? cleaned.slice(checkMatch[0].length) : cleaned;
      const parts = body.split('|').map((part) => part.trim()).filter(Boolean);

      if (parts.length === 0) {
        skippedLines += 1;
        continue;
      }

      let deadline = currentMonthOffset(0, 28);
      let title = '';
      let category: GoalCategory = 'Сети';
      let priority: GoalPriority = 'A';
      let progress = done ? 100 : 0;

      for (const part of parts) {
        if (/^\d{4}-\d{2}(?:-\d{2})?$/.test(part)) {
          deadline = part;
        } else if (/приоритет|priority/i.test(part)) {
          priority = normalizePriority(part);
        } else if (/прогресс|progress|^\d{1,3}%$/i.test(part)) {
          progress = parsePercent(part, progress);
        } else if (!title) {
          title = part;
        } else {
          category = normalizeCategory(part);
        }
      }

      if (!title) {
        skippedLines += 1;
        continue;
      }
      goals.push({
        id: crypto.randomUUID(),
        title: title.slice(0, 140),
        description: '',
        category,
        deadline,
        priority,
        progress: done ? 100 : progress,
        done,
        scope: deadline.slice(0, 7) === currentMonthOffset(0).slice(0, 7) ? 'month' : 'year',
        createdAt: now + i,
        completedAt: done ? now : undefined,
      });
      continue;
    }

    // CSV format (semicolon or comma)
    const delimiter = line.includes(';') ? ';' : ',';
    const cells = splitCsvLine(line, delimiter);
    if (cells.length >= 2) {
      // Detect exported 7/8-column format: ID, Название, Категория, Дедлайн, Приоритет, Прогресс, Статус, Описание
      const hasIdFirst = cells.length >= 6;
      const title = (hasIdFirst ? cells[1] : cells[0])?.trim() ?? '';
      if (!title) {
        skippedLines += 1;
        continue;
      }
      const category = normalizeCategory((hasIdFirst ? cells[2] : cells[1]) ?? '');
      const deadline = (hasIdFirst ? cells[3] : cells[2])?.trim() || currentMonthOffset(1, 15);
      const priority = normalizePriority((hasIdFirst ? cells[4] : cells[3]) ?? '');
      const statusCell = (hasIdFirst ? cells[6] : cells[5]) ?? '';
      const done = /заверш|done|true|выполн|x/i.test(statusCell);
      const progress = done ? 100 : parsePercent((hasIdFirst ? cells[5] : cells[4]) ?? '', 0);
      const description = hasIdFirst ? (cells[7] ?? '').slice(0, 400) : '';

      goals.push({
        id: crypto.randomUUID(),
        title: title.slice(0, 140),
        description,
        category,
        deadline,
        priority,
        progress,
        done,
        scope: deadline.slice(0, 7) === currentMonthOffset(0).slice(0, 7) ? 'month' : 'year',
        createdAt: now + i,
        completedAt: done ? now : undefined,
      });
      continue;
    }

    // Plain single-line task fallback
    if (line.length >= 3) {
      goals.push({
        id: crypto.randomUUID(),
        title: line.slice(0, 140),
        description: '',
        category: 'Сети',
        deadline: currentMonthOffset(0, 28),
        priority: 'A',
        progress: 0,
        done: false,
        scope: 'month',
        createdAt: now + i,
      });
    } else {
      skippedLines += 1;
    }
  }

  return {
    goals,
    skippedLines,
    errors: goals.length ? [] : ['Не найдено ни одной валидной строки с целью.'],
  };
}

export function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
