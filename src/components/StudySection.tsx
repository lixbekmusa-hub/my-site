import { portalHref } from '../navigation/portalRoute';
import { FlightTitle } from './PortalMotion';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Clock,
  Plus,
  RefreshCw,
  Search,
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
import {
  CircularProgressRing,
  DifficultyText,
  ObsidianPanel,
  SecurityAlertBanner,
  SegmentedTabs,
} from './ui/ObsidianUI';

export type StudyTabId = StudyCategoryId;

const GH_CACHE_KEY = 'netguard_github_meta_cache_v2';
const GH_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours cache to prevent 403 rate limit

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

function isLessonSection(tab: StudyTabId): tab is LessonSectionId {
  return tab !== 'github';
}

function renderLessonComponent(
  lessonId: string,
  completed: boolean,
  onToggleCompleted: () => void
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
    return (
      <CybersecLessonView
        variant="basics"
        completed={completed}
        onToggleCompleted={onToggleCompleted}
      />
    );
  }
  if (lessonId === CYBERSEC_ATTACKS_META.id) {
    return (
      <CybersecLessonView
        variant="attacks"
        completed={completed}
        onToggleCompleted={onToggleCompleted}
      />
    );
  }
  if (lessonId === CYBERSEC_ANALYSIS_META.id) {
    return (
      <CybersecLessonView
        variant="analysis"
        completed={completed}
        onToggleCompleted={onToggleCompleted}
      />
    );
  }
  if (lessonId === CODE_PYTHON_META.id) {
    return (
      <CodeLessonView
        variant="python"
        completed={completed}
        onToggleCompleted={onToggleCompleted}
      />
    );
  }
  if (lessonId === CODE_NETMIKO_META.id) {
    return (
      <CodeLessonView
        variant="netmiko"
        completed={completed}
        onToggleCompleted={onToggleCompleted}
      />
    );
  }
  if (lessonId === CODE_GO_META.id) {
    return (
      <CodeLessonView
        variant="go"
        completed={completed}
        onToggleCompleted={onToggleCompleted}
      />
    );
  }
  if (lessonId === DEVOPS_GIT_META.id) {
    return (
      <DevopsLessonView
        variant="git"
        completed={completed}
        onToggleCompleted={onToggleCompleted}
      />
    );
  }
  if (lessonId === DEVOPS_DOCKER_META.id) {
    return (
      <DevopsLessonView
        variant="docker"
        completed={completed}
        onToggleCompleted={onToggleCompleted}
      />
    );
  }
  if (lessonId === DEVOPS_K8S_META.id) {
    return (
      <DevopsLessonView
        variant="k8s"
        completed={completed}
        onToggleCompleted={onToggleCompleted}
      />
    );
  }
  if (lessonId === DEVOPS_CICD_META.id) {
    return (
      <DevopsLessonView
        variant="cicd"
        completed={completed}
        onToggleCompleted={onToggleCompleted}
      />
    );
  }
  const compact = COMPACT_LESSONS_BY_ID[lessonId];
  if (compact) {
    return (
      <CompactLessonView
        lesson={compact}
        completed={completed}
        onToggleCompleted={onToggleCompleted}
      />
    );
  }
  return null;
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
}: StudySectionProps) {
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<'Все' | DifficultyLevel>('Все');
  const [showAddForm, setShowAddForm] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newLevel, setNewLevel] = useState<DifficultyLevel>('С нуля');
  const [newCategory, setNewCategory] = useState<StudyCategoryId>('networks');
  const [formError, setFormError] = useState('');

  const [ghCache, setGhCache] = useState<GitHubCachePayload | null>(loadGitHubCache);
  const [ghLoading, setGhLoading] = useState(false);
  const [ghError, setGhError] = useState('');

  const allSources = useMemo<SourceItem[]>(
    () => [...customResources.map(toSourceItem), ...SOURCES_CATALOG],
    [customResources]
  );

  const githubRepos = useMemo(
    () =>
      allSources
        .filter((s) => Boolean(s.githubRepo))
        .map((s) => s.githubRepo as string),
    [allSources]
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
      })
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
        'Лимит запросов GitHub API временно исчерпан. Показаны сохранённые данные из 24-часового кеша.'
      );
    } else if (successCount === 0) {
      setGhError(
        'Не удалось подключиться к GitHub API (проверьте сеть). Показан встроенный каталог.'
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

  const activeCategoryMeta = useMemo(
    () => STUDY_CATEGORIES.find((c) => c.id === activeTab),
    [activeTab]
  );

  const sectionReadyLessons = useMemo<ReadyLessonItem[]>(() => {
    if (!isLessonSection(activeTab)) return [];
    return READY_LESSONS.filter((l) => l.section === activeTab).sort(
      (a, b) => a.order - b.order
    );
  }, [activeTab]);

  const filteredReadyLessons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sectionReadyLessons.filter((lesson) => {
      if (levelFilter !== 'Все' && lesson.level !== levelFilter) return false;
      if (!q) return true;
      return (
        lesson.title.toLowerCase().includes(q) ||
        lesson.summary.toLowerCase().includes(q) ||
        lesson.tags.some((t) => t.toLowerCase().includes(q)) ||
        String(lesson.order).padStart(2, '0').includes(q)
      );
    });
  }, [levelFilter, search, sectionReadyLessons]);

  const activeLessonIndex = useMemo(() => {
    if (!openLessonId) return -1;
    return sectionReadyLessons.findIndex((l) => l.id === openLessonId);
  }, [openLessonId, sectionReadyLessons]);

  const activeLesson =
    activeLessonIndex >= 0 ? sectionReadyLessons[activeLessonIndex] : null;
  const prevLesson =
    activeLessonIndex > 0 ? sectionReadyLessons[activeLessonIndex - 1] : null;
  const nextLesson =
    activeLessonIndex >= 0 && activeLessonIndex < sectionReadyLessons.length - 1
      ? sectionReadyLessons[activeLessonIndex + 1]
      : null;

  const visibleSources = useMemo<SourceItem[]>(() => {
    return fuzzySearchSources(allSources, search, activeTab, levelFilter);
  }, [activeTab, allSources, levelFilter, search]);

  const handleSubmitNew = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    const url = newUrl.trim();
    if (!title || !url) {
      setFormError('Заполните название и ссылку.');
      return;
    }
    let normalizedUrl = url;
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`;
    }
    let hostname = normalizedUrl;
    let githubRepo: string | undefined;
    try {
      const parsed = new URL(normalizedUrl);
      hostname = parsed.hostname.replace(/^www\./, '');
      if (hostname === 'github.com') {
        const segs = parsed.pathname.split('/').filter(Boolean);
        if (segs.length >= 2) {
          githubRepo = `${segs[0]}/${segs[1]}`;
        }
      }
    } catch {
      setFormError('Введите корректный URL-адрес.');
      return;
    }

    onAddCustomResource({
      id: `custom-${Date.now()}`,
      category: newCategory,
      title,
      url: normalizedUrl,
      domain: hostname,
      description: newDesc.trim() || 'Добавлено вручную в ваш учебный каталог.',
      level: newLevel,
      access: 'Бесплатно',
      tags: ['Свой ресурс'],
      githubRepo,
    });

    setNewTitle('');
    setNewUrl('');
    setNewDesc('');
    setFormError('');
    setShowAddForm(false);
    onChangeTab(newCategory);
  };

  const completedTotalLessons = READY_LESSONS.filter((l) =>
    completedIds.includes(l.id)
  ).length;
  const totalOverallPercent = Math.round(
    (completedTotalLessons / Math.max(1, READY_LESSONS.length)) * 100
  );
  const sectionDoneCount = sectionReadyLessons.filter((l) =>
    completedIds.includes(l.id)
  ).length;
  const sectionPercent =
    sectionReadyLessons.length > 0
      ? Math.round((sectionDoneCount / sectionReadyLessons.length) * 100)
      : 0;

  const navTabItems = useMemo(() => {
    return STUDY_CATEGORIES.map((cat) => ({
      id: cat.id as StudyTabId,
      label: cat.shortTitle,
      count:
        cat.id === 'github'
          ? allSources.filter((r) => r.category === 'github').length
          : READY_LESSONS.filter((l) => l.section === cat.id).length,
    }));
  }, [allSources]);

  return (
    <div className="space-y-8">
      {/* Premium Header with Overall Progress Ring */}
      <ObsidianPanel padding="lg" className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-5 min-w-0">
          <CircularProgressRing percent={totalOverallPercent} size={82} strokeWidth={6} />
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-mono font-medium text-flame-700 dark:text-flame-400 tabular-nums">
              {completedTotalLessons} / {READY_LESSONS.length} уроков пройдено
            </p>
            <FlightTitle className="font-display text-2xl sm:text-3xl font-extrabold text-warm-900 dark:text-white text-balance">Учеба и практика</FlightTitle>
            <p className="text-xs sm:text-sm text-warm-600 dark:text-warm-400 max-w-[62ch]">
              Пять практических направлений по 30 уроков, живой каталог GitHub-проектов и
              встроенный симулятор локальной сети.
            </p>
          </div>
        </div>

        {!activeLesson && (
          <button
            type="button"
            onClick={() => {
              setNewCategory(activeTab);
              setShowAddForm((prev) => !prev);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border border-warm-300 dark:border-white/[0.12] bg-white/80 dark:bg-white/[0.04] text-warm-800 dark:text-warm-100 hover:border-flame-500/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{showAddForm ? 'Скрыть форму' : 'Добавить источник'}</span>
          </button>
        )}
      </ObsidianPanel>

      {/* Add Custom Resource Form */}
      {showAddForm && (
        <ObsidianPanel padding="md">
          <form onSubmit={handleSubmitNew} className="space-y-4">
            <div className="font-display text-sm font-bold text-warm-900 dark:text-warm-100">
              Добавить свой справочник или GitHub-репозиторий
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Название"
                className="px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
              />
              <input
                type="text"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="URL (https://...)"
                className="px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as StudyCategoryId)}
                className="px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
              >
                {STUDY_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.shortTitle}
                  </option>
                ))}
              </select>
              <select
                value={newLevel}
                onChange={(e) => setNewLevel(e.target.value as DifficultyLevel)}
                className="px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
              >
                <option value="С нуля">С нуля</option>
                <option value="Средний">Средний</option>
                <option value="Продвинутый">Продвинутый</option>
              </select>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Короткое описание…"
                className="flex-1 px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
              />
              <button
                type="submit"
                className="px-5 py-2.5 text-sm font-semibold text-white bg-flame-600 hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] rounded-xl cursor-pointer whitespace-nowrap"
              >
                Сохранить
              </button>
            </div>
            {formError && <p className="text-xs text-rose-500">{formError}</p>}
          </form>
        </ObsidianPanel>
      )}

      {/* Glowing Segmented Tabs */}
      <SegmentedTabs
        items={navTabItems}
        activeId={activeTab}
        onChange={onChangeTab}
        ariaLabel="Разделы обучения"
      />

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
              {activeCategoryMeta?.shortTitle} → Урок{' '}
              {String(activeLesson.order).padStart(2, '0')} /{' '}
              {String(sectionReadyLessons.length).padStart(2, '0')}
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

          <ObsidianPanel padding="sm" className="space-y-1">
            <h2 className="font-display font-bold">Цель урока</h2>
            <p className="text-sm text-warm-700 dark:text-warm-300">{activeLesson.objective ?? activeLesson.summary}</p>
          </ObsidianPanel>

          {renderLessonComponent(
            activeLesson.id,
            completedIds.includes(activeLesson.id),
            () => onToggleCompleted(activeLesson.id)
          )}

          <LessonVideoBlock lessonId={activeLesson.id} lessonTitle={activeLesson.title} />

          {/* Bottom Lesson Nav Footer */}
          <ObsidianPanel padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onCloseLesson}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-warm-200 dark:border-white/[0.1] text-warm-700 dark:text-warm-200 hover:bg-warm-100 dark:hover:bg-white/[0.05] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>К списку «{activeCategoryMeta?.shortTitle}»</span>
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
          {/* Section Title & GitHub Sync */}
          <div className="space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-display text-2xl font-bold text-warm-900 dark:text-white">
                  {activeCategoryMeta?.title}
                </h2>
                <p className="text-sm text-warm-600 dark:text-warm-400 max-w-[70ch]">
                  {activeCategoryMeta?.subtitle}
                </p>
              </div>

              {activeTab === 'github' && (
                <div className="flex flex-wrap items-center gap-3 shrink-0">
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
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-flame-600 hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] dark:hover:bg-flame-300 rounded-xl shadow-[0_0_22px_-6px_color-mix(in_srgb,var(--ng-accent)_55%,transparent)] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${ghLoading ? 'animate-spin' : ''}`} />
                    <span>{ghLoading ? 'Синхронизация…' : 'Синхронизировать с GitHub'}</span>
                  </button>
                </div>
              )}
            </div>

            {activeCategoryMeta?.safetyNote && (
              <SecurityAlertBanner title="Правило безопасности лаборатории" tone="amber">
                {activeCategoryMeta.safetyNote}
              </SecurityAlertBanner>
            )}

            {activeTab === 'github' && ghError && (
              <SecurityAlertBanner tone="cyan">{ghError}</SecurityAlertBanner>
            )}
          </div>

          {/* Interactive Roadmap Lesson List */}
          {isLessonSection(activeTab) && (
            <section className="space-y-5">
              {/* Section Progress Bar */}
              <ObsidianPanel padding="md" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-warm-900 dark:text-warm-100 inline-flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-flame-600 dark:text-flame-400" />
                    <span>Прогресс раздела</span>
                  </span>
                  <span className="text-warm-600 dark:text-warm-400 tabular-nums font-mono">
                    {sectionDoneCount} / {sectionReadyLessons.length} ({sectionPercent}%)
                  </span>
                </div>
                <div className="ng-charge" data-full={sectionPercent === 100} role="progressbar" aria-label="Прогресс раздела" aria-valuenow={sectionPercent}>
                  <div style={{ transform: `scaleX(${sectionPercent / 100})` }} />
                </div>
              </ObsidianPanel>

              {/* Roadmap List */}
              {filteredReadyLessons.length > 0 ? (
                <div className="relative pl-6 sm:pl-8 space-y-3">
                  {/* Connecting vertical line */}
                  <span
                    aria-hidden="true"
                    className="absolute left-[11px] sm:left-[15px] top-4 bottom-4 w-px bg-gradient-to-b from-flame-500/40 via-warm-300 dark:via-white/[0.1] to-emerald-500/40"
                  />

                  {filteredReadyLessons.map((lesson) => {
                    const done = completedIds.includes(lesson.id);
                    return (
                      <div key={lesson.id} className="relative">
                        {/* Timeline node dot */}
                        <span
                          aria-hidden="true"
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
                            href={portalHref({ section: 'study', tab: lesson.section, lessonId: lesson.id })}
                            onClick={(event) => {
                              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
                              event.preventDefault();
                              onOpenLesson(lesson.id);
                            }}
                            className="flex-1 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer min-w-0"
                          >
                            <div className="min-w-0 space-y-1">
                              <h3 className="font-display text-sm sm:text-base font-bold text-warm-900 dark:text-warm-100">
                                {lesson.title}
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

                            <span className="text-xs font-semibold text-flame-700 dark:text-flame-400 whitespace-nowrap shrink-0 inline-flex items-center gap-1">
                              <span>Открыть</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </span>
                          </a>

                          <button
                            type="button"
                            aria-label={
                              done ? 'Снять отметку о прохождении' : 'Отметить пройденным'
                            }
                            onClick={() => onToggleCompleted(lesson.id)}
                            className="self-center p-2 rounded-xl hover:bg-warm-100 dark:hover:bg-white/[0.06] cursor-pointer shrink-0"
                          >
                            {done ? (
                              <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                            ) : (
                              <Circle className="w-5 h-5 text-warm-400 dark:text-warm-600" />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <ObsidianPanel padding="md" className="text-center text-xs text-warm-500 dark:text-warm-400">
                  По текущему фильтру уроки не найдены.
                </ObsidianPanel>
              )}
            </section>
          )}

          {/* Sources Block OR GitHub Cards Only */}
          <section className="space-y-4">
            {isLessonSection(activeTab) && (
              <div className="pt-6 border-t border-warm-200/80 dark:border-white/[0.07] flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
                    Источники и справочники
                  </h3>
                  <p className="text-xs text-warm-500 dark:text-warm-400 mt-0.5">
                    Проверенная документация и площадки для практики по разделу «
                    {activeCategoryMeta?.shortTitle}».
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
        </div>
      )}
    </div>
  );
}
