import { portalHref, type StudyRouteTab } from '../navigation/portalRoute';
import { FlightTitle } from './PortalMotion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  COMPACT_LESSONS_BY_ID,
  READY_LESSONS,
  type LessonSectionId,
  type ReadyLessonItem,
} from '../data/curriculumRegistry';
import { CODE_GO_META, CODE_NETMIKO_META, CODE_PYTHON_META } from '../data/codeLessons';
import {
  CYBERSEC_ANALYSIS_META,
  CYBERSEC_ATTACKS_META,
  CYBERSEC_BASICS_META,
} from '../data/cybersecLessons';
import {
  DEVOPS_CICD_META,
  DEVOPS_DOCKER_META,
  DEVOPS_GIT_META,
  DEVOPS_K8S_META,
} from '../data/devopsLessons';
import { LINUX_LESSON_META } from '../data/linuxLesson';
import { MIKROTIK_LESSON_META } from '../data/mikrotikLesson';
import { ROUTER_LESSON_META } from '../data/routerLesson';
import {
  fuzzySearchSources,
  SOURCES_CATALOG,
  toSourceItem,
} from '../data/sourcesCatalog';
import {
  STUDY_CATEGORIES,
  type StudyCategoryId,
  type StudyResource,
} from '../data/studyResources';
import type {
  DifficultyLevel,
  GitHubCachePayload,
  GitHubRepoStats,
  SourceItem,
} from '../types';
import { CodeLessonView } from './CodeLessonView';
import { CompactLessonView } from './CompactLessonView';
import { CybersecLessonView } from './CybersecLessonView';
import { DevopsLessonView } from './DevopsLessonView';
import { LessonVideoBlock } from './LessonVideoBlock';
import { GitHubRepoCard } from './lessons/GitHubRepoCard';
import { SourceCard } from './lessons/SourceCard';
import { LinuxLessonView } from './LinuxLessonView';
import { MikrotikLessonView } from './MikrotikLessonView';
import { RouterLessonView } from './RouterLessonView';
import { AddStudySourceWizard } from './study/AddStudySourceWizard';
import { ExamCheatSheetModal } from './study/ExamCheatSheetModal';
import { GeneratedLessonExamView } from './study/GeneratedLessonExamView';
import { generateRemainingLessons } from '../services/studyAiService';
import {
  deleteGeneratedLesson,
  deleteStudyCategory,
  deleteStudySource,
  isBuiltInStudyCategory,
  loadAllStudyData,
  restoreStudySnapshot,
  setFlashcardStatus,
  type CustomStudyCategory,
  type GeneratedStudyLesson,
  type StudySourceRecord,
  type StudyUndoSnapshot,
} from '../services/studySourcesDb';
import {
  CircularProgressRing,
  DifficultyText,
  ObsidianPanel,
  SecurityAlertBanner,
} from './ui/ObsidianUI';

export type StudyTabId = StudyRouteTab;

