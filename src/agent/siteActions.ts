/**
 * Unified Site Registry, Live Context Snapshot, and Permission-Gated Action Bus
 * for the NetGuard AI Companion.
 */
import type { NavSection } from '../components/Sidebar';
import type { FoodTier } from '../data/foodCatalog';
import type { StudyCategoryId } from '../data/studyResources';
import {
  computeDailyTargets,
  getTodayLog,
  sumDailyMacros,
  type HealthState,
} from '../components/health/healthStorage';
import { todayIsoDate } from '../components/profile/profileStorage';
import type { ThemeId } from '../context/SettingsContext';
import type { PortalRoute } from '../navigation/portalRoute';
import {
  listNotesLibrary,
  notesTransaction,
  requestResult,
  saveHealthNote,
} from '../features/notes/notesStore';
import type { NoteRecord } from '../features/notes/notesTypes';
import type { AgentPermissionCategory } from './agentConfig';

export type AgentActionType =
  | 'navigate'
  | 'log_water'
  | 'log_food_text'
  | 'notes_action'
  | 'ui_action'
  | 'health_summary'
  | 'update_passport';

export interface AgentAction {
  id: string;
  type: AgentActionType;
  category: AgentPermissionCategory;
  title: string;
  description: string;
  status: 'pending' | 'approved' | 'executed' | 'denied' | 'error';
  resultText?: string;
  // Raw typed payload fields
  section?: string;
  tab?: string;
  amountMl?: number;
  saltyNight?: boolean;
  foodMode?: 'quick_add' | 'open_scanner';
  foodName?: string;
  kcal?: number;
  protein?: number;
  fat?: number;
  carbs?: number;
  sodiumMg?: number;
  bloatRisk?: 'low' | 'medium' | 'high';
  grams?: number;
  tier?: FoodTier;
  noteOp?: 'create' | 'append' | 'search' | 'delete';
  noteTitle?: string;
  noteBody?: string;
  searchQuery?: string;
  uiOp?: 'set_theme' | 'toggle_sfx' | 'toggle_dark' | 'open_face_scanner' | 'open_ar_trainer' | 'open_hyprgromia';
  themeId?: ThemeId;
  sfxEnabled?: boolean;
  darkMode?: boolean;
  goal?: 'cut' | 'maintain' | 'bulk';
  targetWeightKg?: number;
  waterTargetMl?: number;
  activity?: 'low' | 'moderate' | 'high';
}

const VALID_SECTIONS = new Set<NavSection>([
  'overview',
  'daily',
  'study',
  'practice',
  'notes',
  'profile',
  'goals',
  'settings',
  'health',
  'setup',
  'interview',
]);

const VALID_STUDY_TABS = new Set<StudyCategoryId>([
  'networks',
  'cybersec',
  'linux',
  'code',
  'devops',
  'github',
]);

const VALID_THEMES = new Set<ThemeId>([
  'cyber-milk',
  'cyber-obsidian',
  'crimson-alert',
  'oled-black',
]);

const VALID_TIERS = new Set<FoodTier>(['S', 'A', 'B', 'C', 'F']);

/**
 * Strictly determines permission category on the client (never trusts server).
 */
export function resolveActionCategory(raw: Partial<AgentAction>): AgentPermissionCategory {
  switch (raw.type) {
    case 'navigate':
      return 'navigation';
    case 'health_summary':
      return 'read_data';
    case 'log_water':
    case 'update_passport':
      return 'write_health';
    case 'log_food_text':
      return raw.foodMode === 'open_scanner' ? 'navigation' : 'write_health';
    case 'notes_action':
      if (raw.noteOp === 'search') return 'read_data';
      if (raw.noteOp === 'delete') return 'destructive';
      return 'write_notes';
    case 'ui_action':
      if (
        raw.uiOp === 'open_face_scanner' ||
        raw.uiOp === 'open_ar_trainer' ||
        raw.uiOp === 'open_hyprgromia'
      ) return 'navigation';
      return 'change_settings';
    default:
      return 'read_data';
  }
}

