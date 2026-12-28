import { CheckCircle2, ExternalLink } from 'lucide-react';
import type { CompactLesson } from '../data/compactLessonTypes';
import { InteractivePacketFlow } from './animations/InteractivePacketFlow';
import { TerminalSimulator } from './animations/TerminalSimulator';
import { InteractiveQuizCard } from './lessons/InteractiveQuizCard';
import { LabSpoilerCard } from './lessons/LabSpoilerCard';
import {
  DifficultyText,
  ObsidianPanel,
  SecurityAlertBanner,
} from './ui/ObsidianUI';

interface CompactLessonViewProps {
  lesson: CompactLesson;
  completed: boolean;
  onToggleCompleted: () => void;
}

const SECTION_LABELS: Record<CompactLesson['section'], string> = {
  networks: 'Сети',
  cybersec: 'Безопасность',
  linux: 'Linux',
  code: 'Код',
  devops: 'DevOps',
};

export function CompactLessonView({
  lesson,
  completed,
  onToggleCompleted,
}: CompactLessonViewProps) {
  return (
    <article className="space-y-8">
      {/* 1. Lesson Header */}
      <ObsidianPanel
        padding="lg"
        className="flex flex-col md:flex-row md:items-start justify-between gap-5"
      >
        <div className="space-y-2.5 max-w-[72ch]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-warm-500 dark:text-warm-400">
            <span className="font-mono text-flame-700 dark:text-flame-400 font-semibold tabular-nums">
              {SECTION_LABELS[lesson.section]} → Урок {String(lesson.order).padStart(2, '0')}
            </span>
            <span aria-hidden="true">·</span>
            <DifficultyText level={lesson.level} />
            <span aria-hidden="true">·</span>
            <span>{lesson.duration}</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-warm-900 dark:text-white leading-tight text-balance">
            {lesson.title}
          </h2>
          <p className="text-sm text-warm-600 dark:text-warm-300 leading-relaxed">
            {lesson.summary}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleCompleted}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
            completed
              ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300 shadow-[0_0_20px_-6px_color-mix(in_srgb,var(--ng-success)_50%,transparent)]'
              : 'bg-flame-600 border-flame-600 text-white hover:bg-flame-500 dark:bg-flame-400 dark:border-flame-400 dark:text-[color:var(--ng-console)] dark:hover:bg-flame-300 shadow-[0_0_22px_-6px_color-mix(in_srgb,var(--ng-accent)_55%,transparent)]'
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>{completed ? 'Урок пройден' : 'Отметить пройденным'}</span>
        </button>
      </ObsidianPanel>

      {/* 2. Concept in plain words */}
      <ObsidianPanel padding="md" className="space-y-4">
        <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
          1. Концепция простыми словами
        </h3>
        <p className="text-sm text-warm-700 dark:text-warm-300 leading-relaxed max-w-[78ch]">
          {lesson.plain}
        </p>
        <div className="p-4 rounded-xl border border-flame-500/20 bg-flame-500/[0.06] text-sm text-warm-800 dark:text-flame-50">
          <div className="text-xs font-semibold text-flame-700 dark:text-flame-300 mb-1">
            Аналогия из жизни
          </div>
          {lesson.analogy}
        </div>
      </ObsidianPanel>

      {/* 3. Interactive SVG Packet Flow Diagram */}
      <section className="space-y-3">
        <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
          2. Интерактивная схема
        </h3>
        <InteractivePacketFlow section={lesson.section} steps={lesson.steps} />
      </section>

      {/* 4. Terminal Command Center */}
      <section className="space-y-4">
        <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
          3. Командный центр (CLI)
        </h3>
        <div className="space-y-4">
          {lesson.commands.map((cmd) => (
            <TerminalSimulator
              key={cmd.title}
              title={cmd.title}
              code={cmd.code}
              output={cmd.output}
              description={cmd.desc}
              promptLabel={
                lesson.section === 'networks'
                  ? 'net-lab(config)#'
                  : lesson.section === 'code'
                    ? 'dev@netguard:~$'
                    : lesson.section === 'devops'
                      ? 'ops@cluster:~$'
                      : 'netguard@lab:~$'
              }
            />
          ))}
        </div>
      </section>

      {/* 5. Common Pitfalls */}
      <section className="space-y-3">
        <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
          4. Типичные грабли
        </h3>
        <SecurityAlertBanner title={lesson.mistake.symptom} tone="amber">
          <p className="mt-1">
            <strong className="font-semibold">Причина:</strong> {lesson.mistake.cause}
          </p>
          <p className="mt-1.5 text-emerald-800 dark:text-emerald-300">
            <strong className="font-semibold">Как исправить:</strong> {lesson.mistake.fix}
          </p>
        </SecurityAlertBanner>
      </section>

      {/* 6. Mini Lab with Lock Spoiler */}
      <ObsidianPanel padding="md" className="space-y-4">
        <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
          5. Практическая мини-лаборатория
        </h3>
        <LabSpoilerCard task={lesson.lab.task} solution={lesson.lab.solution} />
      </ObsidianPanel>

      {/* 7. Interactive Quiz */}
      <ObsidianPanel padding="md" className="space-y-4">
        <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
          6. Проверка понимания
        </h3>
        <InteractiveQuizCard quiz={lesson.quiz} lessonId={lesson.id} />
      </ObsidianPanel>

      {/* 8. Source link */}
      <ObsidianPanel
        padding="sm"
        className="flex flex-wrap items-center justify-between gap-3 text-xs"
      >
        <span className="text-warm-500 dark:text-warm-400">
          Официальная документация и источник:
        </span>
        <a
          href={lesson.source.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-flame-700 dark:text-flame-400 hover:underline inline-flex items-center gap-1.5"
        >
          <span>{lesson.source.title}</span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
        </a>
      </ObsidianPanel>
    </article>
  );
}
