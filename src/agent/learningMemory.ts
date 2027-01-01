/**
 * Episodic Self-Correction & Intent Promotion Memory for the NetGuard AI Agent.
 * Stored in IndexedDB (`netguard_agent_learning_v1`) with an in-memory + localStorage
 * mirror so Tier 0 router lookups stay < 1 ms synchronous.
 */
import type { AgentAction } from './siteActions';

const DB_NAME = 'netguard_agent_learning_v1';
const DB_VERSION = 1;
const STORE_LESSONS = 'lessons';
const STORE_SHORTCUTS = 'shortcuts';
const METRICS_STORAGE_KEY = 'netguard_agent_learning_metrics_v1';

export type LearningLessonCategory =
  | 'navigation'
  | 'dictation'
  | 'nutrition'
  | 'calculation'
  | 'water'
  | 'ui'
  | 'general';

export interface LearnedLesson {
  id: string;
  userPhrase: string;
  wrongBehavior: string;
  expectedRule: string;
  category: LearningLessonCategory;
  hits: number;
  lastUpdated: number;
}

export interface LearnedShortcut {
  id: string;
  normalizedPhrase: string;
  rawPhrase: string;
  actions: AgentAction[];
  hits: number;
  source: 'correction' | 'promoted';
  updatedAt: number;
}

export interface AgentLearningMetrics {
  tier0Count: number;
  tier1Count: number;
  tier2Count: number;
  tier0TotalMs: number;
  tier1TotalMs: number;
  tier2TotalMs: number;
  successCount: number;
  correctionCount: number;
  deniedCount: number;
  candidateCounts: Record<string, number>;
}

const DEFAULT_METRICS: AgentLearningMetrics = {
  tier0Count: 0,
  tier1Count: 0,
  tier2Count: 0,
  tier0TotalMs: 0,
  tier1TotalMs: 0,
  tier2TotalMs: 0,
  successCount: 0,
  correctionCount: 0,
  deniedCount: 0,
  candidateCounts: {},
};

let lessonsCache: LearnedLesson[] = [];
let shortcutsCache: LearnedShortcut[] = [];
let metricsCache: AgentLearningMetrics = loadMetricsLocal();
let hydrated = false;
let hydratePromise: Promise<void> | null = null;
const subscribers = new Set<() => void>();

function notify(): void {
  subscribers.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function subscribeLearningMemory(cb: () => void): () => void {
  subscribers.add(cb);
  if (!hydrated) {
    void hydrateLearningMemory();
  }
  return () => {
    subscribers.delete(cb);
  };
}

export function normalizePhrase(text: string): string {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s+]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text: string): string[] {
  const norm = normalizePhrase(text);
  return norm
    .split(' ')
    .filter((w) => w.length >= 3)
    .map((w) => (w.length > 5 ? w.slice(0, 5) : w));
}

function loadMetricsLocal(): AgentLearningMetrics {
  if (typeof window === 'undefined') return { ...DEFAULT_METRICS, candidateCounts: {} };
  try {
    const raw = window.localStorage.getItem(METRICS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_METRICS, candidateCounts: {} };
    const parsed = JSON.parse(raw) as Partial<AgentLearningMetrics>;
    return {
      tier0Count: Number(parsed.tier0Count) || 0,
      tier1Count: Number(parsed.tier1Count) || 0,
      tier2Count: Number(parsed.tier2Count) || 0,
      tier0TotalMs: Number(parsed.tier0TotalMs) || 0,
      tier1TotalMs: Number(parsed.tier1TotalMs) || 0,
      tier2TotalMs: Number(parsed.tier2TotalMs) || 0,
      successCount: Number(parsed.successCount) || 0,
      correctionCount: Number(parsed.correctionCount) || 0,
      deniedCount: Number(parsed.deniedCount) || 0,
      candidateCounts: parsed.candidateCounts && typeof parsed.candidateCounts === 'object'
        ? parsed.candidateCounts
        : {},
    };
  } catch {
    return { ...DEFAULT_METRICS, candidateCounts: {} };
  }
}

function saveMetricsLocal(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(METRICS_STORAGE_KEY, JSON.stringify(metricsCache));
  } catch {
    // Ignore quota errors
  }
}

let dbPromise: Promise<IDBDatabase> | undefined;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_LESSONS)) {
        db.createObjectStore(STORE_LESSONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SHORTCUTS)) {
        db.createObjectStore(STORE_SHORTCUTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = undefined;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IDB open error'));
  });
  dbPromise = opening;
  void opening.catch(() => {
    if (dbPromise === opening) dbPromise = undefined;
  });
  return opening;
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('IDB read error'));
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IDB write error'));
  });
}