export function normalizeRawAction(raw: Record<string, unknown>, idx: number): AgentAction | null {
  const type = raw.type as AgentActionType;
  if (
    type !== 'navigate' &&
    type !== 'log_water' &&
    type !== 'log_food_text' &&
    type !== 'notes_action' &&
    type !== 'ui_action' &&
    type !== 'health_summary' &&
    type !== 'update_passport'
  ) {
    return null;
  }

  const partial: Partial<AgentAction> = {
    type,
    foodMode: raw.foodMode === 'open_scanner' ? 'open_scanner' : 'quick_add',
    noteOp: raw.noteOp === 'append' || raw.noteOp === 'search' || raw.noteOp === 'delete' ? raw.noteOp : 'create',
    uiOp:
      raw.uiOp === 'toggle_sfx' ||
      raw.uiOp === 'toggle_dark' ||
      raw.uiOp === 'open_face_scanner' ||
      raw.uiOp === 'open_ar_trainer' ||
      raw.uiOp === 'open_hyprgromia'
        ? raw.uiOp
        : 'set_theme',
  };

  return {
    id: `act-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    category: resolveActionCategory(partial),
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Действие на сайте',
    description: typeof raw.description === 'string' && raw.description.trim() ? raw.description.trim() : '',
    status: 'pending',
    section: typeof raw.section === 'string' ? raw.section.trim() : undefined,
    tab: typeof raw.tab === 'string' ? raw.tab.trim() : undefined,
    amountMl: typeof raw.amountMl === 'number' && Number.isFinite(raw.amountMl) ? Math.round(raw.amountMl) : undefined,
    saltyNight: typeof raw.saltyNight === 'boolean' ? raw.saltyNight : undefined,
    foodMode: partial.foodMode,
    foodName: typeof raw.foodName === 'string' ? raw.foodName.trim().slice(0, 200) : undefined,
    kcal: typeof raw.kcal === 'number' && Number.isFinite(raw.kcal) ? Math.max(0, Math.round(raw.kcal)) : undefined,
    protein: typeof raw.protein === 'number' && Number.isFinite(raw.protein) ? Math.max(0, Math.round(raw.protein * 10) / 10) : undefined,
    fat: typeof raw.fat === 'number' && Number.isFinite(raw.fat) ? Math.max(0, Math.round(raw.fat * 10) / 10) : undefined,
    carbs: typeof raw.carbs === 'number' && Number.isFinite(raw.carbs) ? Math.max(0, Math.round(raw.carbs * 10) / 10) : undefined,
    sodiumMg: typeof raw.sodiumMg === 'number' && Number.isFinite(raw.sodiumMg) ? Math.max(0, Math.round(raw.sodiumMg)) : undefined,
    bloatRisk: raw.bloatRisk === 'low' || raw.bloatRisk === 'medium' || raw.bloatRisk === 'high' ? raw.bloatRisk : undefined,
    grams: typeof raw.grams === 'number' && Number.isFinite(raw.grams) ? Math.max(0, Math.round(raw.grams)) : undefined,
    tier: typeof raw.tier === 'string' && VALID_TIERS.has(raw.tier as FoodTier) ? (raw.tier as FoodTier) : 'B',
    noteOp: partial.noteOp,
    noteTitle: typeof raw.noteTitle === 'string' ? raw.noteTitle.trim().slice(0, 120) : undefined,
    noteBody: typeof raw.noteBody === 'string' ? raw.noteBody.trim().slice(0, 3000) : undefined,
    searchQuery: typeof raw.searchQuery === 'string' ? raw.searchQuery.trim().slice(0, 120) : undefined,
    uiOp: partial.uiOp,
    themeId: typeof raw.themeId === 'string' && VALID_THEMES.has(raw.themeId as ThemeId) ? (raw.themeId as ThemeId) : undefined,
    sfxEnabled: typeof raw.sfxEnabled === 'boolean' ? raw.sfxEnabled : undefined,
    darkMode: typeof raw.darkMode === 'boolean' ? raw.darkMode : undefined,
    goal: raw.goal === 'cut' || raw.goal === 'maintain' || raw.goal === 'bulk' ? raw.goal : undefined,
    targetWeightKg: typeof raw.targetWeightKg === 'number' && Number.isFinite(raw.targetWeightKg) && raw.targetWeightKg > 30 && raw.targetWeightKg < 250
      ? Math.round(raw.targetWeightKg * 10) / 10
      : undefined,
    waterTargetMl: typeof raw.waterTargetMl === 'number' && Number.isFinite(raw.waterTargetMl) && raw.waterTargetMl >= 1000 && raw.waterTargetMl <= 6000
      ? Math.round(raw.waterTargetMl)
      : undefined,
    activity: raw.activity === 'low' || raw.activity === 'moderate' || raw.activity === 'high' ? raw.activity : undefined,
  };
}

export interface AgentSiteSnapshot {
  currentSection: string;
  todayDate: string;
  waterMl?: number;
  waterTargetMl?: number;
  saltyNight?: boolean;
  macrosToday?: {
    kcal: number;
    protein: number;
    fat: number;
    carbs: number;
    sodiumMg: number;
    targetKcal: number;
    targetProtein: number;
  };
  bodyPassport?: {
    heightCm: number;
    currentWeightKg: number;
    targetWeightKg: number;
    bodyFatPercent: number;
    age: number;
    somatotype: string;
    activity: string;
    goal: string;
    waterTargetMl: number;
  };
  trends?: {
    daysLogged7d: number;
    avgKcal7d: number;
    avgProtein7d: number;
    avgSodiumMg7d: number;
    avgWaterMl7d: number;
    avgSleepHours7d: number;
    saltyNights7d: number;
    fTierCount7d: number;
    workouts7d: number;
    recentWeights: Array<{ date: string; weightKg: number }>;
  };
  morningStepsDone?: number;
  eveningStepsDone?: number;
  workoutDone?: boolean;
  latestFaceScore?: number | null;
  latestFaceTier?: string | null;
  faceHistory?: Array<{ date: string; score: number; tier: string }>;
  recentNotesTitles?: string[];
  theme?: string;
  darkMode?: boolean;
  soundEnabled?: boolean;
}

export async function buildSiteContextSnapshot(input: {
  section: NavSection;
  healthState: HealthState;
  theme: ThemeId;
  darkMode: boolean;
  soundEnabled: boolean;
  modules?: string[];
  includeTrends?: boolean;
}): Promise<AgentSiteSnapshot> {
  const dateKey = todayIsoDate();
  const mods = new Set(input.modules ?? ['nutrition', 'body', 'face', 'notes', 'settings']);
  const snap: AgentSiteSnapshot = {
    currentSection: input.section,
    todayDate: dateKey,
  };

  if (mods.has('nutrition')) {
    const today = getTodayLog(input.healthState, dateKey);
    const macros = sumDailyMacros(today);
    const targets = computeDailyTargets(input.healthState.passport);
    snap.waterMl = today.waterMl;
    snap.waterTargetMl = input.healthState.passport.waterTargetMl;
    snap.saltyNight = today.saltyNight;
    snap.macrosToday = {
      kcal: macros.kcal,
      protein: macros.protein,
      fat: macros.fat,
      carbs: macros.carbs,
      sodiumMg: macros.sodiumMg,
      targetKcal: targets.targetKcal,
      targetProtein: targets.proteinG,
    };
    snap.morningStepsDone = today.morningStepsDone.length;
    snap.eveningStepsDone = today.eveningStepsDone.length;
    snap.workoutDone = today.workoutDone;
  }

  if (mods.has('body')) {
    const p = input.healthState.passport;
    snap.bodyPassport = {
      heightCm: p.heightCm,
      currentWeightKg: p.currentWeightKg,
      targetWeightKg: p.targetWeightKg,
      bodyFatPercent: p.bodyFatPercent,
      age: p.age,
      somatotype: p.somatotype,
      activity: p.activity,
      goal: p.goal,
      waterTargetMl: p.waterTargetMl,
    };

    if (input.includeTrends) {
      const logEntries = Object.entries(input.healthState.dailyLogs)
        .sort(([a], [b]) => b.localeCompare(a))
        .slice(0, 7);
      let kcalSum = 0;
      let protSum = 0;
      let sodiumSum = 0;
      let waterSum = 0;
      let sleepSum = 0;
      let sleepDays = 0;
      let saltyNights7d = 0;
      let fTierCount7d = 0;
      let workouts7d = 0;
      let activeDays = 0;
      for (const [, log] of logEntries) {
        const m = sumDailyMacros(log);
        if (m.kcal > 0 || log.waterMl > 0) {
          kcalSum += m.kcal;
          protSum += m.protein;
          sodiumSum += m.sodiumMg;
          waterSum += log.waterMl;
          activeDays += 1;
        }
        if (log.sleepHours > 0) {
          sleepSum += log.sleepHours;
          sleepDays += 1;
        }
        if (log.saltyNight) saltyNights7d += 1;
        if (log.workoutDone) workouts7d += 1;
        fTierCount7d += m.fTierCount;
      }
      snap.trends = {
        daysLogged7d: activeDays,
        avgKcal7d: activeDays > 0 ? Math.round(kcalSum / activeDays) : 0,
        avgProtein7d: activeDays > 0 ? Math.round(protSum / activeDays) : 0,
        avgSodiumMg7d: activeDays > 0 ? Math.round(sodiumSum / activeDays) : 0,
        avgWaterMl7d: activeDays > 0 ? Math.round(waterSum / activeDays) : 0,
        avgSleepHours7d: sleepDays > 0 ? Math.round((sleepSum / sleepDays) * 10) / 10 : 0,
        saltyNights7d,
        fTierCount7d,
        workouts7d,
        recentWeights: input.healthState.weightHistory.slice(0, 6).map((w) => ({
          date: w.date,
          weightKg: w.weightKg,
        })),
      };
    }
  }

  if (mods.has('face')) {
    const latestAudit = input.healthState.audits[0];
    snap.latestFaceScore = latestAudit ? latestAudit.overallScore : null;
    snap.latestFaceTier = latestAudit?.tier ? String(latestAudit.tier) : null;
    if (input.includeTrends) {
      snap.faceHistory = input.healthState.audits.slice(0, 5).map((a) => ({
        date: a.analyzedAt.slice(0, 10),
        score: a.overallScore,
        tier: String(a.tier ?? ''),
      }));
    }
  }

  if (mods.has('notes')) {
    try {
      const lib = await listNotesLibrary();
      snap.recentNotesTitles = lib.notes
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 6)
        .map((n) => n.title);
    } catch {
      snap.recentNotesTitles = [];
    }
  }

  if (mods.has('settings')) {
    snap.theme = input.theme;
    snap.darkMode = input.darkMode;
    snap.soundEnabled = input.soundEnabled;
  }

  return snap;
}

export interface AgentActionHandlers {
  navigate: (route: PortalRoute) => void;
  getHealthState: () => HealthState;
  updateHealthState: (updater: (prev: HealthState) => HealthState) => void;
  setTheme: (theme: ThemeId) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setDarkMode: (dark: boolean) => void;
  onLogActivity?: (label: string) => void;
}

export function dispatchHealthTab(tab: string, prefillFoodText?: string): void {
  window.setTimeout(() => {
    window.dispatchEvent(
      new CustomEvent('netguard:navigate-health-tab', {
        detail: { tab, prefillFoodText },
      }),
    );
  }, 60);
}

export function dispatchSettingsTab(tab: string): void {
  window.setTimeout(() => {
    window.dispatchEvent(
      new CustomEvent('netguard:navigate-settings-tab', {
        detail: { tab },
      }),
    );
  }, 60);
}

export async function executeAgentAction(
  action: AgentAction,
  handlers: AgentActionHandlers,
): Promise<string> {
  const dateKey = todayIsoDate();

  switch (action.type) {
    case 'navigate': {
      const sec = (action.section ?? 'overview') as NavSection;
      if (!VALID_SECTIONS.has(sec)) {
        return `Неизвестный раздел: ${action.section ?? '—'}`;
      }
      if (sec === 'study') {
        const tab = action.tab && VALID_STUDY_TABS.has(action.tab as StudyCategoryId)
          ? (action.tab as StudyCategoryId)
          : 'networks';
        handlers.navigate({ section: 'study', tab });
        return `Открыл «Учёба → ${tab}».`;
      }
      if (sec === 'health') {
        const normalizedTab = action.tab === 'food-scan' ? 'scanner' : action.tab;
        const validTab =
          normalizedTab === 'food' ||
          normalizedTab === 'scanner' ||
          normalizedTab === 'body' ||
          normalizedTab === 'face' ||
          normalizedTab === 'training'
            ? normalizedTab
            : undefined;
        handlers.navigate({ section: 'health', tab: validTab });
        if (validTab === 'scanner' && action.foodName) {
          dispatchHealthTab(validTab, action.foodName);
        }
        return validTab ? `Открыл «Здоровье → ${validTab}».` : 'Открыл «Здоровье».';
      }
      if (sec === 'settings') {
        const normalized = action.tab === 'agents' ? 'ai' : action.tab;
        const validTab =
          normalized === 'theme' ||
          normalized === 'audio' ||
          normalized === 'animations' ||
          normalized === 'ai' ||
          normalized === 'backup'
            ? normalized
            : undefined;
        handlers.navigate({ section: 'settings', tab: validTab });
        return validTab ? `Открыл «Настройки → ${validTab}».` : 'Открыл «Настройки».';
      }
      handlers.navigate({ section: sec });
      return `Перешёл в раздел «${sec}».`;
    }

    case 'log_water': {
      const delta = action.amountMl ?? 0;
      handlers.updateHealthState((prev) => {
        const cur = getTodayLog(prev, dateKey);
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...cur,
              waterMl: delta !== 0 ? Math.max(0, Math.min(8000, cur.waterMl + delta)) : cur.waterMl,
              saltyNight: typeof action.saltyNight === 'boolean' ? action.saltyNight : cur.saltyNight,
            },
          },
        };
      });
      const parts: string[] = [];
      if (delta !== 0) {
        parts.push(`вода ${delta > 0 ? '+' : ''}${delta} мл`);
        handlers.onLogActivity?.(`Вода: ${delta > 0 ? '+' : ''}${delta} мл`);
      }
      if (typeof action.saltyNight === 'boolean') {
        parts.push(action.saltyNight ? 'отметил «солёное на ночь»' : 'снял отметку «солёное на ночь»');
      }
      return parts.length > 0 ? `Готово: ${parts.join(', ')}.` : 'Данные по воде обновлены.';
    }

    case 'log_food_text': {
      if (action.foodMode === 'open_scanner') {
        handlers.navigate({ section: 'health' });
        dispatchHealthTab('scanner', action.foodName ?? action.description);
        return `Открыл AI-Едамер${action.foodName ? ` с текстом «${action.foodName}»` : ''}.`;
      }
      const name = action.foodName || 'Блюдо (AI-Агент)';
      const kcal = action.kcal ?? 0;
      const entry = {
        id: crypto.randomUUID(),
        foodId: `agent-${Date.now()}`,
        name,
        tier: action.tier ?? 'B',
        kcal,
        protein: action.protein ?? 0,
        fat: action.fat ?? 0,
        carbs: action.carbs ?? 0,
        sodiumMg: action.sodiumMg,
        bloatRisk: action.bloatRisk,
        grams: action.grams ?? 100,
        source: 'ai-scan' as const,
        timestamp: Date.now(),
      };
      handlers.updateHealthState((prev) => {
        const cur = getTodayLog(prev, dateKey);
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: { ...cur, foods: [entry, ...cur.foods] },
          },
        };
      });
      handlers.onLogActivity?.(`Питание: ${name} (${kcal} ккал)`);
      return `Записал «${name}» (${kcal} ккал, Б${entry.protein} Ж${entry.fat} У${entry.carbs}).`;
    }

    case 'notes_action': {
      const op = action.noteOp ?? 'create';
      if (op === 'search') {
        const lib = await listNotesLibrary();
        const q = (action.searchQuery ?? '').toLowerCase();
        const hits = lib.notes
          .filter((n) => !q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q))
          .slice(0, 5);
        if (hits.length === 0) return `Заметок по запросу «${action.searchQuery ?? ''}» не найдено.`;
        handlers.navigate({ section: 'notes', noteId: hits[0].id });
        return `Нашёл ${hits.length}: ${hits.map((h) => h.title).join(', ')}.`;
      }
      if (op === 'delete') {
        const q = (action.noteTitle ?? action.searchQuery ?? '').toLowerCase().trim();
        if (!q) return 'Не указано название заметки для удаления.';
        const deletedTitle = await notesTransaction('readwrite', async ({ notes }) => {
          const all = (await requestResult(notes.getAll())) as NoteRecord[];
          const target = all.find((n) => !n.deleteToken && n.title.toLowerCase().includes(q));
          if (!target) return null;
          await requestResult(notes.put({ ...target, deleteToken: crypto.randomUUID(), updatedAt: Date.now() }));
          return target.title;
        });
        return deletedTitle ? `Переместил в корзину/удалил заметку «${deletedTitle}».` : `Заметка «${q}» не найдена.`;
      }
      if (op === 'append' && action.noteTitle && action.noteBody) {
        const q = action.noteTitle.toLowerCase();
        const updated = await notesTransaction('readwrite', async ({ notes }) => {
          const all = (await requestResult(notes.getAll())) as NoteRecord[];
          const target = all.find((n) => !n.deleteToken && n.title.toLowerCase().includes(q));
          if (!target) return null;
          await requestResult(notes.put({
            ...target,
            body: `${target.body}\n\n${action.noteBody}`,
            updatedAt: Date.now(),
          }));
          return target.title;
        });
        if (updated) return `Дополнил заметку «${updated}».`;
      }
      const title = action.noteTitle || `Заметка ${dateKey}`;
      const body = action.noteBody || action.description || '';
      const id = await saveHealthNote('health:protocols', title, body);
      handlers.onLogActivity?.(`Заметка: ${title}`);
      handlers.navigate({ section: 'notes', noteId: id });
      return `Создал заметку «${title}».`;
    }

    case 'ui_action': {
      if (action.uiOp === 'set_theme' && action.themeId && VALID_THEMES.has(action.themeId)) {
        handlers.setTheme(action.themeId);
        return `Переключил тему HUD на «${action.themeId}».`;
      }
      if (action.uiOp === 'toggle_sfx' && typeof action.sfxEnabled === 'boolean') {
        handlers.setSoundEnabled(action.sfxEnabled);
        return action.sfxEnabled ? 'Включил звуковые эффекты (SFX).' : 'Выключил звуковые эффекты (SFX).';
      }
      if (action.uiOp === 'toggle_dark' && typeof action.darkMode === 'boolean') {
        handlers.setDarkMode(action.darkMode);
        return action.darkMode ? 'Включил тёмный режим.' : 'Включил светлый режим.';
      }
      if (
        action.uiOp === 'open_face_scanner' ||
        action.uiOp === 'open_ar_trainer' ||
        action.uiOp === 'open_hyprgromia'
      ) {
        handlers.navigate({ section: 'health', tab: 'face' });
        const mode =
          action.uiOp === 'open_ar_trainer'
            ? 'ar'
            : action.uiOp === 'open_hyprgromia'
              ? 'hyprgromia'
              : 'scanner3d';
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('netguard:launch-face-mode', { detail: { mode } }));
        }, 120);
        return `Открыл «Лицо и AI-Аудит» → ${mode}.`;
      }
      return 'Настройка интерфейса обновлена.';
    }

    case 'update_passport': {
      const updates: string[] = [];
      handlers.updateHealthState((prev) => {
        const nextPassport = { ...prev.passport };
        if (action.goal) {
          nextPassport.goal = action.goal;
          updates.push(`цель: ${action.goal === 'bulk' ? 'набор массы' : action.goal === 'cut' ? 'сушка' : 'поддержание'}`);
        }
        if (typeof action.targetWeightKg === 'number') {
          nextPassport.targetWeightKg = action.targetWeightKg;
          updates.push(`целевой вес: ${action.targetWeightKg} кг`);
        }
        if (typeof action.waterTargetMl === 'number') {
          nextPassport.waterTargetMl = action.waterTargetMl;
          updates.push(`цель воды: ${(action.waterTargetMl / 1000).toFixed(2)} л`);
        }
        if (action.activity) {
          nextPassport.activity = action.activity;
          updates.push(`активность: ${action.activity}`);
        }
        return { ...prev, passport: nextPassport };
      });
      if (updates.length > 0) {
        handlers.onLogActivity?.(`Паспорт тела: ${updates.join(', ')}`);
      }
      return updates.length > 0 ? `Обновил Паспорт тела (${updates.join(', ')}).` : 'Паспорт тела не изменён.';
    }

    case 'health_summary': {
      const h = handlers.getHealthState();
      const today = getTodayLog(h, dateKey);
      const macros = sumDailyMacros(today);
      const targets = computeDailyTargets(h.passport);
      const last = h.audits[0];
      return [
        `Вода: ${(today.waterMl / 1000).toFixed(2)} / ${(h.passport.waterTargetMl / 1000).toFixed(1)} л`,
        `Питание: ${macros.kcal} / ${targets.targetKcal} ккал · Б ${macros.protein}г · Ж ${macros.fat}г · У ${macros.carbs}г${macros.sodiumMg > 0 ? ` · Натрий ~${macros.sodiumMg} мг` : ''}`,
        `Утро-протокол: ${today.morningStepsDone.length}/4`,
        last ? `Последний AI-аудит лица: ${last.overallScore.toFixed(1)}/10 (${last.tier ?? ''})` : 'AI-аудит лица: пока нет',
      ].join(' · ');
    }
  }
}
