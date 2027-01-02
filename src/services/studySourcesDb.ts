/**
 * IndexedDB storage (`netguard_study_sources`) for custom colored Study categories,
 * uploaded source metadata & blueprints, AI-generated exam-prep lessons, and
 * flashcard active-recall progress. Supports clean cascade delete + undo snapshot.
 */
import type { CompactLesson } from '../data/compactLessonTypes';
import type { StudyDepthMode, StudySourceKind } from '../../functions/api/study/studySchemas';
import type {
  DetectedMaterialType,
  ExtractedQaItem,
  StudyMaterialMode,
} from '../../functions/api/study/qaExtractor';

export type StudyAccentColorId = 'cyan' | 'purple' | 'indigo' | 'rose' | 'lime';

export interface StudyAccentColor {
  id: StudyAccentColorId;
  label: string;
  hex: string;
  darkText: string;
  lightText: string;
}

export const STUDY_ACCENT_PALETTE: StudyAccentColor[] = [
  { id: 'cyan', label: 'Неоновый Циан', hex: '#06B6D4', darkText: '#22D3EE', lightText: '#0E7490' },
  { id: 'purple', label: 'Кибер-Фиолетовый', hex: '#A855F7', darkText: '#C084FC', lightText: '#7E22CE' },
  { id: 'indigo', label: 'Электрик-Индиго', hex: '#6366F1', darkText: '#818CF8', lightText: '#4338CA' },
  { id: 'rose', label: 'Неоновая Роза', hex: '#F43F5E', darkText: '#FB7185', lightText: '#BE123C' },
  { id: 'lime', label: 'Лайм-Матрица', hex: '#84CC16', darkText: '#A3E635', lightText: '#4D7C0F' },
];

export const BUILT_IN_STUDY_IDS: ReadonlySet<string> = new Set([
  'networks',
  'cybersec',
  'linux',
  'code',
  'devops',
  'github',
]);

export function isBuiltInStudyCategory(id: string): boolean {
  return BUILT_IN_STUDY_IDS.has(id);
}

export function getAccentById(id: StudyAccentColorId | string | undefined): StudyAccentColor {
  return STUDY_ACCENT_PALETTE.find((c) => c.id === id) ?? STUDY_ACCENT_PALETTE[0];
}

export function isValidCustomCategoryId(id: string): boolean {
  return /^custom-[a-z0-9_-]{3,48}$/i.test(id);
}

export interface CustomStudyCategory {
  id: string;
  name: string;
  shortTitle: string;
  subtitle: string;
  colorId: StudyAccentColorId;
  hex: string;
  createdAt: number;
}

export interface LessonOutlineItem {
  order: number;
  title: string;
  summary: string;
  objective: string;
  sourceRef: string;
  estimatedMinutes: number;
  keyTopics: string[];
  requiredFacts?: string[];
  chunkIndices?: number[];
  qaIndices?: number[];
  qaRangeLabel?: string;
}

export interface StudyBlueprintCoverage {
  materialType: DetectedMaterialType;
  chunksCount: number;
  coveredChunksCount: number;
  detectedQACount: number;
  lessonCount: number;
  minLessons: number;
  targetLessons: number;
  repairedDeterministically?: boolean;
  languageHint?: string;
}

export interface StudyBlueprint {
  courseTitle: string;
  detectedLanguage: string;
  difficulty: 'С нуля' | 'Средний' | 'Продвинутый';
  totalEstimatedMinutes: number;
  overview: string;
  examCheatSheet: string;
  lessonOutlines: LessonOutlineItem[];
  materialType?: DetectedMaterialType;
  coverage?: StudyBlueprintCoverage;
}

export interface StudyExamTrap {
  trap: string;
  whyWrong: string;
  rightAnswer: string;
}

export interface StudyQaBreakdownItem {
  qNumber: string;
  originalQuestion: string;
  questionRu: string;
  correctAnswerRu: string;
  explanationRu: string;
  examTrapRu: string;
}

export interface StudyFlashcard {
  id: string;
  front: string;
  back: string;
  hint: string;
}

export interface StudyQuizItem {
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
}