async function idbDelete(storeName: string, id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IDB delete error'));
  });
}

async function idbClear(storeName: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IDB clear error'));
  });
}

export async function hydrateLearningMemory(): Promise<void> {
  if (hydrated) return;
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const [lessons, shortcuts] = await Promise.all([
        idbGetAll<LearnedLesson>(STORE_LESSONS),
        idbGetAll<LearnedShortcut>(STORE_SHORTCUTS),
      ]);
      lessonsCache = lessons.sort((a, b) => b.lastUpdated - a.lastUpdated);
      shortcutsCache = shortcuts.sort((a, b) => b.updatedAt - a.updatedAt);
    } catch {
      // Keep in-memory caches empty if IndexedDB is restricted
    } finally {
      hydrated = true;
      hydratePromise = null;
      notify();
    }
  })();
  return hydratePromise;
}

export function getLessonsSnapshot(): LearnedLesson[] {
  return lessonsCache;
}

export function getShortcutsSnapshot(): LearnedShortcut[] {
  return shortcutsCache;
}

export function getLearningMetricsSnapshot(): AgentLearningMetrics & {
  totalRuns: number;
  avgSpeedSec: number;
  tier0AvgMs: number;
  tier1AvgMs: number;
  tier2AvgMs: number;
  accuracyPct: number;
} {
  const m = metricsCache;
  const totalRuns = m.tier0Count + m.tier1Count + m.tier2Count;
  const totalMs = m.tier0TotalMs + m.tier1TotalMs + m.tier2TotalMs;
  const feedbackTotal = m.successCount + m.correctionCount + m.deniedCount;
  const accuracyPct = feedbackTotal > 0
    ? Math.round((m.successCount / feedbackTotal) * 100)
    : totalRuns > 0
      ? 100
      : 100;

  return {
    ...m,
    totalRuns,
    avgSpeedSec: totalRuns > 0 ? totalMs / totalRuns / 1000 : 0,
    tier0AvgMs: m.tier0Count > 0 ? Math.round(m.tier0TotalMs / m.tier0Count) : 0,
    tier1AvgMs: m.tier1Count > 0 ? Math.round(m.tier1TotalMs / m.tier1Count) : 0,
    tier2AvgMs: m.tier2Count > 0 ? Math.round(m.tier2TotalMs / m.tier2Count) : 0,
    accuracyPct,
  };
}

export function recordRunMetric(tier: 0 | 1 | 2, durationMs: number): void {
  const safeMs = Math.max(0, Math.round(durationMs));
  if (tier === 0) {
    metricsCache.tier0Count += 1;
    metricsCache.tier0TotalMs += safeMs;
  } else if (tier === 1) {
    metricsCache.tier1Count += 1;
    metricsCache.tier1TotalMs += safeMs;
  } else {
    metricsCache.tier2Count += 1;
    metricsCache.tier2TotalMs += safeMs;
  }
  saveMetricsLocal();
  notify();
}

export function recordPositiveFeedback(): void {
  metricsCache.successCount += 1;
  saveMetricsLocal();
  notify();
}

export function recordDeniedFeedback(): void {
  metricsCache.deniedCount += 1;
  saveMetricsLocal();
  notify();
}

export function recordCorrectionMetric(): void {
  metricsCache.correctionCount += 1;
  saveMetricsLocal();
  notify();
}

export function inferLessonCategory(phrase: string, rule: string): LearningLessonCategory {
  const hay = `${phrase} ${rule}`.toLowerCase();
  if (/вод|мл|литр|стакан|натри/.test(hay)) return 'water';
  if (/заметк|диктов|напиши|запиши/.test(hay)) return 'dictation';
  if (/открой|перейди|вкладк|раздел/.test(hay)) return 'navigation';
  if (/ккал|калори|бжу|еда|едамер|белк|масс|сушк|деблоут/.test(hay)) return 'nutrition';
  if (/расчет|расчёт|посчита|формул|bmr|tdee|процент/.test(hay)) return 'calculation';
  if (/тем[ауы]|звук|sfx|интерфейс/.test(hay)) return 'ui';
  return 'general';
}

