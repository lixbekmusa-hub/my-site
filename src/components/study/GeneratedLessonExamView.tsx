import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  HelpCircle,
  Layers,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { GeneratedStudyLesson } from '../../services/studySourcesDb';
import { TerminalSimulator } from '../animations/TerminalSimulator';
import { InteractiveQuizCard } from '../lessons/InteractiveQuizCard';
import { LabSpoilerCard } from '../lessons/LabSpoilerCard';
import { DifficultyText, ObsidianPanel, SecurityAlertBanner } from '../ui/ObsidianUI';

interface GeneratedLessonExamViewProps {
  lesson: GeneratedStudyLesson;
  categoryTitle: string;
  accentHex?: string;
  completed: boolean;
  flashcardProgress: Record<string, 'known' | 'review'>;
  onToggleCompleted: () => void;
  onRateFlashcard: (cardId: string, status: 'known' | 'review') => void;
  onOpenCheatSheet?: () => void;
  onDeleteLesson: () => void;
}

export function GeneratedLessonExamView({
  lesson,
  categoryTitle,
  accentHex,
  completed,
  flashcardProgress,
  onToggleCompleted,
  onRateFlashcard,
  onOpenCheatSheet,
  onDeleteLesson,
}: GeneratedLessonExamViewProps) {
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [quizResults, setQuizResults] = useState<Record<number, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const cards = lesson.flashcards ?? [];
  const activeCard = cards[cardIndex];
  const knownCount = useMemo(
    () => cards.filter((c) => flashcardProgress[`${lesson.id}:${c.id}`] === 'known').length,
    [cards, flashcardProgress, lesson.id],
  );
  const quizCorrectCount = Object.values(quizResults).filter(Boolean).length;
  const quizList = lesson.quizList?.length ? lesson.quizList : [lesson.quiz];

  const handleCardPick = (status: 'known' | 'review') => {
    if (!activeCard) return;
    onRateFlashcard(activeCard.id, status);
    setFlipped(false);
    setShowHint(false);
    if (cardIndex < cards.length - 1) setCardIndex((i) => i + 1);
    else setCardIndex(0);
  };

  return (
    <article className="space-y-8">
      {/* Header */}
      <ObsidianPanel
        padding="lg"
        className="flex flex-col md:flex-row md:items-start justify-between gap-5"
        style={accentHex ? { borderColor: `${accentHex}55` } : undefined}
      >
        <div className="space-y-2.5 max-w-[72ch]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-warm-500 dark:text-warm-400">
            <span
              className="font-mono font-semibold tabular-nums"
              style={accentHex ? { color: accentHex } : undefined}
            >
              {categoryTitle} → Урок {String(lesson.order).padStart(2, '0')}
            </span>
            <span aria-hidden="true">·</span>
            <DifficultyText level={lesson.level} />
            <span aria-hidden="true">·</span>
            <span>{lesson.duration}</span>
            {lesson.sourceRef && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono px-2 py-0.5 rounded bg-warm-200/70 dark:bg-white/[0.07] text-[11px]">
                  {lesson.sourceRef}
                </span>
              </>
            )}
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-warm-900 dark:text-white leading-tight text-balance">
            {lesson.title}
          </h2>
          <p className="text-sm text-warm-600 dark:text-warm-300 leading-relaxed">
            {lesson.summary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenCheatSheet && (
            <button
              type="button"
              onClick={onOpenCheatSheet}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-warm-300 dark:border-white/[0.14] hover:border-flame-500/40 text-warm-800 dark:text-warm-100 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Шпаргалка</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleCompleted}
            style={!completed && accentHex ? { backgroundColor: accentHex, borderColor: accentHex } : undefined}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border transition-all whitespace-nowrap cursor-pointer ${
              completed
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                : 'bg-flame-600 border-flame-600 text-white hover:opacity-90'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{completed ? 'Урок изучен' : 'Отметить изученным'}</span>
          </button>
          {confirmDelete ? (
            <button
              type="button"
              onClick={onDeleteLesson}
              className="inline-flex items-center gap-1 px-3 py-2.5 text-xs font-semibold rounded-xl bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
            >
              Удалить?
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Удалить урок"
              title="Удалить урок"
              className="p-2.5 rounded-xl border border-warm-200 dark:border-white/[0.1] text-warm-500 hover:text-rose-500 hover:border-rose-500/40 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </ObsidianPanel>

      {/* 1. Theory + Analogy */}
      <ObsidianPanel padding="md" className="space-y-4">
        <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
          1. Теория понятными словами
        </h3>
        <div className="space-y-3 text-sm text-warm-700 dark:text-warm-300 leading-relaxed max-w-[78ch]">
          {lesson.plain.split(/\n{2,}/).map((para, idx) => (
            <p key={idx} className="whitespace-pre-line">{para}</p>
          ))}
        </div>
        {lesson.analogy && (
          <div
            className="p-4 rounded-xl border text-sm text-warm-800 dark:text-warm-100"
            style={
              accentHex
                ? { borderColor: `${accentHex}44`, backgroundColor: `${accentHex}12` }
                : undefined
            }
          >
            <div
              className="text-xs font-bold mb-1"
              style={accentHex ? { color: accentHex } : undefined}
            >
              Аналогия для запоминания
            </div>
            {lesson.analogy}
          </div>
        )}
      </ObsidianPanel>

      {/* 1.5 Full Q&A Breakdown (for exam question banks — 100% of batch) */}
      {lesson.qaBreakdown && lesson.qaBreakdown.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
              Разбор всех вопросов ({lesson.qaBreakdown.length} шт.)
            </h3>
            <span className="font-mono text-xs text-cyan-700 dark:text-cyan-300">
              100% батча без пропусков
            </span>
          </div>
          <div className="space-y-3">
            {lesson.qaBreakdown.map((item, idx) => (
              <ObsidianPanel key={`${item.qNumber}-${idx}`} padding="md" className="space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="font-display text-sm sm:text-base font-bold text-warm-900 dark:text-white">
                    <span
                      className="font-mono mr-2 text-xs px-1.5 py-0.5 rounded bg-warm-200/70 dark:bg-white/[0.08]"
                      style={accentHex ? { color: accentHex } : undefined}
                    >
                      #{item.qNumber}
                    </span>
                    {item.questionRu}
                  </div>
                </div>
                {item.originalQuestion && item.originalQuestion !== item.questionRu && (
                  <p className="text-[11px] font-mono text-warm-500 dark:text-warm-400">
                    Оригинал: {item.originalQuestion}
                  </p>
                )}
                <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/[0.08] px-3 py-2 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200">
                  <strong className="font-semibold">Точный ответ:</strong> {item.correctAnswerRu}
                </div>
                {item.explanationRu && (
                  <p className="text-xs sm:text-sm text-warm-700 dark:text-warm-300 leading-relaxed">
                    <strong className="font-semibold text-warm-900 dark:text-white">Почему так:</strong> {item.explanationRu}
                  </p>
                )}
                {item.examTrapRu && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    <strong className="font-semibold">Ловушка:</strong> {item.examTrapRu}
                  </p>
                )}
              </ObsidianPanel>
            ))}
          </div>
        </section>
      )}

      {/* 2. Steps flow */}
      {lesson.steps.length > 0 && (
        <section className="space-y-3">
          <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
            2. Пошаговый алгоритм / структура
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {lesson.steps.map((step, idx) => (
              <ObsidianPanel key={idx} padding="sm" className="flex gap-3">
                <span
                  className="w-7 h-7 rounded-lg font-mono text-xs font-bold flex items-center justify-center shrink-0 text-white"
                  style={{ backgroundColor: accentHex || '#06B6D4' }}
                >
                  {idx + 1}
                </span>
                <div className="space-y-1 min-w-0">
                  <div className="font-display text-sm font-bold text-warm-900 dark:text-white">
                    {step.label}
                  </div>
                  <p className="text-xs text-warm-600 dark:text-warm-300 leading-relaxed">
                    {step.text}
                  </p>
                </div>
              </ObsidianPanel>
            ))}
          </div>
        </section>
      )}

      {/* 3. Commands / Formulas */}
      {lesson.commands.length > 0 && (
        <section className="space-y-4">
          <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
            3. Формулы, команды и примеры
          </h3>
          <div className="space-y-4">
            {lesson.commands.map((cmd, idx) => (
              <TerminalSimulator
                key={`${cmd.title}-${idx}`}
                title={cmd.title}
                code={cmd.code}
                output={cmd.output}
                description={cmd.desc}
                promptLabel="exam@netguard:~$"
              />
            ))}
          </div>
        </section>
      )}

      {/* 4. Exam Traps */}
      <section className="space-y-3">
        <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-amber-500" />
          <span>4. Ловушки и частые ошибки на экзамене</span>
        </h3>
        <div className="space-y-3">
          {(lesson.examTraps?.length ? lesson.examTraps : [{
            trap: lesson.mistake.symptom,
            whyWrong: lesson.mistake.cause,
            rightAnswer: lesson.mistake.fix,
          }]).map((t, idx) => (
            <SecurityAlertBanner key={idx} title={`Ловушка #${idx + 1}: ${t.trap}`} tone="amber">
              <p className="mt-1">
                <strong className="font-semibold">Почему ловятся:</strong> {t.whyWrong}
              </p>
              <p className="mt-1.5 text-emerald-800 dark:text-emerald-300">
                <strong className="font-semibold">Как правильно:</strong> {t.rightAnswer}
              </p>
            </SecurityAlertBanner>
          ))}
        </div>
      </section>

      {/* 5. Active Recall Flashcards */}
      {cards.length > 0 && activeCard && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
              <Layers className="w-5 h-5" style={accentHex ? { color: accentHex } : undefined} />
              <span>5. Карточки зубрёжки (Active Recall)</span>
            </h3>
            <span className="font-mono text-xs text-warm-500 dark:text-warm-400 tabular-nums">
              Выучено: {knownCount} / {cards.length} · Карточка {cardIndex + 1}/{cards.length}
            </span>
          </div>

          <ObsidianPanel padding="md" className="space-y-4">
            <button
              type="button"
              onClick={() => setFlipped((f) => !f)}
              className="w-full min-h-[168px] rounded-2xl border p-6 text-left flex flex-col justify-between transition-all cursor-pointer hover:scale-[1.005]"
              style={{
                borderColor: flipped ? '#10B98166' : accentHex ? `${accentHex}55` : undefined,
                backgroundColor: flipped
                  ? 'color-mix(in srgb, #10B981 9%, transparent)'
                  : accentHex
                    ? `${accentHex}10`
                    : 'color-mix(in srgb, var(--ng-accent) 7%, transparent)',
              }}
            >
              <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider opacity-70">
                <span>{flipped ? 'Ответ / разбор' : 'Вопрос / термин'}</span>
                <span className="inline-flex items-center gap-1">
                  <RotateCcw className="w-3 h-3" />
                  Нажмите, чтобы перевернуть
                </span>
              </div>
              <div className="my-4 text-base sm:text-lg font-display font-bold text-warm-900 dark:text-white whitespace-pre-line leading-snug">
                {flipped ? activeCard.back : activeCard.front}
              </div>
              <div className="text-[11px] text-warm-500 dark:text-warm-400">
                {flashcardProgress[`${lesson.id}:${activeCard.id}`] === 'known'
                  ? '✓ Отмечено: Знаю'
                  : flashcardProgress[`${lesson.id}:${activeCard.id}`] === 'review'
                    ? '↻ Отмечено: Повторить ещё'
                    : 'Статус: не оценено'}
              </div>
            </button>

            {!flipped && activeCard.hint && (
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setShowHint((h) => !h)}
                  className="inline-flex items-center gap-1.5 text-warm-600 dark:text-warm-300 hover:text-warm-900 dark:hover:text-white cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{showHint ? 'Скрыть подсказку' : 'Показать подсказку'}</span>
                </button>
                {showHint && <span className="italic text-warm-500 dark:text-warm-400">— {activeCard.hint}</span>}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {cards.map((c, idx) => {
                  const st = flashcardProgress[`${lesson.id}:${c.id}`];
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setCardIndex(idx);
                        setFlipped(false);
                        setShowHint(false);
                      }}
                      className={`w-7 h-7 rounded-lg font-mono text-[11px] font-bold border cursor-pointer ${
                        idx === cardIndex
                          ? 'border-warm-900 dark:border-white text-warm-900 dark:text-white'
                          : st === 'known'
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : st === 'review'
                              ? 'border-amber-500/50 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                              : 'border-warm-200 dark:border-white/[0.1] text-warm-400'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCardPick('review')}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                >
                  Повторить ещё
                </button>
                <button
                  type="button"
                  onClick={() => handleCardPick('known')}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                >
                  Знаю ✓
                </button>
              </div>
            </div>
          </ObsidianPanel>
        </section>
      )}

      {/* 6. Mini Quiz */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-emerald-500" />
            <span>6. Мини-квиз ({quizList.length} вопр.)</span>
          </h3>
          <span className="font-mono text-xs text-warm-500 dark:text-warm-400 tabular-nums">
            Верно: {quizCorrectCount} / {quizList.length}
          </span>
        </div>
        <div className="space-y-4">
          {quizList.map((q, idx) => (
            <ObsidianPanel key={idx} padding="md" className="space-y-2">
              <div className="text-[11px] font-mono text-warm-500 dark:text-warm-400">
                Вопрос {idx + 1} из {quizList.length}
              </div>
              <InteractiveQuizCard
                quiz={q}
                lessonId={`${lesson.id}-q${idx}`}
                onResult={(ok) => setQuizResults((prev) => ({ ...prev, [idx]: ok }))}
              />
            </ObsidianPanel>
          ))}
        </div>
      </section>

      {/* 7. Mini-lab */}
      <ObsidianPanel padding="md" className="space-y-4">
        <h3 className="font-display text-lg font-bold text-warm-900 dark:text-white">
          7. Мини-проверка / задача
        </h3>
        <LabSpoilerCard task={lesson.lab.task} solution={lesson.lab.solution} />
      </ObsidianPanel>
    </article>
  );
}
