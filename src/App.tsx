import { useEffect, useState } from 'react';
import { CodeDrawer } from './components/CodeDrawer';
import { Header, type NavSection } from './components/Header';
import { InterviewSection } from './components/InterviewSection';
import { OverviewSection } from './components/OverviewSection';
import { PracticeSection } from './components/PracticeSection';
import { SetupAndRoadmapSection } from './components/SetupAndRoadmapSection';
import { StudySection, type StudyTabId } from './components/StudySection';
import { READY_LESSONS } from './data/curriculumRegistry';
import {
  CLOUDFLARE_STEPS,
  INTERVIEW_QUESTIONS,
  LINUX_SETUP_STEPS,
  ROADMAP_ITEMS,
} from './data/learningContent';
import type { PracticeTabId } from './components/PracticeSection';
import { type StudyResource } from './data/studyResources';
import { downloadProjectZip } from './utils/zipExporter';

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
  darkMode: true,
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
      darkMode: typeof parsed.darkMode === 'boolean' ? parsed.darkMode : true,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

export default function App() {
  const [section, setSection] = useState<NavSection>('overview');
  const [studyTab, setStudyTab] = useState<StudyTabId>('networks');
  const [practiceTab, setPracticeTab] = useState<PracticeTabId>('packet-tracer');
  const [codeDrawerOpen, setCodeDrawerOpen] = useState(false);
  const [state, setState] = useState<SavedState>(loadInitialState);
  const [zipBusy, setZipBusy] = useState(false);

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
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  const handleNavigate = (next: NavSection) => {
    setSection(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenStudyTab = (tab: StudyTabId) => {
    setStudyTab(tab);
    setSection('study');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenPracticeTab = (tab: PracticeTabId) => {
    setPracticeTab(tab);
    setSection('practice');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleMastered = (id: number) => {
    setState((prev) => ({
      ...prev,
      masteredIds: prev.masteredIds.includes(id)
        ? prev.masteredIds.filter((x) => x !== id)
        : [...prev.masteredIds, id],
    }));
  };

  const handleToggleCheck = (id: string) => {
    setState((prev) => ({
      ...prev,
      checkedIds: prev.checkedIds.includes(id)
        ? prev.checkedIds.filter((x) => x !== id)
        : [...prev.checkedIds, id],
    }));
  };

  const handleToggleStudyDone = (id: string) => {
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

  const handleResetProgress = () => {
    setState((prev) => ({
      ...prev,
      masteredIds: [],
      checkedIds: [],
      studyDoneIds: [],
      notes: '',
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
    <div className="min-h-screen flex flex-col cyber-canvas text-slate-900 dark:text-slate-100 transition-colors duration-200">
      <Header
        activeSection={section}
        onNavigate={handleNavigate}
        onOpenCode={() => setCodeDrawerOpen(true)}
      />

      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 pt-8 sm:pt-10 pb-14">
        {section === 'overview' && (
          <OverviewSection
            onNavigate={handleNavigate}
            onOpenStudyTab={handleOpenStudyTab}
            onOpenPracticeTab={handleOpenPracticeTab}
            onOpenCode={() => setCodeDrawerOpen(true)}
            masteredCount={state.masteredIds.length}
            totalQuestions={INTERVIEW_QUESTIONS.length}
            checkedStepsCount={state.checkedIds.length}
            totalChecklistSteps={totalChecklistSteps}
            studyDoneCount={doneLessonsCount}
            totalStudyCount={totalLessonsCount}
            darkMode={state.darkMode}
            onToggleTheme={() =>
              setState((prev) => ({ ...prev, darkMode: !prev.darkMode }))
            }
            onResetProgress={handleResetProgress}
          />
        )}

        {section === 'study' && (
          <StudySection
            activeTab={studyTab}
            onChangeTab={setStudyTab}
            completedIds={state.studyDoneIds}
            onToggleCompleted={handleToggleStudyDone}
            customResources={state.customResources}
            onAddCustomResource={handleAddCustomResource}
            onRemoveCustomResource={handleRemoveCustomResource}
          />
        )}

        {section === 'practice' && (
          <PracticeSection
            activeTab={practiceTab}
            onChangeTab={setPracticeTab}
          />
        )}

        {section === 'setup' && (
          <SetupAndRoadmapSection
            checkedIds={state.checkedIds}
            onToggleCheck={handleToggleCheck}
            onDownloadZip={handleDownloadZip}
            zipBusy={zipBusy}
            onOpenCode={() => setCodeDrawerOpen(true)}
          />
        )}

        {section === 'interview' && (
          <InterviewSection
            masteredIds={state.masteredIds}
            onToggleMastered={handleToggleMastered}
            notes={state.notes}
            onChangeNotes={(notes) => setState((prev) => ({ ...prev, notes }))}
          />
        )}
      </main>

      <CodeDrawer
        open={codeDrawerOpen}
        onClose={() => setCodeDrawerOpen(false)}
        onDownloadZip={handleDownloadZip}
        zipBusy={zipBusy}
      />

      <footer className="border-t border-slate-200/80 dark:border-white/[0.07] bg-white/70 dark:bg-[#080B11]/70 backdrop-blur-lg">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div>
            NetGuard Academy · 150 уроков и Python-монитор сети · Готово для GitHub и Cloudflare Pages
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => handleNavigate('study')}
              className="hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors cursor-pointer"
            >
              Учеба
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('practice')}
              className="hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors cursor-pointer"
            >
              Практика
            </button>
            <button
              type="button"
              onClick={() => setCodeDrawerOpen(true)}
              className="hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors cursor-pointer"
            >
              Исходный код
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('interview')}
              className="hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors cursor-pointer"
            >
              Собеседование
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