export interface GeneratedStudyLesson extends Omit<CompactLesson, 'section'> {
  section: string;
  sourceId: string;
  sourceRef: string;
  sourceKind: StudySourceKind;
  outlineOrder: number;
  materialType?: DetectedMaterialType;
  qaBreakdown?: StudyQaBreakdownItem[];
  examTraps: StudyExamTrap[];
  flashcards: StudyFlashcard[];
  quizList: StudyQuizItem[];
  createdAt: number;
}

export interface StudySourceRecord {
  id: string;
  categoryId: string;
  title: string;
  sourceKind: StudySourceKind;
  materialMode?: StudyMaterialMode;
  materialType?: DetectedMaterialType;
  fileName: string;
  sizeBytes: number;
  detectedLanguage: string;
  difficulty: 'С нуля' | 'Средний' | 'Продвинутый';
  depthMode: StudyDepthMode;
  totalPages?: number;
  durationSeconds?: number;
  chunksCount?: number;
  coveredChunksCount?: number;
  detectedQACount?: number;
  qaItems?: ExtractedQaItem[];
  blueprint: StudyBlueprint;
  cheatSheet: string;
  extractedText: string;
  mapSummary?: string;
  status: 'ready' | 'partial' | 'generating';
  completedOutlineOrders: number[];
  failedOutlineOrders: number[];
  createdAt: number;
  updatedAt: number;
}

export interface FlashcardProgressRecord {
  key: string; // `${lessonId}:${cardId}`
  lessonId: string;
  status: 'known' | 'review';
  updatedAt: number;
}

export interface StudyUndoSnapshot {
  kind: 'category' | 'source' | 'lesson';
  label: string;
  categories: CustomStudyCategory[];
  sources: StudySourceRecord[];
  lessons: GeneratedStudyLesson[];
  flashcards: FlashcardProgressRecord[];
  removedLessonIds: string[];
}

const DB_NAME = 'netguard_study_sources';
const DB_VERSION = 1;
const STORE_CATEGORIES = 'customCategories';
const STORE_SOURCES = 'sources';
const STORE_LESSONS = 'lessons';
const STORE_FLASHCARDS = 'flashcardProgress';

let dbPromise: Promise<IDBDatabase> | undefined;

function openStudyDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CATEGORIES)) {
        db.createObjectStore(STORE_CATEGORIES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SOURCES)) {
        db.createObjectStore(STORE_SOURCES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_LESSONS)) {
        db.createObjectStore(STORE_LESSONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FLASHCARDS)) {
        db.createObjectStore(STORE_FLASHCARDS, { keyPath: 'key' });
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
    req.onerror = () => reject(req.error);
  });
  dbPromise = opening;
  void opening.catch(() => {
    if (dbPromise === opening) dbPromise = undefined;
  });
  return opening;
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function awaitTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Study DB transaction aborted'));
    tx.onerror = () => reject(tx.error ?? new Error('Study DB transaction failed'));
  });
}

export async function loadAllStudyData(): Promise<{
  categories: CustomStudyCategory[];
  sources: StudySourceRecord[];
  lessons: GeneratedStudyLesson[];
  flashcardProgress: Record<string, 'known' | 'review'>;
}> {
  const db = await openStudyDb();
  const tx = db.transaction([STORE_CATEGORIES, STORE_SOURCES, STORE_LESSONS, STORE_FLASHCARDS], 'readonly');
  const [categories, sources, lessons, fcList] = await Promise.all([
    reqResult(tx.objectStore(STORE_CATEGORIES).getAll()),
    reqResult(tx.objectStore(STORE_SOURCES).getAll()),
    reqResult(tx.objectStore(STORE_LESSONS).getAll()),
    reqResult(tx.objectStore(STORE_FLASHCARDS).getAll()),
  ]);
  const flashcardProgress: Record<string, 'known' | 'review'> = {};
  for (const item of fcList as FlashcardProgressRecord[]) {
    flashcardProgress[item.key] = item.status;
  }
  return {
    categories: (categories as CustomStudyCategory[]).sort((a, b) => a.createdAt - b.createdAt),
    sources: (sources as StudySourceRecord[]).sort((a, b) => b.createdAt - a.createdAt),
    lessons: (lessons as GeneratedStudyLesson[]).sort((a, b) => a.order - b.order),
    flashcardProgress,
  };
}