const GH_CACHE_KEY = 'netguard_github_meta_cache_v2';
const GH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function loadGitHubCache(): GitHubCachePayload | null {
  try {
    const raw = window.localStorage.getItem(GH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GitHubCachePayload;
    if (parsed && typeof parsed.fetchedAt === 'number' && parsed.repos) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function isLessonSection(tab: StudyTabId): boolean {
  return tab !== 'github';
}

function isBuiltInTab(tab: StudyTabId): tab is StudyCategoryId {
  return isBuiltInStudyCategory(tab);
}

function renderBuiltInLessonComponent(
  lessonId: string,
  completed: boolean,
  onToggleCompleted: () => void,
) {
  if (lessonId === ROUTER_LESSON_META.id) {
    return <RouterLessonView completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === MIKROTIK_LESSON_META.id) {
    return <MikrotikLessonView completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === LINUX_LESSON_META.id) {
    return <LinuxLessonView completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === CYBERSEC_BASICS_META.id) {
    return <CybersecLessonView variant="basics" completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === CYBERSEC_ATTACKS_META.id) {
    return <CybersecLessonView variant="attacks" completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === CYBERSEC_ANALYSIS_META.id) {
    return <CybersecLessonView variant="analysis" completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === CODE_PYTHON_META.id) {
    return <CodeLessonView variant="python" completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === CODE_NETMIKO_META.id) {
    return <CodeLessonView variant="netmiko" completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === CODE_GO_META.id) {
    return <CodeLessonView variant="go" completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === DEVOPS_GIT_META.id) {
    return <DevopsLessonView variant="git" completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === DEVOPS_DOCKER_META.id) {
    return <DevopsLessonView variant="docker" completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === DEVOPS_K8S_META.id) {
    return <DevopsLessonView variant="k8s" completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  if (lessonId === DEVOPS_CICD_META.id) {
    return <DevopsLessonView variant="cicd" completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  const compact = COMPACT_LESSONS_BY_ID[lessonId];
  if (compact) {
    return <CompactLessonView lesson={compact} completed={completed} onToggleCompleted={onToggleCompleted} />;
  }
  return null;
}

interface UnifiedLessonItem {
  id: string;
  section: string;
  order: number;
  title: string;
  level: DifficultyLevel;
  duration: string;
  summary: string;
  objective?: string;
  tags: string[];
  isGenerated: boolean;
  sourceRef?: string;
  generated?: GeneratedStudyLesson;
}

interface StudySectionProps {
  activeTab: StudyTabId;
  openLessonId: string | null;
  onOpenLesson: (id: string) => void;
  onCloseLesson: () => void;
  onChangeTab: (tab: StudyTabId) => void;
  completedIds: string[];
  onToggleCompleted: (id: string) => void;
  customResources: StudyResource[];
  onAddCustomResource: (item: StudyResource) => void;
  onRemoveCustomResource: (id: string) => void;
  onCleanDeletedStudyIds?: (ids: string[]) => void;
}

export function StudySection({
  activeTab,
  openLessonId,
  onOpenLesson,
  onCloseLesson,
  onChangeTab,
  completedIds,
  onToggleCompleted,
  customResources,
  onAddCustomResource,
  onRemoveCustomResource,
  onCleanDeletedStudyIds,
}: StudySectionProps) {
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<'Все' | DifficultyLevel>('Все');
  const [showAddForm, setShowAddForm] = useState(false);

  const [ghCache, setGhCache] = useState<GitHubCachePayload | null>(loadGitHubCache);
  const [ghLoading, setGhLoading] = useState(false);
  const [ghError, setGhError] = useState('');

  // Custom colored categories + AI sources + generated lessons (IndexedDB)
  const [customCategories, setCustomCategories] = useState<CustomStudyCategory[]>([]);
  const [studySources, setStudySources] = useState<StudySourceRecord[]>([]);
  const [generatedLessons, setGeneratedLessons] = useState<GeneratedStudyLesson[]>([]);
  const [flashcardProgress, setFlashcardProgress] = useState<Record<string, 'known' | 'review'>>({});
  const [cheatSheetSource, setCheatSheetSource] = useState<StudySourceRecord | null>(null);
  const [resumingSourceId, setResumingSourceId] = useState<string | null>(null);
  const [resumeMessage, setResumeMessage] = useState('');
  const [resumeError, setResumeError] = useState('');
  const resumeAbortRef = useRef<AbortController | null>(null);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const [undoToast, setUndoToast] = useState<StudyUndoSnapshot | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshStudyDb = useCallback(async () => {
    try {
      const data = await loadAllStudyData();
      setCustomCategories(data.categories);
      setStudySources(data.sources);
      setGeneratedLessons(data.lessons);
      setFlashcardProgress(data.flashcardProgress);
    } catch {
      // IndexedDB unavailable in restricted environments
    }
  }, []);

  useEffect(() => {
    void refreshStudyDb();
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, [refreshStudyDb]);

  const showUndo = useCallback((snapshot: StudyUndoSnapshot) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast(snapshot);
    undoTimerRef.current = setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 5500);
  }, []);

  const handleUndoRestore = async () => {
    if (!undoToast) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    const snap = undoToast;
    setUndoToast(null);
    await restoreStudySnapshot(snap);
    await refreshStudyDb();
    if (snap.kind === 'category' && snap.categories[0]) {
      onChangeTab(snap.categories[0].id as StudyTabId);
    }
  };

  const handleDeleteCategory = async (catId: string) => {
    if (isBuiltInStudyCategory(catId)) return;
    setConfirmDeleteCatId(null);
    const snap = await deleteStudyCategory(catId);
    if (!snap) return;
    onCleanDeletedStudyIds?.(snap.removedLessonIds);
    await refreshStudyDb();
    if (activeTab === catId) {
      onChangeTab('networks');
    }
    showUndo(snap);
  };

  const handleDeleteSource = async (sourceId: string) => {
    const snap = await deleteStudySource(sourceId);
    if (!snap) return;
    onCleanDeletedStudyIds?.(snap.removedLessonIds);
    await refreshStudyDb();
    if (openLessonId && snap.removedLessonIds.includes(openLessonId)) {
      onCloseLesson();
    }
    showUndo(snap);
  };

  const handleDeleteLesson = async (lessonId: string) => {
    const snap = await deleteGeneratedLesson(lessonId);
    if (!snap) return;
    onCleanDeletedStudyIds?.(snap.removedLessonIds);
    await refreshStudyDb();
    if (openLessonId === lessonId) {
      onCloseLesson();
    }
    showUndo(snap);
  };

  const handleRateFlashcard = async (lessonId: string, cardId: string, status: 'known' | 'review') => {
    setFlashcardProgress((prev) => ({ ...prev, [`${lessonId}:${cardId}`]: status }));
    await setFlashcardStatus(lessonId, cardId, status).catch(() => {});
  };

  const handleResumeSource = async (src: StudySourceRecord) => {
    if (resumingSourceId) return;
    const ctrl = new AbortController();
    resumeAbortRef.current = ctrl;
    setResumingSourceId(src.id);
    setResumeError('');
    setResumeMessage('Догенерация оставшихся уроков…');
    const catName =
      STUDY_CATEGORIES.find((c) => c.id === src.categoryId)?.shortTitle
      ?? customCategories.find((c) => c.id === src.categoryId)?.shortTitle
      ?? 'Учёба';
    try {
      await generateRemainingLessons(src, {
        categoryName: catName,
        signal: ctrl.signal,
        onProgress: (upd) => {
          setResumeMessage(`${upd.message} (${upd.percent}%)`);
          if (upd.phase === 'error') {
            setResumeError(upd.message);
          } else {
            setResumeError('');
          }
        },
        onLessonSaved: (lesson, updatedSource) => {
          setGeneratedLessons((prev) => {
            const exists = prev.some((l) => l.id === lesson.id);
            return exists ? prev.map((l) => (l.id === lesson.id ? lesson : l)) : [...prev, lesson];
          });
          setStudySources((prev) => prev.map((s) => (s.id === updatedSource.id ? updatedSource : s)));
        },
      });
      await refreshStudyDb();
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setResumeError(err instanceof Error ? err.message : 'Ошибка догенерации уроков.');
      }
    } finally {
      resumeAbortRef.current = null;
      setResumingSourceId(null);
      setTimeout(() => setResumeMessage(''), 8000);
    }
  };

  const allSources = useMemo<SourceItem[]>(
    () => [...customResources.map(toSourceItem), ...SOURCES_CATALOG],
    [customResources],
  );

  const githubRepos = useMemo(
    () =>
      allSources
        .filter((s) => Boolean(s.githubRepo))
        .map((s) => s.githubRepo as string),
    [allSources],
  );

  const fetchGitHubMetadata = useCallback(async () => {
    if (ghLoading || githubRepos.length === 0) return;
    setGhLoading(true);
    setGhError('');

    const nextRepos: Record<string, GitHubRepoStats> = {
      ...(ghCache?.repos ?? {}),
    };
    let successCount = 0;
    let rateLimited = false;

    await Promise.all(
      githubRepos.map(async (slug) => {
        try {
          const res = await fetch(`https://api.github.com/repos/${slug}`, {
            headers: { Accept: 'application/vnd.github+json' },
          });
          if (res.status === 403 || res.status === 429) {
            rateLimited = true;
            return;
          }
          if (!res.ok) return;
          const data = (await res.json()) as {
            stargazers_count?: number;
            forks_count?: number;
            open_issues_count?: number;
            language?: string | null;
            pushed_at?: string;
            description?: string | null;
            owner?: { avatar_url?: string | null; login?: string };
          };
          nextRepos[slug] = {
            stars: Number(data.stargazers_count ?? 0),
            forks: Number(data.forks_count ?? 0),
            openIssues: Number(data.open_issues_count ?? 0),
            language: data.language ?? null,
            pushedAt: data.pushed_at ?? '',
            description: data.description ?? null,
            avatarUrl: data.owner?.avatar_url ?? null,
            ownerLogin: data.owner?.login ?? slug.split('/')[0] ?? 'GH',
          };
          successCount += 1;
        } catch {
          // Skip individual network error silently
        }
      }),
    );

    if (successCount > 0) {
      const payload: GitHubCachePayload = {
        fetchedAt: Date.now(),
        repos: nextRepos,
      };
      setGhCache(payload);
      try {
        window.localStorage.setItem(GH_CACHE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota
      }
    }

    if (rateLimited) {
      setGhError(
        'Лимит запросов GitHub API временно исчерпан. Показаны сохранённые данные из 24-часового кеша.',
      );
    } else if (successCount === 0) {
      setGhError(
        'Не удалось подключиться к GitHub API (проверьте сеть). Показан встроенный каталог.',
      );
    }

    setGhLoading(false);
  }, [ghCache, ghLoading, githubRepos]);

  useEffect(() => {
    if (activeTab !== 'github') return;
    const isFresh = ghCache && Date.now() - ghCache.fetchedAt < GH_CACHE_TTL_MS;
    if (!isFresh && !ghLoading) {
      void fetchGitHubMetadata();
    }
  }, [activeTab, fetchGitHubMetadata, ghCache, ghLoading]);

  const activeCustomCategory = useMemo(
    () => customCategories.find((c) => c.id === activeTab) ?? null,
    [activeTab, customCategories],
  );

  const activeAccentHex = activeCustomCategory?.hex;

  const activeCategoryMeta = useMemo(() => {
    const builtIn = STUDY_CATEGORIES.find((c) => c.id === activeTab);
    if (builtIn) return builtIn;
    if (activeCustomCategory) {
      return {
        id: activeCustomCategory.id,
        title: activeCustomCategory.name,
        shortTitle: activeCustomCategory.shortTitle,
        subtitle: activeCustomCategory.subtitle,
        safetyNote: undefined,
      };
    }
    return STUDY_CATEGORIES[0];
  }, [activeCustomCategory, activeTab]);

  // Unified lessons list (built-in + AI-generated)
  const allUnifiedLessons = useMemo<UnifiedLessonItem[]>(() => {
    const builtIn: UnifiedLessonItem[] = READY_LESSONS.map((l) => ({
      ...l,
      isGenerated: false,
    }));
    const gen: UnifiedLessonItem[] = generatedLessons.map((l) => ({
      id: l.id,
      section: l.section,
      order: l.order,
      title: l.title,
      level: l.level,
      duration: l.duration,
      summary: l.summary,
      objective: l.objective,
      tags: l.tags,
      isGenerated: true,
      sourceRef: l.sourceRef,
      generated: l,
    }));
    return [...builtIn, ...gen];
  }, [generatedLessons]);

  const sectionLessons = useMemo<UnifiedLessonItem[]>(() => {
    if (!isLessonSection(activeTab)) return [];
    const builtIn = allUnifiedLessons
      .filter((l) => l.section === activeTab && !l.isGenerated)
      .sort((a, b) => a.order - b.order);
    const gen = allUnifiedLessons
      .filter((l) => l.section === activeTab && l.isGenerated)
      .sort((a, b) => (a.generated?.createdAt ?? 0) - (b.generated?.createdAt ?? 0) || a.order - b.order);
    return [...builtIn, ...gen.map((g, idx) => ({ ...g, order: builtIn.length + idx + 1 }))];
  }, [activeTab, allUnifiedLessons]);

  const filteredLessons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sectionLessons.filter((lesson) => {
      if (levelFilter !== 'Все' && lesson.level !== levelFilter) return false;
      if (!q) return true;
      return (
        lesson.title.toLowerCase().includes(q)
        || lesson.summary.toLowerCase().includes(q)
        || lesson.tags.some((t) => t.toLowerCase().includes(q))
        || String(lesson.order).padStart(2, '0').includes(q)
      );
    });
  }, [levelFilter, search, sectionLessons]);

  const sectionAiSources = useMemo(
    () => studySources.filter((s) => s.categoryId === activeTab),
    [activeTab, studySources],
  );

  const activeLessonIndex = useMemo(() => {
    if (!openLessonId) return -1;
    return sectionLessons.findIndex((l) => l.id === openLessonId);
  }, [openLessonId, sectionLessons]);

  const activeLesson = activeLessonIndex >= 0 ? sectionLessons[activeLessonIndex] : null;
  const prevLesson = activeLessonIndex > 0 ? sectionLessons[activeLessonIndex - 1] : null;
  const nextLesson =
    activeLessonIndex >= 0 && activeLessonIndex < sectionLessons.length - 1
      ? sectionLessons[activeLessonIndex + 1]
      : null;

  const visibleSources = useMemo<SourceItem[]>(() => {
    if (!isBuiltInTab(activeTab)) return [];
    return fuzzySearchSources(allSources, search, activeTab, levelFilter);
  }, [activeTab, allSources, levelFilter, search]);

  const completedTotalLessons = allUnifiedLessons.filter((l) => completedIds.includes(l.id)).length;
  const totalOverallPercent = Math.round(
    (completedTotalLessons / Math.max(1, allUnifiedLessons.length)) * 100,
  );
  const sectionDoneCount = sectionLessons.filter((l) => completedIds.includes(l.id)).length;
  const sectionPercent =
    sectionLessons.length > 0 ? Math.round((sectionDoneCount / sectionLessons.length) * 100) : 0;

  return (
    <div className="space-y-8">
      {/* Header with Overall Progress Ring */}
      <ObsidianPanel padding="lg" className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-5 min-w-0">
          <CircularProgressRing percent={totalOverallPercent} size={82} strokeWidth={6} />
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-mono font-medium text-flame-700 dark:text-flame-400 tabular-nums">
              {completedTotalLessons} / {allUnifiedLessons.length} уроков пройдено
            </p>
            <FlightTitle className="font-display text-2xl sm:text-3xl font-extrabold text-warm-900 dark:text-white text-balance">
              Учёба и практика
            </FlightTitle>
            <p className="text-xs sm:text-sm text-warm-600 dark:text-warm-400 max-w-[62ch]">
              Базовые направления, свои цветные разделы и AI-комбайн для подготовки к экзаменам из PDF, текста, видео и аудио.
            </p>
          </div>
        </div>

        {!activeLesson && (
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border border-flame-500/40 bg-flame-600 text-white hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] dark:hover:bg-flame-300 shadow-[0_0_20px_-6px_color-mix(in_srgb,var(--ng-accent)_55%,transparent)] transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4" />
            <span>{showAddForm ? 'Скрыть форму' : 'Добавить источник'}</span>
          </button>
        )}
      </ObsidianPanel>

      {/* Upgraded Multimodal AI Source Wizard */}
      {showAddForm && (
        <AddStudySourceWizard
          activeTab={activeTab}
          customCategories={customCategories}
          onClose={() => setShowAddForm(false)}
          onCategoryCreated={(cat) => {
            setCustomCategories((prev) => [...prev, cat]);
          }}
          onSourceCreated={(source) => {
            setStudySources((prev) => [source, ...prev]);
          }}
          onLessonSaved={(lesson, updatedSource) => {
            setGeneratedLessons((prev) => {
              const exists = prev.some((l) => l.id === lesson.id);
              return exists ? prev.map((l) => (l.id === lesson.id ? lesson : l)) : [...prev, lesson];
            });
            setStudySources((prev) => {
              const exists = prev.some((s) => s.id === updatedSource.id);
              return exists ? prev.map((s) => (s.id === updatedSource.id ? updatedSource : s)) : [updatedSource, ...prev];
            });
          }}
          onIngestFinished={(categoryId) => {
            void refreshStudyDb();
            onChangeTab(categoryId as StudyTabId);
          }}
          onAddUrlResource={(item) => {
            onAddCustomResource(item);
            onChangeTab(item.category);
          }}
        />
      )}

      {/* Segmented Category Strip (Built-in + Custom Colored Categories after GitHub) */}
      <div
        role="tablist"
        aria-label="Разделы обучения"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl obsidian-panel w-fit max-w-full"
      >
        {STUDY_CATEGORIES.map((cat) => {
          const isActive = cat.id === activeTab;
          const count =
            cat.id === 'github'
              ? allSources.filter((r) => r.category === 'github').length
              : allUnifiedLessons.filter((l) => l.section === cat.id).length;
          return (
            <button
              key={cat.id}
              role="tab"
              aria-selected={isActive}
              type="button"
              onClick={() => onChangeTab(cat.id as StudyTabId)}
              className={`relative px-3.5 py-2 text-xs font-semibold rounded-xl transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-flame-500 ${
                isActive
                  ? 'bg-flame-600 text-white shadow-[0_0_20px_-4px_color-mix(in_srgb,var(--ng-accent)_55%,transparent)] dark:bg-flame-400/15 dark:text-flame-200 dark:ring-1 dark:ring-flame-400/40'
                  : 'text-warm-600 hover:text-warm-900 hover:bg-warm-200/60 dark:text-warm-400 dark:hover:text-warm-100 dark:hover:bg-white/[0.05]'
              }`}
            >
              <span>{cat.shortTitle}</span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  isActive ? 'text-flame-100 dark:text-flame-300' : 'text-warm-400 dark:text-warm-500'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}

        {/* Custom Colored Categories right after GitHub */}
        {customCategories.map((cat) => {
          const isActive = cat.id === activeTab;
          const count = allUnifiedLessons.filter((l) => l.section === cat.id).length;
          const confirming = confirmDeleteCatId === cat.id;
          return (
            <div key={cat.id} className="relative flex items-center group">
              <button
                role="tab"
                aria-selected={isActive}
                type="button"
                onClick={() => onChangeTab(cat.id as StudyTabId)}
                style={
                  isActive
                    ? {
                        backgroundColor: `${cat.hex}22`,
                        borderColor: cat.hex,
                        color: cat.hex,
                      }
                    : { borderColor: `${cat.hex}44` }
                }
                className={`pl-3 pr-2 py-2 text-xs font-semibold rounded-xl border transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 ${
                  isActive
                    ? 'shadow-sm ring-1 ring-current/30'
                    : 'text-warm-700 dark:text-warm-200 hover:bg-warm-200/50 dark:hover:bg-white/[0.06]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: cat.hex }}
                  aria-hidden="true"
                />
                <span>{cat.shortTitle}</span>
                <span
                  className="font-mono text-[11px] tabular-nums opacity-80"
                  style={{ color: cat.hex }}
                >
                  {count}
                </span>
                {confirming ? (
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteCategory(cat.id);
                    }}
                    className="ml-0.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] hover:bg-rose-500"
                    title="Подтвердить удаление раздела"
                  >
                    Удалить?
                  </span>
                ) : (
                  <span
                    role="button"
                    aria-label={`Удалить раздел ${cat.shortTitle}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDeleteCatId(cat.id);
                      setTimeout(() => {
                        setConfirmDeleteCatId((cur) => (cur === cat.id ? null : cur));
                      }, 3500);
                    }}
                    className="ml-0.5 p-0.5 rounded opacity-50 hover:opacity-100 hover:text-rose-500 transition-opacity"
                    title="Удалить раздел"
                  >
                    <X className="w-3 h-3" />
                  </span>
                )}
              </button>
            </div>
          );
        })}

        {/* Quick add custom category shortcut */}
        <button
          type="button"
          onClick={() => setShowAddForm(true)}
          title="Добавить источник или создать цветной раздел"
          aria-label="Добавить источник или создать цветной раздел"
          className="px-2.5 py-2 text-xs font-semibold rounded-xl border border-dashed border-warm-300 dark:border-white/[0.18] text-warm-500 hover:text-flame-600 dark:hover:text-flame-300 hover:border-flame-500/40 cursor-pointer flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Filter Toolbar */}
      {!activeLesson && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(['Все', 'С нуля', 'Средний', 'Продвинутый'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                  levelFilter === lvl
                    ? 'bg-flame-600 text-white border-flame-600 shadow-[0_0_18px_-5px_color-mix(in_srgb,var(--ng-accent)_55%,transparent)] dark:bg-flame-400/15 dark:text-flame-200 dark:border-flame-400/45'
                    : 'obsidian-panel text-warm-700 dark:text-warm-300 hover:border-flame-500/35'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-warm-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeTab === 'github'
                  ? 'Поиск по репозиториям и тегам…'
                  : 'Поиск по урокам и источникам…'
              }
              className="w-full pl-10 pr-3.5 py-2.5 text-xs rounded-xl obsidian-panel text-warm-900 dark:text-warm-100 placeholder:text-warm-400 dark:placeholder:text-warm-500 focus:outline-none focus:ring-2 focus:ring-flame-500"
            />
          </div>
        </div>
      )}

      {openLessonId && !activeLesson && (
        <div role="status" className="obsidian-panel p-4">
          Урок по этому адресу не найден. Выберите урок из списка ниже.
        </div>
      )}

      {/* Main Content Area */}
      {activeLesson ? (
        <div key={activeLesson.id} className="space-y-6 animate-ng-fade-up" data-lesson-id={activeLesson.id}>
          {/* Top Lesson Nav Bar */}
          <ObsidianPanel padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onCloseLesson}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg border border-warm-200 dark:border-white/[0.1] text-warm-700 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Назад к списку</span>
            </button>

            <div className="text-xs font-mono text-warm-500 dark:text-warm-400 tabular-nums">
              {activeCategoryMeta.shortTitle} → Урок{' '}
              {String(activeLesson.order).padStart(2, '0')} /{' '}
              {String(sectionLessons.length).padStart(2, '0')}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!prevLesson}
                onClick={() => prevLesson && onOpenLesson(prevLesson.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-warm-200 dark:border-white/[0.1] text-warm-700 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-white/[0.05] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Назад</span>
              </button>
              <button
                type="button"
                disabled={!nextLesson}
                onClick={() => nextLesson && onOpenLesson(nextLesson.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-flame-600 text-white hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] dark:hover:bg-flame-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span>Следующий урок</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </ObsidianPanel>

          {activeLesson.isGenerated && activeLesson.generated ? (
            <GeneratedLessonExamView
              lesson={activeLesson.generated}
              categoryTitle={activeCategoryMeta.shortTitle}
              accentHex={activeAccentHex}
              completed={completedIds.includes(activeLesson.id)}
              flashcardProgress={flashcardProgress}
              onToggleCompleted={() => onToggleCompleted(activeLesson.id)}
              onRateFlashcard={(cardId, status) =>
                void handleRateFlashcard(activeLesson.id, cardId, status)
              }
              onOpenCheatSheet={() => {
                const src = studySources.find((s) => s.id === activeLesson.generated?.sourceId);
                if (src) setCheatSheetSource(src);
              }}
              onDeleteLesson={() => void handleDeleteLesson(activeLesson.id)}
            />
          ) : (
            <>
              <ObsidianPanel padding="sm" className="space-y-1">
                <h2 className="font-display font-bold">Цель урока</h2>
                <p className="text-sm text-warm-700 dark:text-warm-300">
                  {activeLesson.objective ?? activeLesson.summary}
                </p>
              </ObsidianPanel>
              {renderBuiltInLessonComponent(
                activeLesson.id,
                completedIds.includes(activeLesson.id),
                () => onToggleCompleted(activeLesson.id),
              )}
              <LessonVideoBlock lessonId={activeLesson.id} lessonTitle={activeLesson.title} />
            </>
          )}

          {/* Bottom Lesson Nav Footer */}
          <ObsidianPanel padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onCloseLesson}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-warm-200 dark:border-white/[0.1] text-warm-700 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-white/[0.05] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>К списку «{activeCategoryMeta.shortTitle}»</span>
            </button>
            <div className="flex items-center gap-2">
              {prevLesson && (
                <button
                  type="button"
                  onClick={() => onOpenLesson(prevLesson.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl border border-warm-200 dark:border-white/[0.1] text-warm-700 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-white/[0.05] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Предыдущий урок</span>
                </button>
              )}
              {nextLesson && (
                <button
                  type="button"
                  onClick={() => onOpenLesson(nextLesson.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-flame-600 text-white hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] dark:hover:bg-flame-300 shadow-[0_0_22px_-6px_color-mix(in_srgb,var(--ng-accent)_60%,transparent)] cursor-pointer"
                >
                  <span>Следующий урок</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </ObsidianPanel>
        </div>
      ) : (
        <div className="space-y-10">
          {/* Section Title & Actions */}
          <div className="space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  {activeAccentHex && (
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0"
                      style={{ backgroundColor: activeAccentHex }}
                    />
                  )}
                  <h2 className="font-display text-2xl font-bold text-warm-900 dark:text-white">
                    {activeCategoryMeta.title}
                  </h2>
                </div>
                <p className="text-sm text-warm-600 dark:text-warm-400 max-w-[70ch]">
                  {activeCategoryMeta.subtitle}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {activeCustomCategory && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteCategory(activeCustomCategory.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-rose-500/35 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Удалить раздел</span>
                  </button>
                )}

                {activeTab === 'github' && (
                  <>
                    {ghCache && (
                      <span className="text-xs font-mono text-warm-500 dark:text-warm-400 tabular-nums">
                        кеш:{' '}
                        {new Date(ghCache.fetchedAt).toLocaleTimeString('ru-RU', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void fetchGitHubMetadata()}
                      disabled={ghLoading}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-flame-600 hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] dark:hover:bg-flame-300 rounded-xl transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${ghLoading ? 'animate-spin' : ''}`} />
                      <span>{ghLoading ? 'Синхронизация…' : 'Синхронизировать с GitHub'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {activeCategoryMeta.safetyNote && (
              <SecurityAlertBanner title="Правило безопасности лаборатории" tone="amber">
                {activeCategoryMeta.safetyNote}
              </SecurityAlertBanner>
            )}

            {activeTab === 'github' && ghError && (
              <SecurityAlertBanner tone="cyan">{ghError}</SecurityAlertBanner>
            )}
          </div>

          {/* AI-processed sources (with Cheat-sheet + Resume + 1-click delete) */}
          {sectionAiSources.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-warm-900 dark:text-warm-100 uppercase tracking-wide">
                  Загруженные AI-материалы и шпаргалки
                </h3>
                {resumeError ? (
                  <span className="text-xs font-mono text-rose-600 dark:text-rose-400 font-semibold">
                    {resumeError}
                  </span>
                ) : resumeMessage ? (
                  <span className="text-xs font-mono text-flame-600 dark:text-flame-300">
                    {resumeMessage}
                  </span>
                ) : null}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {sectionAiSources.map((src) => {
                  const totalOutlines = src.blueprint.lessonOutlines.length;
                  const doneOutlines = src.completedOutlineOrders.length;
                  const incomplete = doneOutlines < totalOutlines;
                  const isResuming = resumingSourceId === src.id;
                  const srcLessons = generatedLessons.filter((l) => l.sourceId === src.id);
                  const totalCards = srcLessons.reduce((acc, l) => acc + (l.flashcards?.length ?? 0), 0);
                  const totalQuiz = srcLessons.reduce((acc, l) => acc + (l.quizList?.length ?? 0), 0);
                  const totalQa = srcLessons.reduce((acc, l) => acc + (l.qaBreakdown?.length ?? 0), 0);
                  const expectedQa = src.detectedQACount ?? 0;
                  const chunksInfo = src.chunksCount ? `${src.coveredChunksCount ?? src.chunksCount}/${src.chunksCount} фрагм.` : '';
                  return (
                    <ObsidianPanel
                      key={src.id}
                      padding="sm"
                      className="space-y-2.5"
                      style={activeAccentHex ? { borderColor: `${activeAccentHex}44` } : undefined}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-display text-sm font-bold text-warm-900 dark:text-white truncate">
                            {src.title}
                          </div>
                          <div className="text-[11px] font-mono text-warm-500 dark:text-warm-400">
                            {src.detectedLanguage} · {doneOutlines}/{totalOutlines} уроков
                            {chunksInfo ? ` · ${chunksInfo}` : ''}
                            {src.materialType === 'qa_bank' ? ' · Q&A' : ` · ${src.sourceKind.toUpperCase()}`}
                          </div>
                          <div className="text-[11px] font-mono text-cyan-700 dark:text-cyan-300 mt-0.5">
                            {expectedQa > 0
                              ? `Вопросов: ${totalQa || totalQuiz}/${expectedQa} · `
                              : ''}
                            Карточек: {totalCards} · Квиз: {totalQuiz}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSource(src.id)}
                          aria-label={`Удалить источник ${src.title}`}
                          title="Удалить источник и все его уроки"
                          className="p-1.5 rounded-lg text-warm-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setCheatSheetSource(src)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-warm-300 dark:border-white/[0.14] hover:border-flame-500/50 text-warm-800 dark:text-warm-100 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Общая шпаргалка</span>
                        </button>
                        {incomplete && (
                          isResuming ? (
                            <button
                              type="button"
                              onClick={() => resumeAbortRef.current?.abort()}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Пауза / Стоп</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(resumingSourceId)}
                              onClick={() => void handleResumeSource(src)}
                              style={activeAccentHex ? { backgroundColor: activeAccentHex } : undefined}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-flame-600 text-white hover:opacity-90 disabled:opacity-60 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>Догенерировать оставшиеся ({Math.max(0, totalOutlines - doneOutlines)})</span>
                            </button>
                          )
                        )}
                      </div>
                    </ObsidianPanel>
                  );
                })}
              </div>
            </section>
          )}

          {/* Interactive Roadmap Lesson List */}
          {isLessonSection(activeTab) && (
            <section className="space-y-5">
              {/* Section Progress Bar */}
              <ObsidianPanel padding="md" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-warm-900 dark:text-warm-100 inline-flex items-center gap-2">
                    <BookOpen
                      className="w-4 h-4"
                      style={{ color: activeAccentHex || 'var(--ng-accent)' }}
                    />
                    <span>Прогресс раздела</span>
                  </span>
                  <span className="text-warm-600 dark:text-warm-400 tabular-nums font-mono">
                    {sectionDoneCount} / {sectionLessons.length} ({sectionPercent}%)
                  </span>
                </div>
                <div
                  className="ng-charge"
                  data-full={sectionPercent === 100}
                  role="progressbar"
                  aria-label="Прогресс раздела"
                  aria-valuenow={sectionPercent}
                >
                  <div
                    style={{
                      transform: `scaleX(${sectionPercent / 100})`,
                      background: activeAccentHex || undefined,
                    }}
                  />
                </div>
              </ObsidianPanel>

              {/* Roadmap List */}
              {filteredLessons.length > 0 ? (
                <div className="relative pl-6 sm:pl-8 space-y-3">
                  <span
                    aria-hidden="true"
                    className="absolute left-[11px] sm:left-[15px] top-4 bottom-4 w-px bg-gradient-to-b from-flame-500/40 via-warm-300 dark:via-white/[0.1] to-emerald-500/40"
                    style={activeAccentHex ? { background: `linear-gradient(to bottom, ${activeAccentHex}88, ${activeAccentHex}22, #10B98166)` } : undefined}
                  />

                  {filteredLessons.map((lesson) => {
                    const done = completedIds.includes(lesson.id);
                    return (
                      <div key={lesson.id} className="relative">
                        <span
                          aria-hidden="true"
                          style={!done && activeAccentHex ? { borderColor: `${activeAccentHex}88`, color: activeAccentHex } : undefined}
                          className={`absolute -left-6 sm:-left-8 top-1/2 -translate-y-1/2 w-[22px] sm:w-[30px] h-[22px] sm:h-[30px] rounded-full flex items-center justify-center font-mono text-[10px] sm:text-[11px] font-bold border transition-colors ${
                            done
                              ? 'bg-emerald-500/20 border-emerald-500/70 text-emerald-600 dark:text-emerald-300'
                              : 'bg-white dark:bg-[color:var(--ng-console)] border-warm-300 dark:border-white/[0.14] text-flame-700 dark:text-flame-400'
                          }`}
                        >
                          {String(lesson.order).padStart(2, '0')}
                        </span>

                        <div
                          className={`obsidian-panel obsidian-card-interactive rounded-2xl p-4 sm:p-5 flex items-stretch gap-3 ${
                            done ? 'border-emerald-500/35 dark:border-emerald-500/30' : ''
                          }`}
                        >
                          <a
                            href={portalHref({ section: 'study', tab: activeTab, lessonId: lesson.id })}
                            onClick={(event) => {
                              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
                              event.preventDefault();
                              onOpenLesson(lesson.id);
                            }}
                            className="flex-1 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer min-w-0"
                          >
                            <div className="min-w-0 space-y-1">
                              <h3 className="font-display text-sm sm:text-base font-bold text-warm-900 dark:text-warm-100 flex flex-wrap items-center gap-2">
                                <span>{lesson.title}</span>
                                {lesson.isGenerated && (
                                  <span
                                    className="font-mono text-[10px] px-1.5 py-0.5 rounded border"
                                    style={{
                                      borderColor: activeAccentHex ? `${activeAccentHex}55` : 'color-mix(in srgb, var(--ng-accent) 40%, transparent)',
                                      color: activeAccentHex || 'var(--ng-accent)',
                                    }}
                                  >
                                    AI · {lesson.sourceRef || 'экзамен'}
                                  </span>
                                )}
                              </h3>
                              <p className="text-xs text-warm-600 dark:text-warm-400 line-clamp-2">
                                {lesson.summary}
                              </p>
                              <div className="pt-1 flex flex-wrap items-center gap-2 text-xs text-warm-500 dark:text-warm-400">
                                <DifficultyText level={lesson.level} />
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  <Clock className="w-3 h-3" />
                                  {lesson.duration}
                                </span>
                                {done && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                      Пройдено
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>

                            <span
                              className="text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                              style={{ color: activeAccentHex || undefined }}
                            >
                              <span>Открыть</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </span>
                          </a>

                          <div className="self-center flex items-center gap-1 shrink-0">
                            {lesson.isGenerated && (
                              <button
                                type="button"
                                aria-label="Удалить AI-урок"
                                onClick={() => void handleDeleteLesson(lesson.id)}
                                className="p-2 rounded-xl text-warm-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={
                                done ? 'Снять отметку о прохождении' : 'Отметить пройденным'
                              }
                              onClick={() => onToggleCompleted(lesson.id)}
                              className="p-2 rounded-xl hover:bg-warm-100 dark:hover:bg-white/[0.06] cursor-pointer"
                            >
                              {done ? (
                                <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                              ) : (
                                <Circle className="w-5 h-5 text-warm-400 dark:text-warm-600" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <ObsidianPanel padding="md" className="text-center text-xs text-warm-500 dark:text-warm-400 space-y-2">
                  <div>
                    {activeCustomCategory
                      ? 'В этом разделе пока нет уроков. Нажмите «Добавить источник», чтобы загрузить PDF, текст или видео.'
                      : 'По текущему фильтру уроки не найдены.'}
                  </div>
                </ObsidianPanel>
              )}
            </section>
          )}

          {/* Sources Block OR GitHub Cards (Built-in tabs only) */}
          {isBuiltInTab(activeTab) && (
            <section className="space-y-4">
              {isLessonSection(activeTab) && (
                <div className="pt-6 border-t border-warm-200/80 dark:border-white/[0.07] flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
                      Источники и справочники
                    </h3>
                    <p className="text-xs text-warm-500 dark:text-warm-400 mt-0.5">
                      Проверенная документация и площадки для практики по разделу «
                      {activeCategoryMeta.shortTitle}».
                    </p>
                  </div>
                  <span className="text-xs font-mono text-warm-500 dark:text-warm-400 tabular-nums shrink-0">
                    {visibleSources.length} шт.
                  </span>
                </div>
              )}

              {visibleSources.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {visibleSources.map((item) => {
                    const done = completedIds.includes(item.id);
                    const isCustom = item.id.startsWith('custom-');
                    if (activeTab === 'github') {
                      return (
                        <GitHubRepoCard
                          key={item.id}
                          item={item}
                          stats={item.githubRepo ? ghCache?.repos[item.githubRepo] : undefined}
                          completed={done}
                          isCustom={isCustom}
                          onToggleCompleted={() => onToggleCompleted(item.id)}
                          onRemove={() => onRemoveCustomResource(item.id)}
                        />
                      );
                    }
                    return (
                      <SourceCard
                        key={item.id}
                        item={item}
                        completed={done}
                        isCustom={isCustom}
                        onToggleCompleted={() => onToggleCompleted(item.id)}
                        onRemove={() => onRemoveCustomResource(item.id)}
                      />
                    );
                  })}
                </div>
              ) : (
                <ObsidianPanel padding="md" className="text-center text-xs text-warm-500 dark:text-warm-400">
                  По текущему поиску источники не найдены.
                </ObsidianPanel>
              )}
            </section>
          )}
        </div>
      )}

      {/* Exam Cheat-Sheet Modal */}
      {cheatSheetSource && (
        <ExamCheatSheetModal
          source={cheatSheetSource}
          onClose={() => setCheatSheetSource(null)}
        />
      )}

      {/* 5-second Undo Toast after deleting category/source/lesson */}
      {undoToast && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 flex items-center gap-3 rounded-2xl border border-warm-300 dark:border-white/[0.16] bg-white dark:bg-[#111827] px-4 py-3 text-xs font-medium text-warm-900 dark:text-white shadow-2xl"
        >
          <span>Удалено: {undoToast.label}</span>
          <button
            type="button"
            onClick={() => void handleUndoRestore()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-flame-600 text-white hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] font-semibold cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>Отменить</span>
          </button>
          <button
            type="button"
            onClick={() => setUndoToast(null)}
            aria-label="Скрыть уведомление"
            className="p-0.5 text-warm-400 hover:text-warm-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

