import { usePortalRoute, type PortalRoute } from './navigation/portalRoute';
import { PortalMotion, usePortalMotion } from './components/PortalMotion';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import { CodeDrawer } from './components/CodeDrawer';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Sidebar, type NavSection } from './components/Sidebar';
import { OverviewSection } from './components/OverviewSection';
import type { StudyTabId } from './components/StudySection';
import { READY_LESSONS } from './data/curriculumRegistry';
import {
  CLOUDFLARE_STEPS,
  INTERVIEW_QUESTIONS,
  LINUX_SETUP_STEPS,
  ROADMAP_ITEMS,
} from './data/learningContent';
import type { PracticeTabId } from './components/PracticeSection';
import { STUDY_CATEGORIES, type StudyResource } from './data/studyResources';
import { FloatingNotes } from './features/notes/FloatingNotes';
import { GENERAL_NOTE, ensureHealthFolders, saveHealthNote, type NoteIdentity } from './features/notes/notesStore';
import { useNoteDraft } from './features/notes/useNoteDraft';
import { downloadProjectZip } from './utils/zipExporter';
import {
  loadProfileData,
  recordDailyActivity,
  saveProfileData,
  type ProfileData,
} from './components/profile/profileStorage';
import {
  getTodayLog,
  loadHealthState,
  saveHealthState,
  type HealthState,
} from './components/health/healthStorage';
import { useSettings } from './context/SettingsContext';
import { todayIsoDate } from './components/profile/profileStorage';
import { logActivity } from './services/dailyTrackerService';
import { STORAGE_QUOTA_EVENT, safeSetLocalStorage } from './services/storageQuotaGuard';
import {
  getProactiveRangeMs,
  isWithinQuietHours,
  loadAgentConfig,
  saveAgentConfig,
  type AgentConfig,
  type AgentMood,
} from './agent/agentConfig';
import { buildLocalProactiveTip, type ProactiveTip } from './agent/agentService';
import {
  executeAgentAction,
  type AgentActionHandlers,
} from './agent/siteActions';
import {
  cleanupLegacyVoiceCaches,
  installAutoplayUnlockListeners,
  playReactionClip,
  speakText,
  unlockAudioAndSpeech,
} from './agent/speechService';
import { resolveCloudVoiceIdForPreset } from './agent/agentConfig';
import { AgentOverlay } from './components/agent/AgentOverlay';

const KnowledgeBase = lazy(() => import('./features/notes/KnowledgeBase'));
const LazyStudySection = lazy(() => import('./components/StudySection').then((m) => ({ default: m.StudySection })));
const LazyPracticeSection = lazy(() => import('./components/PracticeSection').then((m) => ({ default: m.PracticeSection })));
const LazyDailyMonitoringSection = lazy(() => import('./components/daily/DailyMonitoringSection').then((m) => ({ default: m.DailyMonitoringSection })));
const LazyProfileSection = lazy(() => import('./components/profile/ProfileSection').then((m) => ({ default: m.ProfileSection })));
const LazyGoalsSection = lazy(() => import('./components/goals/GoalsSection').then((m) => ({ default: m.GoalsSection })));
const LazySettingsSection = lazy(() => import('./components/settings/SettingsSection').then((m) => ({ default: m.SettingsSection })));
const LazyHealthSection = lazy(() => import('./components/health/HealthSection').then((m) => ({ default: m.HealthSection })));
const LazySetupAndRoadmapSection = lazy(() => import('./components/SetupAndRoadmapSection').then((m) => ({ default: m.SetupAndRoadmapSection })));
const LazyInterviewSection = lazy(() => import('./components/InterviewSection').then((m) => ({ default: m.InterviewSection })));

const STORAGE_KEY = 'netguard_academy_state_v2';

interface SavedState {
  masteredIds: number[];
  checkedIds: string[];
  studyDoneIds: string[];
  customResources: StudyResource[];
  notes: string;
  darkMode: boolean;
}