export async function saveCustomCategory(cat: CustomStudyCategory): Promise<void> {
  if (isBuiltInStudyCategory(cat.id)) {
    throw new Error('Встроенные разделы нельзя перезаписывать.');
  }
  const db = await openStudyDb();
  const tx = db.transaction([STORE_CATEGORIES], 'readwrite');
  tx.objectStore(STORE_CATEGORIES).put(cat);
  await awaitTx(tx);
}

export async function saveStudySource(source: StudySourceRecord): Promise<void> {
  const db = await openStudyDb();
  const tx = db.transaction([STORE_SOURCES], 'readwrite');
  tx.objectStore(STORE_SOURCES).put(source);
  await awaitTx(tx);
}

export async function saveGeneratedLesson(lesson: GeneratedStudyLesson): Promise<void> {
  const db = await openStudyDb();
  const tx = db.transaction([STORE_LESSONS], 'readwrite');
  tx.objectStore(STORE_LESSONS).put(lesson);
  await awaitTx(tx);
}

export async function setFlashcardStatus(
  lessonId: string,
  cardId: string,
  status: 'known' | 'review' | null,
): Promise<void> {
  const db = await openStudyDb();
  const tx = db.transaction([STORE_FLASHCARDS], 'readwrite');
  const key = `${lessonId}:${cardId}`;
  if (status === null) {
    tx.objectStore(STORE_FLASHCARDS).delete(key);
  } else {
    const rec: FlashcardProgressRecord = { key, lessonId, status, updatedAt: Date.now() };
    tx.objectStore(STORE_FLASHCARDS).put(rec);
  }
  await awaitTx(tx);
}

export async function deleteStudyCategory(categoryId: string): Promise<StudyUndoSnapshot | null> {
  if (isBuiltInStudyCategory(categoryId)) {
    throw new Error('Встроенные разделы защищены от удаления.');
  }
  const db = await openStudyDb();
  const tx = db.transaction([STORE_CATEGORIES, STORE_SOURCES, STORE_LESSONS, STORE_FLASHCARDS], 'readwrite');
  const catStore = tx.objectStore(STORE_CATEGORIES);
  const srcStore = tx.objectStore(STORE_SOURCES);
  const lesStore = tx.objectStore(STORE_LESSONS);
  const fcStore = tx.objectStore(STORE_FLASHCARDS);

  const [cat, allSources, allLessons, allFc] = await Promise.all([
    reqResult(catStore.get(categoryId)) as Promise<CustomStudyCategory | undefined>,
    reqResult(srcStore.getAll()) as Promise<StudySourceRecord[]>,
    reqResult(lesStore.getAll()) as Promise<GeneratedStudyLesson[]>,
    reqResult(fcStore.getAll()) as Promise<FlashcardProgressRecord[]>,
  ]);

  if (!cat) {
    await awaitTx(tx);
    return null;
  }

  const targetSources = allSources.filter((s) => s.categoryId === categoryId);
  const sourceIds = new Set(targetSources.map((s) => s.id));
  const targetLessons = allLessons.filter((l) => l.section === categoryId || sourceIds.has(l.sourceId));
  const lessonIds = new Set(targetLessons.map((l) => l.id));
  const targetFc = allFc.filter((f) => lessonIds.has(f.lessonId));

  catStore.delete(categoryId);
  for (const s of targetSources) srcStore.delete(s.id);
  for (const l of targetLessons) lesStore.delete(l.id);
  for (const f of targetFc) fcStore.delete(f.key);

  await awaitTx(tx);
  return {
    kind: 'category',
    label: `Раздел «${cat.shortTitle}»`,
    categories: [cat],
    sources: targetSources,
    lessons: targetLessons,
    flashcards: targetFc,
    removedLessonIds: Array.from(lessonIds),
  };
}

