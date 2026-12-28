import type { NoteDraft } from '../features/notes/useNoteDraft';
import { PersonalNotes } from './PersonalNotes';
import { FlightTitle } from './PortalMotion';
import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  INTERVIEW_QUESTIONS,
  type InterviewQuestion,
} from '../data/learningContent';

interface InterviewSectionProps {
  masteredIds: number[];
  onToggleMastered: (id: number) => void;
  noteDraft: NoteDraft;
}

type Mode = 'cards' | 'quiz' | 'notes';
type CategoryFilter = 'Все' | InterviewQuestion['category'];

const CATEGORIES: CategoryFilter[] = [
  'Все',
  'Сети',
  'Безопасность',
  'Python',
  'SQLite и Web',
  'Linux',
];

export function InterviewSection({
  masteredIds,
  onToggleMastered,
  noteDraft,
}: InterviewSectionProps) {
  const [mode, setMode] = useState<Mode>('cards');
  const [category, setCategory] = useState<CategoryFilter>('Все');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<number[]>([1]);

  // Quiz state
  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [quizFinished, setQuizFinished] = useState(false);

  const filteredQuestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return INTERVIEW_QUESTIONS.filter((item) => {
      if (category !== 'Все' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.takeaway.toLowerCase().includes(q)
      );
    });
  }, [category, search]);

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const currentQuiz = INTERVIEW_QUESTIONS[quizIndex];

  const handleChooseOption = (optionIdx: number) => {
    if (selectedOption !== null) return;
    setSelectedOption(optionIdx);
    if (optionIdx === currentQuiz.correctOptionIndex) {
      setScore((s) => s + 1);
    }
  };

  const handleNextQuiz = () => {
    if (quizIndex + 1 >= INTERVIEW_QUESTIONS.length) {
      setQuizFinished(true);
    } else {
      setQuizIndex((i) => i + 1);
      setSelectedOption(null);
    }
  };

  const handleRestartQuiz = () => {
    setQuizIndex(0);
    setSelectedOption(null);
    setScore(0);
    setQuizFinished(false);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-warm-200 dark:border-warm-800 pb-6">
        <div>
          <p className="text-xs font-medium text-flame-800 dark:text-flame-400">
            Подготовка к техническому собеседованию · <span className="tabular-nums">{masteredIds.length} / {INTERVIEW_QUESTIONS.length}</span> изучено
          </p>
          <FlightTitle className="mt-1 font-display text-3xl font-bold text-warm-900 dark:text-warm-100 text-balance">15 вопросов с ответами и самопроверка</FlightTitle>
          <p className="mt-2 text-sm text-warm-600 dark:text-warm-400 max-w-[68ch]">
            Разбирайте вопросы по модулям NetGuard, проверяйте себя в режиме теста и сохраняйте
            личные конспекты прямо здесь — всё хранится в браузере.
          </p>
        </div>

        {/* Mode segmented control */}
        <div className="inline-flex rounded-xl border border-warm-200 dark:border-warm-800 bg-warm-100 dark:bg-warm-900 p-1 shrink-0 w-fit">
          {([
            ['cards', 'Карточки'],
            ['quiz', 'Тест'],
            ['notes', 'Заметки'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                mode === id
                  ? 'bg-white dark:bg-warm-800 text-warm-900 dark:text-warm-100 shadow-xs'
                  : 'text-warm-600 dark:text-warm-400 hover:text-warm-900 dark:hover:text-warm-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'cards' && (
        <div className="space-y-6">
          {/* Search & Category Filter */}
          <div className="flex flex-col md:flex-row gap-4 md:items-center justify-between">
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    category === cat
                      ? 'bg-flame-700 text-white border-flame-700 dark:bg-flame-500 dark:text-warm-950 dark:border-flame-500'
                      : 'bg-white text-warm-700 border-warm-200 hover:border-warm-400 dark:bg-warm-900 dark:text-warm-300 dark:border-warm-800'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-64">
              <Search className="w-4 h-4 text-warm-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по вопросам…"
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-warm-300 dark:border-warm-700 bg-white dark:bg-warm-900 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-600"
              />
            </div>
          </div>

          <div className="divide-y divide-warm-200 dark:divide-warm-800 border-t border-b border-warm-200 dark:border-warm-800">
            {filteredQuestions.map((item) => {
              const isOpen = expandedIds.includes(item.id);
              const mastered = masteredIds.includes(item.id);
              return (
                <article key={item.id} className="py-5 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <button
                      type="button"
                      onClick={() => toggleExpand(item.id)}
                      className="text-left flex-1 cursor-pointer group"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs text-warm-500 dark:text-warm-400">
                        <span className="font-mono font-semibold text-flame-800 dark:text-flame-400 tabular-nums">
                          {String(item.id).padStart(2, '0')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.difficulty}</span>
                        {mastered && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              Изучено
                            </span>
                          </>
                        )}
                      </div>
                      <h2 className="mt-1.5 font-display text-base sm:text-lg font-semibold text-warm-900 dark:text-warm-100 group-hover:text-flame-800 dark:group-hover:text-flame-300 transition-colors">
                        {item.question}
                      </h2>
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleExpand(item.id)}
                      aria-label={isOpen ? 'Свернуть ответ' : 'Показать ответ'}
                      className="p-2 rounded-lg text-warm-500 hover:bg-warm-100 dark:hover:bg-warm-800 cursor-pointer shrink-0"
                    >
                      {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="pt-1 space-y-4 max-w-[75ch]">
                      <p className="text-sm text-warm-700 dark:text-warm-300 leading-relaxed">
                        {item.answer}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <p className="text-xs font-medium text-flame-800 dark:text-flame-400">
                          Коротко: {item.takeaway}
                        </p>
                        <button
                          type="button"
                          onClick={() => onToggleMastered(item.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                            mastered
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-300'
                              : 'bg-white border-warm-300 text-warm-700 hover:bg-warm-50 dark:bg-warm-900 dark:border-warm-700 dark:text-warm-200'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{mastered ? 'Отмечено изученным' : 'Отметить как изучено'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {mode === 'quiz' && (
        <div className="max-w-[720px] p-6 sm:p-8 rounded-xl bg-white dark:bg-warm-900 border border-warm-200 dark:border-warm-800 space-y-6">
          {!quizFinished ? (
            <>
              <div className="flex items-center justify-between text-xs text-warm-500 dark:text-warm-400">
                <span className="tabular-nums">
                  Вопрос {quizIndex + 1} из {INTERVIEW_QUESTIONS.length} · {currentQuiz.category}
                </span>
                <span className="tabular-nums font-semibold text-warm-800 dark:text-warm-200">
                  Счёт: {score}
                </span>
              </div>

              <h2 className="font-display text-xl font-bold text-warm-900 dark:text-warm-100 leading-snug">
                {currentQuiz.question}
              </h2>

              <div className="space-y-2.5">
                {currentQuiz.quizOptions.map((opt, idx) => {
                  const isAnswered = selectedOption !== null;
                  const isCorrect = idx === currentQuiz.correctOptionIndex;
                  const isChosen = idx === selectedOption;

                  let style =
                    'bg-warm-50 border-warm-200 text-warm-800 hover:border-flame-500 dark:bg-warm-950 dark:border-warm-800 dark:text-warm-200';
                  if (isAnswered && isCorrect) {
                    style =
                      'bg-emerald-50 border-emerald-600 text-emerald-900 dark:bg-emerald-950/60 dark:border-emerald-500 dark:text-emerald-200';
                  } else if (isAnswered && isChosen && !isCorrect) {
                    style =
                      'bg-red-50 border-red-600 text-red-900 dark:bg-red-950/60 dark:border-red-500 dark:text-red-200';
                  }

                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleChooseOption(idx)}
                      className={`w-full text-left p-4 rounded-xl border text-sm leading-relaxed transition-colors cursor-pointer ${style}`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>

              {selectedOption !== null && (
                <div className="pt-2 space-y-4 border-t border-warm-200 dark:border-warm-800">
                  <p className="text-sm text-warm-700 dark:text-warm-300 leading-relaxed">
                    <strong className="text-warm-900 dark:text-warm-100">Пояснение:</strong>{' '}
                    {currentQuiz.answer}
                  </p>
                  <button
                    type="button"
                    onClick={handleNextQuiz}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-flame-700 hover:bg-flame-800 dark:bg-flame-500 dark:text-warm-950 dark:hover:bg-flame-400 rounded-lg cursor-pointer"
                  >
                    {quizIndex + 1 >= INTERVIEW_QUESTIONS.length ? 'Показать результат' : 'Следующий вопрос'}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4 text-center py-6">
              <div className="font-display text-4xl font-bold text-flame-700 dark:text-flame-400 tabular-nums">
                {score} / {INTERVIEW_QUESTIONS.length}
              </div>
              <h2 className="font-display text-xl font-semibold text-warm-900 dark:text-warm-100">
                Тест завершён
              </h2>
              <p className="text-sm text-warm-600 dark:text-warm-400 max-w-md mx-auto">
                {score >= 12
                  ? 'Отличный результат! Вы уверенно объясните архитектуру и решения безопасности NetGuard на собеседовании.'
                  : 'Хороший старт! Вернитесь во вкладку «Карточки», повторите сложные темы и попробуйте снова.'}
              </p>
              <button
                type="button"
                onClick={handleRestartQuiz}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-flame-700 hover:bg-flame-800 dark:bg-flame-500 dark:text-warm-950 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Пройти ещё раз</span>
              </button>
            </div>
          )}
        </div>
      )}

      {mode === 'notes' && (
        <PersonalNotes draft={noteDraft} />
      )}
    </div>
  );
}
