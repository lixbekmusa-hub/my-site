import { FlightTitle, useMotionDisabled } from './PortalMotion';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sun,
} from 'lucide-react';
import { READY_LESSONS } from '../data/curriculumRegistry';
import { MODULE_GUIDES } from '../data/learningContent';
import { NETGUARD_ALL_FILES } from '../data/netguardProject';
import { STUDY_CATEGORIES, type StudyCategoryId } from '../data/studyResources';
import type { PracticeTabId } from './PracticeSection';
import type { NavSection } from './Sidebar';
import { NetworkHeroCanvas } from './NetworkHeroCanvas';
import type { StudyTabId } from './StudySection';
import { CircularProgressRing, ObsidianPanel } from './ui/ObsidianUI';

interface OverviewSectionProps {
  onNavigate: (section: NavSection) => void;
  onOpenStudyTab: (tab: StudyTabId) => void;
  onOpenPracticeTab: (tab: PracticeTabId) => void;
  onOpenCode: () => void;
  masteredCount: number;
  totalQuestions: number;
  checkedStepsCount: number;
  totalChecklistSteps: number;
  studyDoneCount: number;
  totalStudyCount: number;
  darkMode: boolean;
  onToggleTheme: () => void;
  onResetProgress: () => void;
}

const PIPELINE_STEPS = [
  {
    step: '01',
    title: 'Проверка конфига',
    module: 'config.py',
    desc: 'Отсекаются публичные подсети, проверяются порты и жёсткий bind 127.0.0.1.',
  },
  {
    step: '02',
    title: 'Поиск в LAN',
    module: 'scanner.py',
    desc: 'Быстрый ping обновляет ARP-кэш ОС, затем читаются IP, MAC и DNS-имя.',
  },
  {
    step: '03',
    title: 'Проверка портов',
    module: 'scanner.py',
    desc: 'Многопоточный TCP connect_ex по короткому списку без атак и эксплойтов.',
  },
  {
    step: '04',
    title: 'Сравнение в SQLite',
    module: 'database.py',
    desc: 'Фиксирует новые устройства, открытые и закрытые порты в истории (WAL).',
  },
  {
    step: '05',
    title: 'Алерт и отчёт',
    module: 'notifier.py · reporter.py',
    desc: 'Мгновенное уведомление в Telegram, HTML-отчёт и локальная панель.',
  },
];

const ROTATING_PHRASES = [
  'Ищи новые устройства в LAN',
  'Контролируй открытые порты',
  'Лови изменения в SQLite WAL',
  'Получай мгновенные алерты',
];