export async function deleteStudySource(sourceId: string): Promise<StudyUndoSnapshot | null> {
  const db = await openStudyDb();
  const tx = db.transaction([STORE_SOURCES, STORE_LESSONS, STORE_FLASHCARDS], 'readwrite');
  const srcStore = tx.objectStore(STORE_SOURCES);
  const lesStore = tx.objectStore(STORE_LESSONS);
  const fcStore = tx.objectStore(STORE_FLASHCARDS);

  const [src, allLessons, allFc] = await Promise.all([
    reqResult(srcStore.get(sourceId)) as Promise<StudySourceRecord | undefined>,
    reqResult(lesStore.getAll()) as Promise<GeneratedStudyLesson[]>,
    reqResult(fcStore.getAll()) as Promise<FlashcardProgressRecord[]>,
  ]);

  if (!src) {
    await awaitTx(tx);
    return null;
  }

  const targetLessons = allLessons.filter((l) => l.sourceId === sourceId);
  const lessonIds = new Set(targetLessons.map((l) => l.id));
  const targetFc = allFc.filter((f) => lessonIds.has(f.lessonId));

  srcStore.delete(sourceId);
  for (const l of targetLessons) lesStore.delete(l.id);
  for (const f of targetFc) fcStore.delete(f.key);

  await awaitTx(tx);
  return {
    kind: 'source',
    label: `Источник «${src.title}»`,
    categories: [],
    sources: [src],
    lessons: targetLessons,
    flashcards: targetFc,
    removedLessonIds: Array.from(lessonIds),
  };
}

export async function deleteGeneratedLesson(lessonId: string): Promise<StudyUndoSnapshot | null> {
  const db = await openStudyDb();
  const tx = db.transaction([STORE_SOURCES, STORE_LESSONS, STORE_FLASHCARDS], 'readwrite');
  const srcStore = tx.objectStore(STORE_SOURCES);
  const lesStore = tx.objectStore(STORE_LESSONS);
  const fcStore = tx.objectStore(STORE_FLASHCARDS);

  const [lesson, allFc] = await Promise.all([
    reqResult(lesStore.get(lessonId)) as Promise<GeneratedStudyLesson | undefined>,
    reqResult(fcStore.getAll()) as Promise<FlashcardProgressRecord[]>,
  ]);

  if (!lesson) {
    await awaitTx(tx);
    return null;
  }

  const targetFc = allFc.filter((f) => f.lessonId === lessonId);
  lesStore.delete(lessonId);
  for (const f of targetFc) fcStore.delete(f.key);

  const src = (await reqResult(srcStore.get(lesson.sourceId))) as StudySourceRecord | undefined;
  const sourcesBackup: StudySourceRecord[] = [];
  if (src) {
    sourcesBackup.push(src);
    srcStore.put({
      ...src,
      completedOutlineOrders: src.completedOutlineOrders.filter((o) => o !== lesson.outlineOrder),
      status: 'partial',
      updatedAt: Date.now(),
    });
  }

  await awaitTx(tx);
  return {
    kind: 'lesson',
    label: `Урок «${lesson.title}»`,
    categories: [],
    sources: sourcesBackup,
    lessons: [lesson],
    flashcards: targetFc,
    removedLessonIds: [lessonId],
  };
}

export async function restoreStudySnapshot(snapshot: StudyUndoSnapshot): Promise<void> {
  const db = await openStudyDb();
  const tx = db.transaction([STORE_CATEGORIES, STORE_SOURCES, STORE_LESSONS, STORE_FLASHCARDS], 'readwrite');
  for (const cat of snapshot.categories) tx.objectStore(STORE_CATEGORIES).put(cat);
  for (const src of snapshot.sources) tx.objectStore(STORE_SOURCES).put(src);
  for (const les of snapshot.lessons) tx.objectStore(STORE_LESSONS).put(les);
  for (const fc of snapshot.flashcards) tx.objectStore(STORE_FLASHCARDS).put(fc);
  await awaitTx(tx);
}

export function createCustomCategoryId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, '-')
    .replace(/[а-яё]/gi, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 18);
  const rand = Math.random().toString(36).slice(2, 7);
  return `custom-${slug || 'track'}-${rand}`;
}

export function __resetStudyDbForTests(): void {
  dbPromise = undefined;
}