export async function addLearnedLesson(input: {
  userPhrase: string;
  wrongBehavior: string;
  expectedRule: string;
  category?: LearningLessonCategory;
}): Promise<LearnedLesson> {
  const normPhrase = normalizePhrase(input.userPhrase);
  const existing = lessonsCache.find(
    (l) => normalizePhrase(l.expectedRule) === normalizePhrase(input.expectedRule)
      || (normPhrase && normalizePhrase(l.userPhrase) === normPhrase),
  );

  const now = Date.now();
  const lesson: LearnedLesson = existing
    ? {
        ...existing,
        userPhrase: input.userPhrase.trim().slice(0, 220) || existing.userPhrase,
        wrongBehavior: input.wrongBehavior.trim().slice(0, 220) || existing.wrongBehavior,
        expectedRule: input.expectedRule.trim().slice(0, 260),
        category: input.category ?? inferLessonCategory(input.userPhrase, input.expectedRule),
        hits: existing.hits + 1,
        lastUpdated: now,
      }
    : {
        id: crypto.randomUUID(),
        userPhrase: input.userPhrase.trim().slice(0, 220),
        wrongBehavior: input.wrongBehavior.trim().slice(0, 220),
        expectedRule: input.expectedRule.trim().slice(0, 260),
        category: input.category ?? inferLessonCategory(input.userPhrase, input.expectedRule),
        hits: 1,
        lastUpdated: now,
      };

  lessonsCache = [lesson, ...lessonsCache.filter((l) => l.id !== lesson.id)];
  try {
    await idbPut(STORE_LESSONS, lesson);
  } catch {
    // Keep in memory
  }
  notify();
  return lesson;
}

export async function updateLearnedLesson(id: string, patch: Partial<Pick<LearnedLesson, 'expectedRule' | 'userPhrase' | 'category'>>): Promise<void> {
  const target = lessonsCache.find((l) => l.id === id);
  if (!target) return;
  const updated: LearnedLesson = {
    ...target,
    ...patch,
    lastUpdated: Date.now(),
  };
  lessonsCache = lessonsCache.map((l) => (l.id === id ? updated : l));
  try {
    await idbPut(STORE_LESSONS, updated);
  } catch {
    // Keep in memory
  }
  notify();
}

export async function deleteLearnedLesson(id: string): Promise<void> {
  lessonsCache = lessonsCache.filter((l) => l.id !== id);
  try {
    await idbDelete(STORE_LESSONS, id);
  } catch {
    // Ignore
  }
  notify();
}

export async function saveLearnedShortcut(input: {
  phrase: string;
  actions: AgentAction[];
  source: 'correction' | 'promoted';
}): Promise<LearnedShortcut | null> {
  const norm = normalizePhrase(input.phrase);
  if (!norm || input.actions.length === 0) return null;

  const cleanActions: AgentAction[] = input.actions.map((a) => ({
    ...a,
    status: 'pending',
    resultText: undefined,
  }));

  const existing = shortcutsCache.find((s) => s.normalizedPhrase === norm);
  const shortcut: LearnedShortcut = existing
    ? {
        ...existing,
        actions: cleanActions,
        source: input.source,
        hits: existing.hits + 1,
        updatedAt: Date.now(),
      }
    : {
        id: crypto.randomUUID(),
        normalizedPhrase: norm,
        rawPhrase: input.phrase.trim().slice(0, 160),
        actions: cleanActions,
        hits: 1,
        source: input.source,
        updatedAt: Date.now(),
      };

  shortcutsCache = [shortcut, ...shortcutsCache.filter((s) => s.id !== shortcut.id)].slice(0, 120);
  try {
    await idbPut(STORE_SHORTCUTS, shortcut);
  } catch {
    // Keep in memory
  }
  notify();
  return shortcut;
}

export async function deleteLearnedShortcut(id: string): Promise<void> {
  shortcutsCache = shortcutsCache.filter((s) => s.id !== id);
  try {
    await idbDelete(STORE_SHORTCUTS, id);
  } catch {
    // Ignore
  }
  notify();
}

/**
 * Instant synchronous lookup in Level 0 Intent Cache.
 */
export function matchLearnedShortcut(rawMessage: string): LearnedShortcut | null {
  const norm = normalizePhrase(rawMessage);
  if (!norm) return null;
  const hit = shortcutsCache.find((s) => s.normalizedPhrase === norm);
  if (hit) {
    hit.hits += 1;
    hit.updatedAt = Date.now();
    void idbPut(STORE_SHORTCUTS, hit).catch(() => {});
    return {
      ...hit,
      actions: hit.actions.map((a) => ({ ...a, id: crypto.randomUUID(), status: 'pending', resultText: undefined })),
    };
  }
  return null;
}

/**
 * Promotes simple LLM commands to Tier 0 automatically after 2 identical successful calls.
 */
export async function recordSuccessfulLlmCommand(phrase: string, actions: AgentAction[]): Promise<boolean> {
  const norm = normalizePhrase(phrase);
  if (!norm || norm.length > 90 || actions.length === 0) return false;
  // Never auto-promote destructive actions
  if (actions.some((a) => a.category === 'destructive')) return false;

  const count = (metricsCache.candidateCounts[norm] ?? 0) + 1;
  metricsCache.candidateCounts[norm] = count;
  saveMetricsLocal();

  if (count >= 2) {
    await saveLearnedShortcut({ phrase, actions, source: 'promoted' });
    return true;
  }
  return false;
}