function useCountUp(target: number, durationMs = 700): number {
  const stopped = useMotionDisabled();
  const [val, setVal] = useState(0);

  useEffect(() => {
    if (stopped) {
      setVal(target);
      return;
    }
    let start: number | null = null;
    let raf = 0;

    const step = (ts: number) => {
      if (start === null) start = ts;
      const progress = Math.min(1, (ts - start) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      setVal(Math.round(target * eased));
      if (progress < 1) {
        raf = window.requestAnimationFrame(step);
      }
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [target, durationMs, stopped]);

  return stopped ? target : val;
}

function RevealBlock({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const stopped = useMotionDisabled();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (stopped) {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.08 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [stopped]);

  return (
    <div
      ref={ref}
      className={`transition-all duration-500 ease-out ${
        (visible || stopped) ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function OverviewSection({
  onNavigate,
  onOpenStudyTab,
  onOpenPracticeTab,
  onOpenCode,
  masteredCount,
  totalQuestions,
  checkedStepsCount,
  totalChecklistSteps,
  studyDoneCount,
  totalStudyCount,
  darkMode,
  onToggleTheme,
  onResetProgress,
}: OverviewSectionProps) {
  const stopped = useMotionDisabled();
  const [activePipeline, setActivePipeline] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [phraseVisible, setPhraseVisible] = useState(true);

  const animatedFiles = useCountUp(NETGUARD_ALL_FILES.length);
  const animatedQuestions = useCountUp(totalQuestions);
  const animatedLessons = useCountUp(totalStudyCount);

  useEffect(() => {
    if (stopped) return;
    let fadeTimer = 0;
    const id = window.setInterval(() => {
      setPhraseVisible(false);
      fadeTimer = window.setTimeout(() => {
        setPhraseIdx((i) => (i + 1) % ROTATING_PHRASES.length);
        setPhraseVisible(true);
      }, 220);
    }, 2900);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(fadeTimer);
    };
  }, [stopped]);

  useEffect(() => {
    if (!autoPlay) return;
    if (stopped) return;
    const id = window.setInterval(() => {
      setActivePipeline((i) => (i + 1) % PIPELINE_STEPS.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, [autoPlay, stopped]);

  const totalItems = totalQuestions + totalChecklistSteps + totalStudyCount;
  const doneItems = masteredCount + checkedStepsCount + studyDoneCount;
  const overallPercent = Math.round((doneItems / Math.max(1, totalItems)) * 100);

  return (
    <div className="space-y-16">
      {/* Compact utility toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-warm-200/80 dark:border-white/[0.07] text-xs">
        <div className="flex flex-wrap items-center gap-2 text-warm-600 dark:text-warm-400">
          <span className="font-mono">Python 3.10+</span>
          <span aria-hidden="true">·</span>
          <span>Только защита (RFC 1918)</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            Общий прогресс:{' '}
            <strong className="text-warm-900 dark:text-flame-300 font-semibold">
              {overallPercent}%
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium rounded-xl obsidian-panel text-warm-700 dark:text-warm-200 hover:border-flame-500/40 transition-colors cursor-pointer whitespace-nowrap"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{darkMode ? 'Светлая' : 'Тёмная'}</span>
          </button>

          <button
            type="button"
            onClick={onResetProgress}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium rounded-xl obsidian-panel text-warm-600 dark:text-warm-400 hover:text-warm-900 dark:hover:text-warm-100 hover:border-flame-500/30 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Сбросить</span>
          </button>
        </div>
      </div>

      {/* Hero Split with live animated JS Canvas */}
      <section className="ng-hero grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        <div className="lg:col-span-5 min-w-0 flex flex-col justify-between gap-8">
          <div className="space-y-5">
            <div className="h-5 overflow-hidden">
              <p
                className={`text-xs font-mono font-medium text-flame-700 dark:text-flame-400 transition-all duration-200 ${
                  (phraseVisible || stopped) ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
                }`}
              >
                {ROTATING_PHRASES[phraseIdx]}
              </p>
            </div>

            <FlightTitle className="ng-hero-title font-display text-3xl sm:text-4xl lg:text-[3.05rem] font-extrabold tracking-tight text-warm-900 dark:text-white leading-[1.08] text-balance">NetGuard — твоя сеть под контролем</FlightTitle>

            <p className="text-[15px] sm:text-base text-warm-600 dark:text-warm-300 leading-relaxed max-w-[50ch]">
              Готовый Python-монитор для дома и малого офиса плюс 150 интерактивных уроков по сетям,
              кибербезопасности, Linux, коду и DevOps. Готово для GitHub и Cloudflare Pages.
            </p>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('study')}
                className="ng-primary inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-flame-600 hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] dark:hover:bg-flame-300 rounded-xl shadow-[0_0_28px_-6px_color-mix(in_srgb,var(--ng-accent)_60%,transparent)] transition-all duration-150 cursor-pointer whitespace-nowrap"
              >
                <span>Открыть учебу</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onOpenCode}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-warm-800 dark:text-warm-200 obsidian-panel hover:border-flame-500/40 rounded-xl transition-all duration-150 cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-4 h-4" />
                <span>Код проекта</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => onOpenPracticeTab('netguard-sim')}
              className="text-xs font-medium text-flame-700 dark:text-flame-400 hover:underline cursor-pointer"
            >
              Или сразу запустить симулятор NetGuard в разделе «Практика» →
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 min-w-0">
          <NetworkHeroCanvas />
        </div>
      </section>

      {/* Animated count-up metrics + Overall ring */}
      <RevealBlock>
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <ObsidianPanel interactive padding="md" className="flex items-center justify-between gap-4">
            <div>
              <div className="text-xs text-warm-500 dark:text-warm-400">Общий прогресс</div>
              <div className="mt-1.5 font-display text-2xl font-bold text-warm-900 dark:text-white tabular-nums">
                {doneItems} / {totalItems}
              </div>
              <div className="mt-1 text-xs text-warm-600 dark:text-warm-400">
                уроки, чек-лист, вопросы
              </div>
            </div>
            <CircularProgressRing percent={overallPercent} size={64} strokeWidth={5} />
          </ObsidianPanel>

          <ObsidianPanel interactive padding="md">
            <div className="text-xs text-warm-500 dark:text-warm-400">Интерактивные уроки</div>
            <div className="mt-2 font-display text-2xl font-bold text-flame-700 dark:text-flame-300 tabular-nums">
              {animatedLessons} уроков
            </div>
            <div className="mt-1 text-xs text-warm-600 dark:text-warm-400 tabular-nums">
              {studyDoneCount} пройдено · 5 разделов
            </div>
          </ObsidianPanel>

          <ObsidianPanel interactive padding="md">
            <div className="text-xs text-warm-500 dark:text-warm-400">Исходный проект</div>
            <div className="mt-2 font-display text-2xl font-bold text-warm-900 dark:text-white tabular-nums">
              {animatedFiles} файлов
            </div>
            <div className="mt-1 text-xs text-warm-600 dark:text-warm-400">
              Python 3, pytest, systemd
            </div>
          </ObsidianPanel>

          <ObsidianPanel interactive padding="md">
            <div className="text-xs text-warm-500 dark:text-warm-400">Собеседование и старт</div>
            <div className="mt-2 font-display text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {masteredCount} / {animatedQuestions}
            </div>
            <div className="mt-1 text-xs text-warm-600 dark:text-warm-400 tabular-nums">
              чек-лист: {checkedStepsCount} / {totalChecklistSteps}
            </div>
          </ObsidianPanel>
        </section>
      </RevealBlock>

      {/* Study Track Cards */}
      <RevealBlock>
        <section className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <h2 className="font-display text-2xl font-bold text-warm-900 dark:text-white">
              01. Направления обучения
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('study')}
              className="text-xs font-semibold text-flame-700 dark:text-flame-400 hover:underline cursor-pointer text-left"
            >
              Перейти в центр учебы →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {STUDY_CATEGORIES.map((cat) => {
              const count =
                cat.id === 'github'
                  ? null
                  : READY_LESSONS.filter((l) => l.section === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onOpenStudyTab(cat.id as StudyCategoryId)}
                  className="obsidian-panel obsidian-card-interactive rounded-2xl p-5 text-left cursor-pointer flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-display text-base font-bold text-warm-900 dark:text-warm-100">
                        {cat.shortTitle}
                      </div>
                      <span className="font-mono text-xs text-flame-700 dark:text-flame-400 tabular-nums">
                        {count !== null ? `${count} уроков` : 'репозитории'}
                      </span>
                    </div>
                    <p className="mt-2 text-xs sm:text-[13px] text-warm-600 dark:text-warm-400 leading-relaxed line-clamp-3">
                      {cat.subtitle}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-flame-700 dark:text-flame-400">
                    Открыть раздел →
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </RevealBlock>

      {/* Auto-cycling Interactive Pipeline */}
      <RevealBlock>
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-warm-900 dark:text-white">
                02. Один цикл работы NetGuard
              </h2>
              <p className="text-sm text-warm-600 dark:text-warm-400 mt-1">
                Нажмите на любой этап, чтобы разобрать его подробнее.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAutoPlay((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl obsidian-panel text-warm-700 dark:text-warm-200 hover:border-flame-500/40 cursor-pointer"
            >
              {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{autoPlay ? 'Пауза' : 'Автопрокрутка'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            {PIPELINE_STEPS.map((item, idx) => {
              const isSelected = activePipeline === idx;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => {
                    setAutoPlay(false);
                    setActivePipeline(idx);
                  }}
                  className={`text-left p-4 rounded-2xl border transition-all duration-200 cursor-pointer backdrop-blur-lg ${
                    isSelected
                      ? 'bg-flame-500/10 border-flame-500/60 shadow-[0_0_24px_-8px_color-mix(in_srgb,var(--ng-accent)_55%,transparent)] dark:bg-flame-400/10 dark:border-flame-400/50'
                      : 'obsidian-panel hover:border-flame-500/30'
                  }`}
                >
                  <div className="text-xs font-mono font-semibold text-flame-700 dark:text-flame-400 tabular-nums">
                    {item.step}
                  </div>
                  <div className="mt-1 font-display text-sm font-bold text-warm-900 dark:text-warm-100">
                    {item.title}
                  </div>
                  <div className="mt-1 text-xs font-mono text-warm-500 dark:text-warm-400 truncate">
                    {item.module}
                  </div>
                </button>
              );
            })}
          </div>

          <ObsidianPanel padding="md" className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-warm-800 dark:text-warm-200">
              <span className="font-mono text-flame-700 dark:text-flame-400 font-semibold mr-2">
                {PIPELINE_STEPS[activePipeline].step}.
              </span>
              {PIPELINE_STEPS[activePipeline].desc}
            </p>
            <button
              type="button"
              onClick={onOpenCode}
              className="text-xs font-semibold text-flame-700 dark:text-flame-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Смотреть код →
            </button>
          </ObsidianPanel>
        </section>
      </RevealBlock>

      {/* Compact Module Grid */}
      <RevealBlock>
        <section className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <h2 className="font-display text-2xl font-bold text-warm-900 dark:text-white">
              03. Все модули простыми словами
            </h2>
            <span className="text-xs text-warm-500 dark:text-warm-400 font-mono">
              py_compile · smoke-тесты · pytest -v
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {MODULE_GUIDES.map((mod) => (
              <ObsidianPanel
                key={mod.number}
                interactive
                padding="md"
                className="flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-warm-500 dark:text-warm-400 font-mono">
                    <span className="text-flame-700 dark:text-flame-400 font-semibold tabular-nums">
                      {mod.number}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{mod.file}</span>
                  </div>
                  <h3 className="font-display text-base font-bold text-warm-900 dark:text-warm-100">
                    {mod.title}
                  </h3>
                  <p className="text-xs sm:text-[13px] text-warm-600 dark:text-warm-300 leading-relaxed">
                    {mod.plainExplanation}
                  </p>
                </div>

                <div className="flex items-start gap-1.5 text-[11.5px] text-emerald-700 dark:text-emerald-400 pt-2.5 border-t border-warm-200/70 dark:border-white/[0.06]">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{mod.keyConcept}</span>
                </div>
              </ObsidianPanel>
            ))}
          </div>
        </section>
      </RevealBlock>
    </div>
  );
}