const DEFAULT_STATE: SavedState = {
  masteredIds: [],
  checkedIds: [],
  studyDoneIds: [],
  customResources: [],
  notes: '',
  darkMode: false,
};

function loadInitialState(): SavedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<SavedState>;
    return {
      masteredIds: Array.isArray(parsed.masteredIds) ? parsed.masteredIds : [],
      checkedIds: Array.isArray(parsed.checkedIds) ? parsed.checkedIds : [],
      studyDoneIds: Array.isArray(parsed.studyDoneIds) ? parsed.studyDoneIds : [],
      customResources: Array.isArray(parsed.customResources) ? parsed.customResources : [],
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
      darkMode: typeof parsed.darkMode === 'boolean' ? parsed.darkMode : false,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

export default function App() {
  const { route, navigate } = usePortalRoute();
  const section = route.section;
  const motion = usePortalMotion(section);
  const {
    theme,
    setTheme,
    soundEnabled,
    setSoundEnabled,
    showNoteBall,
    playSound,
    setAnimationsLevel,
  } = useSettings();
  const [lastStudyTab, setLastStudyTab] = useState<StudyTabId>('networks');
  const [practiceTab, setPracticeTab] = useState<PracticeTabId>('packet-tracer');
  const [codeDrawerOpen, setCodeDrawerOpen] = useState(false);
  const [state, setState] = useState<SavedState>(loadInitialState);
  const [profile, setProfile] = useState<ProfileData>(loadProfileData);
  const [healthState, setHealthState] = useState<HealthState>(loadHealthState);
  const healthStateRef = useRef<HealthState>(healthState);
  healthStateRef.current = healthState;
  const [zipBusy, setZipBusy] = useState(false);
  const [focusNotesSearch, setFocusNotesSearch] = useState(false);
  const [quotaWarning, setQuotaWarning] = useState<string | null>(null);

  // AI Companion state
  const [agentConfig, setAgentConfig] = useState<AgentConfig>(loadAgentConfig);
  const [agentOpen, setAgentOpen] = useState(false);
  const [autoListenTrigger, setAutoListenTrigger] = useState(0);
  const [agentMood, setAgentMood] = useState<AgentMood>('idle');
  const [proactiveTip, setProactiveTip] = useState<ProactiveTip | null>(null);

  const handleUpdateAgentConfig = useCallback((updater: (prev: AgentConfig) => AgentConfig) => {
    setAgentConfig((prev) => {
      const next = updater(prev);
      saveAgentConfig(next);
      return next;
    });
  }, []);

  useEffect(() => {
    cleanupLegacyVoiceCaches();
    installAutoplayUnlockListeners();
    void ensureHealthFolders().catch(() => {
      // IndexedDB may be unavailable in restricted contexts.
    });
    const onQuota = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      setQuotaWarning(
        detail?.message ||
          'Память браузера (localStorage) почти заполнена. Заархивируйте старые дни или скачайте ZIP-бэкап в Настройках.',
      );
    };
    window.addEventListener(STORAGE_QUOTA_EVENT, onQuota);
    return () => window.removeEventListener(STORAGE_QUOTA_EVENT, onQuota);
  }, []);

  const triggerProactiveTip = useCallback(() => {
    const tip = buildLocalProactiveTip(agentConfig, healthStateRef.current);
    setProactiveTip(tip);
    setAgentMood(tip.mood);
    if (agentConfig.proactiveSpeak && !agentConfig.ttsMuted) {
      if (agentConfig.reactionClipsEnabled) {
        void playReactionClip(agentConfig.preset, 'tip', agentConfig.voiceVolume);
      }
      void speakText({
        text: tip.text,
        gender: agentConfig.voiceGender,
        voiceCharacter: agentConfig.voiceCharacter,
        voicePriority: agentConfig.voicePriority,
        femaleEdgeVoice: agentConfig.femaleEdgeVoice,
        femaleGeminiVoice: agentConfig.femaleGeminiVoice,
        geminiVoice: agentConfig.geminiVoice,
        geminiFallbackToEdge: agentConfig.geminiFallbackToEdge,
        warmDeEsser: agentConfig.warmDeEsser,
        hdOnlyVoices: agentConfig.hdOnlyVoices,
        preset: agentConfig.preset,
        voiceUri: agentConfig.voiceUri,
        pitch: agentConfig.voicePitch,
        rate: agentConfig.voiceRate,
        volume: agentConfig.voiceVolume,
        provider: agentConfig.voiceProvider,
        cloudVoiceId: resolveCloudVoiceIdForPreset(agentConfig, agentConfig.preset),
      });
    }
  }, [agentConfig]);

  // Proactive Companion Engine
  useEffect(() => {
    if (!agentConfig.proactiveEnabled || agentConfig.displayMode === 'off') return;
    if (agentConfig.mutedTodayDate === todayIsoDate()) return;
    if (agentOpen) return;

    let timerId: number | null = null;
    const scheduleNext = () => {
      const [minMs, maxMs] = getProactiveRangeMs(agentConfig.proactiveFrequency);
      const delay = minMs + Math.random() * Math.max(0, maxMs - minMs);
      timerId = window.setTimeout(() => {
        if (
          document.visibilityState === 'visible' &&
          !isWithinQuietHours(agentConfig) &&
          agentConfig.mutedTodayDate !== todayIsoDate()
        ) {
          triggerProactiveTip();
        }
        scheduleNext();
      }, delay);
    };

    scheduleNext();
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [agentConfig, agentOpen, triggerProactiveTip]);

  // Global Alt+Space shortcut to toggle AI Companion
  useEffect(() => {
    if (codeDrawerOpen || motion.intro) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
      if (event.code !== 'Space') return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (!agentOpen && document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setAgentOpen((prev) => !prev);
      setProactiveTip(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [agentOpen, codeDrawerOpen, motion.intro]);

  const handleUpdateHealthState = (updater: (prev: HealthState) => HealthState) => {
    setHealthState((prev) => {
      const next = updater(prev);
      saveHealthState(next);
      return next;
    });
  };

  const handleSaveHealthNote = async (
    folderId: 'health:audits' | 'health:measurements' | 'health:protocols',
    title: string,
    body: string,
  ) => {
    const noteId = await saveHealthNote(folderId, title, body);
    logActivity('notes', `Заметка: ${title}`, 'Сохранено в раздел Здоровье/', 25, { noteId });
    setProfile((prev) => recordDailyActivity(prev, 'notes', title));
  };

  const handleQuickAddWater = (ml: number) => {
    const key = todayIsoDate();
    handleUpdateHealthState((prev) => {
      const current = getTodayLog(prev, key);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [key]: { ...current, waterMl: Math.min(8000, current.waterMl + ml) },
        },
      };
    });
    logActivity('hydration', `Вода: +${ml} мл`, 'Быстрый чекин из Мониторинга дня', 10);
    setProfile((prev) => recordDailyActivity(prev, 'checks', `Вода: +${ml} мл`));
  };

  const handleQuickRecordWeight = (weightKg: number) => {
    const key = todayIsoDate();
    handleUpdateHealthState((prev) => {
      const filtered = prev.weightHistory.filter((item) => item.date !== key);
      return {
        ...prev,
        passport: { ...prev.passport, currentWeightKg: weightKg },
        weightHistory: [
          ...filtered,
          { id: crypto.randomUUID(), date: key, weightKg },
        ].sort((a, b) => b.date.localeCompare(a.date)),
      };
    });
    logActivity('health', `Замер веса: ${weightKg} кг`, 'Обновлено в паспорте тела', 15);
    setProfile((prev) => recordDailyActivity(prev, 'checks', `Вес: ${weightKg} кг`));
  };

  const handleQuickSaveNote = async (text: string) => {
    const stamp = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const title = `Мысль ${todayIsoDate()} ${stamp}`;
    const body = `# ${title}\n\n${text}\n\nТеги: #daily #thought`;
    const noteId = await saveHealthNote('health:protocols', title, body);
    logActivity('notes', `Быстрая мысль: ${text.slice(0, 60)}`, 'Добавлено из Мониторинга дня', 25, { noteId });
    setProfile((prev) => recordDailyActivity(prev, 'notes', title));
  };

  const handleLogSolvedTask = (title: string) => {
    logActivity('practice', title, 'Отмечено через быстрый чекин дня', 40);
    setProfile((prev) => recordDailyActivity(prev, 'checks', title));
  };

  const activeLesson = route.section === 'study'
    ? READY_LESSONS.find((item) => item.id === route.lessonId && item.section === route.tab)
    : undefined;
  const lessonIdentity = useMemo<NoteIdentity | undefined>(() => {
    if (!activeLesson) return;
    const category = STUDY_CATEGORIES.find(({ id }) => id === activeLesson.section);
    return {
      id: `lesson:${activeLesson.id}`,
      title: `${category?.shortTitle ?? activeLesson.section} / Урок ${activeLesson.order}`,
      lessonId: activeLesson.id,
      section: activeLesson.section,
    };
  }, [activeLesson]);
  const generalDraft = useNoteDraft(GENERAL_NOTE, state.notes);
  const lessonDraft = useNoteDraft(lessonIdentity);


  const totalChecklistSteps =
    LINUX_SETUP_STEPS.length + CLOUDFLARE_STEPS.length + ROADMAP_ITEMS.length;
  const totalLessonsCount = READY_LESSONS.length;
  const doneLessonsCount = READY_LESSONS.filter((l) =>
    state.studyDoneIds.includes(l.id)
  ).length;

  useEffect(() => {
    const root = document.documentElement;
    if (state.darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    safeSetLocalStorage(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const goTo = (destination: PortalRoute) => {
    const switchingSection = destination.section !== route.section;
    const vtDoc = document as Document & {
      startViewTransition?: (callback: () => void) => { finished: Promise<void> };
    };
    if (switchingSection && !motion.stopped && typeof vtDoc.startViewTransition === 'function') {
      vtDoc.startViewTransition(() => {
        flushSync(() => {
          navigate(destination);
        });
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
      return;
    }
    navigate(destination);
    window.scrollTo({ top: 0, behavior: motion.stopped ? 'instant' : 'smooth' });
  };

  useEffect(() => {
    if (section === 'notes' || codeDrawerOpen || motion.intro) return;
    const openSearch = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing ||
        (event.code !== 'KeyK' && event.key.toLowerCase() !== 'k') || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      navigate({ section: 'notes' });
      window.scrollTo({ top: 0, behavior: 'instant' });
      setFocusNotesSearch(true);
    };
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, [codeDrawerOpen, motion.intro, navigate, section]);

  const handleNavigate = (next: NavSection) => {
    playSound('click');
    if (next === 'study' && route.section === 'study') return;
    goTo(next === 'study' ? { section: 'study', tab: lastStudyTab } : { section: next });
  };

  const handleOpenStudyTab = (tab: StudyTabId) => {
    setLastStudyTab(tab);
    goTo({ section: 'study', tab });
  };

  const handleOpenPracticeTab = (tab: PracticeTabId) => {
    setPracticeTab(tab);
    goTo({ section: 'practice' });
  };

  const agentActionHandlers = useMemo<AgentActionHandlers>(() => ({
    navigate: (destination) => {
      goTo(destination);
    },
    getHealthState: () => healthStateRef.current,
    updateHealthState: handleUpdateHealthState,
    setTheme,
    setSoundEnabled,
    setDarkMode: (dark) => {
      setState((prev) => ({ ...prev, darkMode: dark }));
    },
    onLogActivity: (label) => {
      const isWater = label.toLowerCase().includes('вода');
      logActivity(
        isWater ? 'hydration' : 'health',
        label,
        'AI-Компаньон NetGuard',
        isWater ? 10 : 20,
      );
      setProfile((prev) => recordDailyActivity(prev, 'checks', label));
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [setTheme, setSoundEnabled]);

  const handleOpenAgentSettings = useCallback(() => {
    setAgentOpen(false);
    navigate({ section: 'settings', tab: 'ai' });
  }, [navigate]);

  const handleExecuteProactiveTip = useCallback(async (tip: ProactiveTip) => {
    setProactiveTip(null);
    if (!tip.suggestedAction) {
      setAgentOpen(true);
      return;
    }
    try {
      await executeAgentAction(tip.suggestedAction, agentActionHandlers);
      playSound('success');
      setAgentMood('happy');
    } catch {
      playSound('alert');
    }
  }, [agentActionHandlers, playSound]);

  useEffect(() => {
    if (route.section === 'study') setLastStudyTab(route.tab);
    document.title = activeLesson ? `${activeLesson.title} · NetGuard` : 'NetGuard Academy — Учебный портал и Python-монитор сети';
  }, [activeLesson, route]);

  const handleUpdateProfile = (patch: Partial<ProfileData>) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      saveProfileData(next);
      return next;
    });
  };

  useEffect(() => {
    if (section === 'practice') {
      logActivity('practice', 'Открыт практикум / симулятор сети', 'Переход в интерактивный полигон NetGuard', 20);
      setProfile((prev) => {
        if (prev.simulatorRuns > 0) return prev;
        const next = { ...prev, simulatorRuns: 1 };
        saveProfileData(next);
        return next;
      });
    }
  }, [section]);

  const handleToggleMastered = (id: number) => {
    const adding = !state.masteredIds.includes(id);
    if (adding) {
      const q = INTERVIEW_QUESTIONS.find((item) => item.id === id);
      const label = q ? q.question.slice(0, 64) : `Вопрос #${id}`;
      logActivity('interview', `Разобран вопрос: ${label}`, 'Собеседование NetGuard', 45);
      setProfile((prev) => recordDailyActivity(prev, 'interviews', q ? q.question.slice(0, 48) : undefined));
    }
    setState((prev) => ({
      ...prev,
      masteredIds: prev.masteredIds.includes(id)
        ? prev.masteredIds.filter((x) => x !== id)
        : [...prev.masteredIds, id],
    }));
  };

  const handleToggleCheck = (id: string) => {
    const adding = !state.checkedIds.includes(id);
    if (adding) {
      logActivity('setup', 'Закрыт шаг установки / роадмапа', `Идентификатор шага: ${id}`, 30);
      setProfile((prev) => recordDailyActivity(prev, 'checks'));
    }
    setState((prev) => ({
      ...prev,
      checkedIds: prev.checkedIds.includes(id)
        ? prev.checkedIds.filter((x) => x !== id)
        : [...prev.checkedIds, id],
    }));
  };

  const handleToggleStudyDone = (id: string) => {
    const adding = !state.studyDoneIds.includes(id);
    if (adding) {
      playSound('success');
      const lesson = READY_LESSONS.find((item) => item.id === id);
      logActivity(
        'study',
        lesson ? `Завершён урок: ${lesson.title}` : 'Завершён урок',
        lesson ? `Раздел: ${lesson.section} · Урок ${lesson.order}` : '',
        100,
      );
      setProfile((prev) => recordDailyActivity(prev, 'lessons', lesson?.title));
    }
    setState((prev) => ({
      ...prev,
      studyDoneIds: prev.studyDoneIds.includes(id)
        ? prev.studyDoneIds.filter((x) => x !== id)
        : [...prev.studyDoneIds, id],
    }));
  };

  const handleAddCustomResource = (item: StudyResource) => {
    setState((prev) => ({
      ...prev,
      customResources: [item, ...prev.customResources],
    }));
  };

  const handleRemoveCustomResource = (id: string) => {
    setState((prev) => ({
      ...prev,
      customResources: prev.customResources.filter((r) => r.id !== id),
      studyDoneIds: prev.studyDoneIds.filter((x) => x !== id),
    }));
  };

  const handleCleanDeletedStudyIds = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const removed = new Set(ids);
    setState((prev) => ({
      ...prev,
      studyDoneIds: prev.studyDoneIds.filter((x) => !removed.has(x)),
    }));
  }, []);

  const toggleTheme = () => setState((prev) => ({ ...prev, darkMode: !prev.darkMode }));

  const handleResetProgress = () => {
    if (generalDraft.body) generalDraft.change('');
    setState((prev) => ({
      ...prev,
      masteredIds: [],
      checkedIds: [],
      studyDoneIds: [],
    }));
  };

  const handleDownloadZip = async () => {
    if (zipBusy) return;
    setZipBusy(true);
    try {
      await downloadProjectZip();
    } finally {
      setZipBusy(false);
    }
  };

  return (
    <PortalMotion.Provider value={motion.stopped}>
    <div data-motion={motion.stopped ? "off" : "on"} onClickCapture={motion.burst} onPointerMove={motion.moveCard} onPointerLeave={motion.clearCard} className="ng-portal cyber-canvas text-warm-900 dark:text-warm-100 transition-colors duration-200">
      <a href="#netguard-main" className="ng-skip-link">Перейти к содержимому</a>
      <Sidebar
        activeSection={section}
        onNavigate={handleNavigate}
        onOpenCode={() => setCodeDrawerOpen(true)}
        darkMode={state.darkMode}
        onToggleTheme={toggleTheme}
        motionDisabled={motion.stopped}
        reducedMotion={motion.reduced}
        onToggleMotion={() => {
          const nextOff = !motion.disabled;
          motion.setOff(nextOff);
          setAnimationsLevel(nextOff ? 'performance' : 'max');
          playSound('click');
        }}
      />
      <div className="ng-portal-content">


      {motion.intro && (
        <button type="button" className="ng-intro" onClick={motion.closeIntro} aria-label="Пропустить заставку NetGuard">
          <span>NetGuard</span>
        </button>
      )}
      <div key={section} className="ng-section-slash" aria-hidden="true" />
      <main id="netguard-main" tabIndex={-1} ref={motion.mainRef} className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 pt-4 sm:pt-8 lg:pt-10 pb-24 lg:pb-14">
        {quotaWarning && (
          <div
            role="alert"
            className="mb-5 flex items-start justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/12 px-4 py-3 text-xs text-rose-900 dark:text-rose-100"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle size={16} className="text-rose-500 dark:text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">{quotaWarning}</p>
                <button
                  type="button"
                  onClick={() => goTo({ section: 'settings', tab: 'backup' })}
                  className="underline font-semibold hover:opacity-80 cursor-pointer"
                >
                  Открыть «Данные &amp; Бэкап»
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setQuotaWarning(null)}
              aria-label="Скрыть предупреждение"
              className="p-1 rounded-lg hover:bg-rose-500/20 cursor-pointer shrink-0"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        )}
        <Suspense fallback={<div role="status" className="py-10 text-center text-xs text-warm-500 dark:text-amber-200/60">Загрузка раздела…</div>}>
        {section === 'overview' && (
          <OverviewSection
            onNavigate={handleNavigate}
            onOpenStudyTab={handleOpenStudyTab}
            onOpenLesson={(tab, lessonId) => goTo({ section: 'study', tab, lessonId })}
            onOpenPracticeTab={handleOpenPracticeTab}
            onOpenCode={() => setCodeDrawerOpen(true)}
            studyDoneIds={state.studyDoneIds}
            profile={profile}
            masteredCount={state.masteredIds.length}
            totalQuestions={INTERVIEW_QUESTIONS.length}
            checkedStepsCount={state.checkedIds.length}
            totalChecklistSteps={totalChecklistSteps}
            studyDoneCount={doneLessonsCount}
            totalStudyCount={totalLessonsCount}
            darkMode={state.darkMode}
            onToggleTheme={toggleTheme}
            onResetProgress={handleResetProgress}
          />
        )}

        {section === 'daily' && (
          <LazyDailyMonitoringSection
            profile={profile}
            healthState={healthState}
            onUpdateHealthState={handleUpdateHealthState}
            onSaveHealthNote={handleSaveHealthNote}
            onAddWater={handleQuickAddWater}
            onRecordWeight={handleQuickRecordWeight}
            onSaveQuickNote={handleQuickSaveNote}
            onLogSolvedTask={handleLogSolvedTask}
            onGoalCompleted={(title) => {
              logActivity('goals', `Выполнена цель: ${title}`, 'Закрыто из Мониторинга дня', 75);
              setProfile((prev) => recordDailyActivity(prev, 'checks', `Цель: ${title}`));
            }}
            onOpenSection={(target) => {
              if (target === 'study') handleOpenStudyTab(lastStudyTab);
              else goTo({ section: target });
            }}
            onOpenNote={(noteId) => goTo({ section: 'notes', noteId })}
          />
        )}

        {section === 'study' && (
          <LazyStudySection
            activeTab={route.tab}
            openLessonId={route.lessonId ?? null}
            onChangeTab={handleOpenStudyTab}
            onOpenLesson={(lessonId) => goTo({ section: 'study', tab: route.tab, lessonId })}
            onCloseLesson={() => handleOpenStudyTab(route.tab)}
            completedIds={state.studyDoneIds}
            onToggleCompleted={handleToggleStudyDone}
            customResources={state.customResources}
            onAddCustomResource={handleAddCustomResource}
            onRemoveCustomResource={handleRemoveCustomResource}
            onCleanDeletedStudyIds={handleCleanDeletedStudyIds}
          />
        )}

        {section === 'practice' && (
          <LazyPracticeSection
            activeTab={practiceTab}
            onChangeTab={setPracticeTab}
          />
        )}

        {section === 'notes' && (
          <Suspense fallback={<p role="status">Загрузка заметок…</p>}>
            <KnowledgeBase
              noteId={route.noteId}
              completedLessonIds={state.studyDoneIds}
              focusSearch={focusNotesSearch}
              onSearchFocused={() => setFocusNotesSearch(false)}
              onOpen={(noteId) => goTo({ section: 'notes', noteId })}
              onOpenLesson={(tab, lessonId) => goTo({ section: 'study', tab, lessonId })}
            />
          </Suspense>
        )}

        {section === 'profile' && (
          <LazyProfileSection
            profile={profile}
            healthState={healthState}
            onUpdateProfile={handleUpdateProfile}
            studyDoneIds={state.studyDoneIds}
            masteredIds={state.masteredIds}
            checkedIds={state.checkedIds}
            totalChecklistSteps={totalChecklistSteps}
          />
        )}

        {section === 'goals' && (
          <LazyGoalsSection
            healthState={healthState}
            studyDoneCount={doneLessonsCount}
            onGoalCompleted={(title) => {
              playSound('success');
              logActivity('goals', `Выполнена цель: ${title}`, 'График и Цели', 75);
              setProfile((prev) => recordDailyActivity(prev, 'checks', `Цель: ${title}`));
            }}
          />
        )}

        {section === 'settings' && (
          <LazySettingsSection
            activeTab={route.section === 'settings' ? route.tab : undefined}
            onChangeTab={(tab) => navigate({ section: 'settings', tab })}
            reducedMotion={motion.reduced}
            onSyncMotionOff={motion.setOff}
            totalLessonsCount={totalLessonsCount}
            doneLessonsCount={doneLessonsCount}
            onDataRestored={() => window.location.reload()}
            agentConfig={agentConfig}
            onUpdateAgentConfig={handleUpdateAgentConfig}
            onOpenAgent={() => {
              unlockAudioAndSpeech();
              setProactiveTip(null);
              setAgentOpen(true);
            }}
            onTriggerProactiveTip={triggerProactiveTip}
          />
        )}

        {section === 'health' && (
          <LazyHealthSection
            activeTab={route.section === 'health' ? route.tab : undefined}
            onChangeTab={(tab) => navigate({ section: 'health', tab })}
            state={healthState}
            onUpdateState={handleUpdateHealthState}
            onLogHealthAction={(label) => {
              const isWater = label.toLowerCase().includes('вода');
              logActivity(
                isWater ? 'hydration' : 'health',
                label,
                'BioGuard / Здоровье',
                isWater ? 10 : 20,
              );
              setProfile((prev) => recordDailyActivity(prev, 'checks', label));
            }}
            onSaveHealthNote={handleSaveHealthNote}
          />
        )}

        {section === 'setup' && (
          <LazySetupAndRoadmapSection
            checkedIds={state.checkedIds}
            onToggleCheck={handleToggleCheck}
            onDownloadZip={handleDownloadZip}
            zipBusy={zipBusy}
            onOpenCode={() => setCodeDrawerOpen(true)}
          />
        )}

        {section === 'interview' && (
          <LazyInterviewSection
            masteredIds={state.masteredIds}
            onToggleMastered={handleToggleMastered}
            noteDraft={generalDraft}
          />
        )}
        </Suspense>
      </main>



      <footer className="border-t border-warm-200/80 dark:border-white/[0.07] bg-white/70 dark:bg-[color:var(--ng-console)]/70 backdrop-blur-lg">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-warm-500 dark:text-warm-400">
          <div>
            NetGuard Academy · {totalLessonsCount} уроков и Python-монитор сети · Готово для GitHub и Cloudflare Pages
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            <button
              type="button"
              onClick={() => handleNavigate('study')}
              className="hover:text-flame-600 dark:hover:text-flame-300 transition-colors cursor-pointer"
            >
              Учеба
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('practice')}
              className="hover:text-flame-600 dark:hover:text-flame-300 transition-colors cursor-pointer"
            >
              Практика
            </button>
            <button
              type="button"
              onClick={() => setCodeDrawerOpen(true)}
              className="hover:text-flame-600 dark:hover:text-flame-300 transition-colors cursor-pointer"
            >
              Исходный код
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('interview')}
              className="hover:text-flame-600 dark:hover:text-flame-300 transition-colors cursor-pointer"
            >
              Собеседование
            </button>
          </div>
        </div>
      </footer>
      </div>
      {showNoteBall && (
        <FloatingNotes
          draft={lessonIdentity ? lessonDraft : generalDraft}
          title={lessonIdentity?.title ?? GENERAL_NOTE.title}
          lessonId={lessonIdentity?.lessonId}
          blocked={codeDrawerOpen || motion.intro || agentOpen}
          holdToAiEnabled={agentConfig.holdToAiEnabled}
          holdDurationMs={agentConfig.holdDurationMs}
          onHoldStartSfx={() => playSound('click')}
          onUserGestureUnlock={unlockAudioAndSpeech}
          onHoldToAi={() => {
            unlockAudioAndSpeech();
            setProactiveTip(null);
            setAgentOpen(true);
            if (agentConfig.autoListenOnHold) {
              setAutoListenTrigger((n) => n + 1);
            }
          }}
        />
      )}
      <AgentOverlay
        open={agentOpen}
        autoListenTrigger={autoListenTrigger}
        config={agentConfig}
        currentSection={section}
        theme={theme}
        darkMode={state.darkMode}
        soundEnabled={soundEnabled}
        handlers={agentActionHandlers}
        onUpdateConfig={handleUpdateAgentConfig}
        onClose={() => setAgentOpen(false)}
        onOpenSettings={handleOpenAgentSettings}
        onMoodChange={setAgentMood}
      />
      <CodeDrawer
        open={codeDrawerOpen}
        onClose={() => setCodeDrawerOpen(false)}
        onDownloadZip={handleDownloadZip}
        zipBusy={zipBusy}
      />
      <MobileBottomNav
        route={route}
        onNavigate={(next) => {
          playSound('click');
          goTo(next);
        }}
        onAddWater={() => {
          playSound('click');
          handleQuickAddWater(250);
        }}
        onOpenAgent={() => {
          unlockAudioAndSpeech();
          setProactiveTip(null);
          setAgentOpen(true);
        }}
      />
    </div>
    </PortalMotion.Provider>
  );
}