/**
 * Retrieves top 5-7 most relevant past lessons for prompt injection (`LEARNED USER RULES`).
 */
export function findRelevantLessons(query: string, limit = 7): string[] {
  if (lessonsCache.length === 0) return [];
  const qTokens = new Set(tokenize(query));
  const scored = lessonsCache.map((lesson) => {
    const lTokens = tokenize(`${lesson.userPhrase} ${lesson.expectedRule} ${lesson.category}`);
    let score = 0;
    for (const tok of lTokens) {
      if (qTokens.has(tok)) score += 3;
    }
    // Slight recency + hit boost so fresh explicit rules always stay visible
    score += Math.min(2, lesson.hits * 0.4);
    const ageDays = (Date.now() - lesson.lastUpdated) / (1000 * 60 * 60 * 24);
    if (ageDays < 7) score += 1;
    return { lesson, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => {
      const ctx = x.lesson.userPhrase ? ` (фраза: «${x.lesson.userPhrase.slice(0, 70)}»)` : '';
      return `${x.lesson.expectedRule}${ctx}`;
    });
}

/**
 * Detects explicit in-chat correction cues ("нет, не так", "я просил другое", etc.).
 */
export function detectCorrectionMessage(text: string): {
  isCorrection: boolean;
  extractedRule?: string;
} {
  const clean = text.trim();
  const norm = normalizePhrase(clean);
  if (!norm) return { isCorrection: false };

  const cueRe = /^(нет|не так|не то|не туда|ошибка|я просил|неправильно|ты ошиб|запомни|когда я говорю)/i;
  const inlineCueRe = /(я просил другое|неправильно посчитал|не туда нажал|нет не так|ты не понял|имеется в виду|имей в виду)/i;

  if (cueRe.test(norm) || inlineCueRe.test(norm)) {
    return {
      isCorrection: true,
      extractedRule: clean.slice(0, 240),
    };
  }
  return { isCorrection: false };
}

export async function clearAllLearningMemory(): Promise<void> {
  lessonsCache = [];
  shortcutsCache = [];
  metricsCache = { ...DEFAULT_METRICS, candidateCounts: {} };
  saveMetricsLocal();
  try {
    await Promise.all([idbClear(STORE_LESSONS), idbClear(STORE_SHORTCUTS)]);
  } catch {
    // Ignore
  }
  notify();
}

export function exportLearningMemoryJson(): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      metrics: getLearningMetricsSnapshot(),
      lessons: lessonsCache,
      shortcuts: shortcutsCache,
    },
    null,
    2,
  );
}

export async function importLearningMemorySnapshot(
  snapshot: { lessons?: LearnedLesson[]; shortcuts?: LearnedShortcut[] },
  mode: 'merge' | 'replace' = 'merge',
): Promise<void> {
  await hydrateLearningMemory();
  const incomingLessons = Array.isArray(snapshot.lessons)
    ? snapshot.lessons.filter((l) => l && typeof l.id === 'string' && typeof l.expectedRule === 'string')
    : [];
  const incomingShortcuts = Array.isArray(snapshot.shortcuts)
    ? snapshot.shortcuts.filter((s) => s && typeof s.id === 'string' && typeof s.normalizedPhrase === 'string' && Array.isArray(s.actions))
    : [];

  if (mode === 'replace') {
    lessonsCache = incomingLessons.sort((a, b) => b.lastUpdated - a.lastUpdated);
    shortcutsCache = incomingShortcuts.sort((a, b) => b.updatedAt - a.updatedAt);
    try {
      await Promise.all([idbClear(STORE_LESSONS), idbClear(STORE_SHORTCUTS)]);
    } catch {
      // Ignore
    }
  } else {
    const lessonMap = new Map(lessonsCache.map((l) => [l.id, l]));
    for (const l of incomingLessons) lessonMap.set(l.id, l);
    lessonsCache = Array.from(lessonMap.values()).sort((a, b) => b.lastUpdated - a.lastUpdated);

    const shortcutMap = new Map(shortcutsCache.map((s) => [s.id, s]));
    for (const s of incomingShortcuts) shortcutMap.set(s.id, s);
    shortcutsCache = Array.from(shortcutMap.values()).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 120);
  }

  try {
    await Promise.all([
      ...incomingLessons.map((l) => idbPut(STORE_LESSONS, l)),
      ...incomingShortcuts.map((s) => idbPut(STORE_SHORTCUTS, s)),
    ]);
  } catch {
    // Keep in memory
  }
  notify();
}

