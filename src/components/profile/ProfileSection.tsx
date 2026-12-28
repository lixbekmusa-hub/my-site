import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Flame,
  Lock,
  Pencil,
  Shield,
  Sparkles,
  Check,
  Clock,
  Calendar,
} from 'lucide-react';
import { READY_LESSONS, type LessonSectionId } from '../../data/curriculumRegistry';
import { INTERVIEW_QUESTIONS } from '../../data/learningContent';
import { listNotesLibrary, subscribeNotes } from '../../features/notes/notesStore';
import { noteMarkup } from '../../features/notes/wikiLinks';
import { CircularProgressRing, ObsidianPanel } from '../ui/ObsidianUI';
import { ActivityHeatmap } from './ActivityHeatmap';
import { SkillRadar } from './SkillRadar';
import {
  computeBodyRadarAxes,
  computeCyberAthleteBonus,
  computeHealthAchievements,
  type HealthState,
} from '../health/healthStorage';
import {
  computeAchievements,
  computeCurrentStreak,
  computeRank,
  computeSkillAxes,
  todayIsoDate,
  type ProfileData,
} from './profileStorage';

interface ProfileSectionProps {
  profile: ProfileData;
  healthState: HealthState;
  onUpdateProfile: (patch: Partial<ProfileData>) => void;
  studyDoneIds: readonly string[];
  masteredIds: readonly number[];
  checkedIds: readonly string[];
  totalChecklistSteps: number;
}

const SECTION_LABELS: Record<LessonSectionId, string> = {
  networks: 'Сети',
  cybersec: 'Безопасность',
  linux: 'Linux',
  code: 'Код',
  devops: 'DevOps',
};

export function ProfileSection({
  profile,
  healthState,
  onUpdateProfile,
  studyDoneIds,
  masteredIds,
  checkedIds,
  totalChecklistSteps,
}: ProfileSectionProps) {
  const [notesCount, setNotesCount] = useState(0);
  const [linkedNotesCount, setLinkedNotesCount] = useState(0);
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(profile.displayName);
  const [dateDraft, setDateDraft] = useState(profile.startDate);
  const [hoursDraft, setHoursDraft] = useState(String(profile.extraHours));

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void listNotesLibrary().then(
        (lib) => {
          if (!active) return;
          setNotesCount(lib.notes.length);
          setLinkedNotesCount(
            lib.notes.filter((note) => noteMarkup(note.body).links.length > 0).length,
          );
        },
        () => {
          // Keep previous counts if IndexedDB is temporarily unavailable.
        },
      );
    };
    const unsubscribe = subscribeNotes(refresh);
    refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const doneLessonsCount = READY_LESSONS.filter((l) => studyDoneIds.includes(l.id)).length;
  const studyActiveToday = (profile.dailyActivity[todayIsoDate()]?.lessons ?? 0) > 0;
  const cyberBonus = useMemo(
    () => computeCyberAthleteBonus(healthState, studyActiveToday),
    [healthState, studyActiveToday],
  );
  const rawExp =
    doneLessonsCount * 100 +
    masteredIds.length * 45 +
    checkedIds.length * 30 +
    notesCount * 25 +
    profile.simulatorRuns * 20;
  const totalExp = Math.round(rawExp * cyberBonus.multiplier);

  const rank = useMemo(() => computeRank(totalExp), [totalExp]);
  const streakDays = useMemo(
    () => computeCurrentStreak(profile.dailyActivity),
    [profile.dailyActivity],
  );
  const estimatedHours = Math.max(
    0,
    Math.round((doneLessonsCount * 0.25 + masteredIds.length * 0.1 + notesCount * 0.15 + profile.extraHours) * 10) / 10,
  );

  const skillAxes = useMemo(
    () =>
      computeSkillAxes(
        READY_LESSONS,
        studyDoneIds,
        masteredIds.length,
        INTERVIEW_QUESTIONS.length,
      ),
    [studyDoneIds, masteredIds.length],
  );
  const bodyAxes = useMemo(() => computeBodyRadarAxes(healthState), [healthState]);

  const nightSession = useMemo(() => {
    const hour = new Date().getHours();
    return hour >= 0 && hour < 5;
  }, []);

  const achievements = useMemo(() => {
    const base = computeAchievements({
      lessons: READY_LESSONS,
      completedLessonIds: studyDoneIds,
      notesCount,
      linkedNotesCount,
      simulatorRuns: profile.simulatorRuns,
      quizSuccessStreak: profile.quizSuccessStreak,
      streakDays,
      nightSession,
    });
    const healthBadges = computeHealthAchievements(healthState);
    return [...base, ...healthBadges];
  }, [
    studyDoneIds,
    notesCount,
    linkedNotesCount,
    profile.simulatorRuns,
    profile.quizSuccessStreak,
    streakDays,
    nightSession,
    healthState,
  ]);

  const overallPercent = Math.round(
    ((doneLessonsCount + masteredIds.length + checkedIds.length) /
      Math.max(1, READY_LESSONS.length + INTERVIEW_QUESTIONS.length + totalChecklistSteps)) *
      100,
  );

  const categoryBreakdown = useMemo(() => {
    const sections: LessonSectionId[] = ['networks', 'cybersec', 'linux', 'code', 'devops'];
    return sections.map((sec) => {
      const items = READY_LESSONS.filter((l) => l.section === sec);
      const done = items.filter((l) => studyDoneIds.includes(l.id)).length;
      return { sec, label: SECTION_LABELS[sec], done, total: items.length };
    });
  }, [studyDoneIds]);

  const unlockedCount = achievements.filter((a) => a.unlocked).length;

  const saveEdit = () => {
    const parsedHours = Number.parseFloat(hoursDraft.replace(',', '.'));
    onUpdateProfile({
      displayName: nameDraft.trim().slice(0, 48) || 'Страж сети',
      startDate: /^\d{4}-\d{2}-\d{2}$/.test(dateDraft) ? dateDraft : profile.startDate,
      extraHours: Number.isFinite(parsedHours) && parsedHours >= 0 ? Math.min(9999, parsedHours) : 0,
    });
    setEditing(false);
  };

  return (
    <div className="space-y-8">
      {/* Header / RPG Character Card */}
      <ObsidianPanel padding="lg" className="relative overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            {/* Ranked Avatar Frame */}
            <div className="relative shrink-0">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-gradient-to-br from-[#FEF08A] via-amber-500 to-flame-700 p-[3px] shadow-[0_0_28px_rgba(245,158,11,0.35)]">
                <div className="w-full h-full rounded-[13px] bg-[color:var(--ng-console)] flex flex-col items-center justify-center text-amber-300">
                  <Shield className="w-8 h-8 sm:w-9 sm:h-9" aria-hidden="true" />
                  <span className="font-mono text-[11px] font-bold text-amber-100 mt-0.5 tabular-nums">
                    LVL {rank.level}
                  </span>
                </div>
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono text-flame-700 dark:text-amber-300">
                <span>{rank.badge}</span>
                <span aria-hidden="true">·</span>
                <span>{rank.title}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-warm-900 dark:text-white truncate">
                {profile.displayName}
              </h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-warm-600 dark:text-amber-200/80 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-flame-600 dark:text-amber-400" aria-hidden="true" />
                  В строю подряд: <strong className="text-warm-900 dark:text-amber-100">{streakDays} дн.</strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-flame-600 dark:text-amber-400" aria-hidden="true" />
                  За учёбой: <strong className="text-warm-900 dark:text-amber-100">{estimatedHours} ч.</strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-flame-600 dark:text-amber-400" aria-hidden="true" />
                  Старт: <strong className="text-warm-900 dark:text-amber-100">{profile.startDate}</strong>
                </span>
              </div>
              <div
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                  cyberBonus.active
                    ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                    : 'border-warm-300/70 dark:border-white/10 bg-warm-100/60 dark:bg-white/[0.04] text-warm-600 dark:text-amber-200/70'
                }`}
              >
                <Sparkles size={13} className={cyberBonus.active ? 'text-emerald-400' : 'opacity-60'} aria-hidden="true" />
                <span>{cyberBonus.label}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setNameDraft(profile.displayName);
              setDateDraft(profile.startDate);
              setHoursDraft(String(profile.extraHours));
              setEditing((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl obsidian-panel text-warm-800 dark:text-amber-100 hover:border-amber-400/60 cursor-pointer shrink-0 self-start lg:self-center whitespace-nowrap"
          >
            <Pencil size={14} aria-hidden="true" />
            <span>{editing ? 'Закрыть' : 'Настроить профиль'}</span>
          </button>
        </div>

        {/* EXP Bar */}
        <div className="mt-6 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
            <span className="font-semibold text-warm-800 dark:text-amber-100">
              Опыт до уровня {rank.level + 1}
            </span>
            <span className="font-mono text-flame-700 dark:text-amber-300 font-semibold">
              {rank.exp.toLocaleString('ru-RU')} / {rank.nextLevelExp.toLocaleString('ru-RU')} EXP ({rank.progressPercent}%)
            </span>
          </div>
          <div className="ng-exp-bar" role="progressbar" aria-valuenow={rank.progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Шкала опыта">
            <div className="ng-exp-bar-fill" style={{ width: `${Math.max(3, rank.progressPercent)}%` }} />
          </div>
        </div>

        {/* Inline profile settings editor */}
        {editing && (
          <div className="mt-5 pt-5 border-t border-warm-200 dark:border-amber-500/20 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <label className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/80">Имя / позывной</span>
              <input
                type="text"
                value={nameDraft}
                maxLength={48}
                onChange={(e) => setNameDraft(e.target.value)}
                className="ng-knowledge-input text-sm"
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/80">Дата старта</span>
              <input
                type="date"
                value={dateDraft}
                onChange={(e) => setDateDraft(e.target.value)}
                className="ng-knowledge-input text-sm"
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="text-warm-600 dark:text-amber-200/80">Доп. часы (оффлайн)</span>
              <input
                type="number"
                min="0"
                step="0.5"
                value={hoursDraft}
                onChange={(e) => setHoursDraft(e.target.value)}
                className="ng-knowledge-input text-sm"
              />
            </label>
            <button
              type="button"
              onClick={saveEdit}
              className="ng-primary inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Check size={15} aria-hidden="true" />
              <span>Сохранить</span>
            </button>
          </div>
        )}
      </ObsidianPanel>

      {/* Main 2-column grid: Skill Radar + Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <ObsidianPanel padding="md" className="lg:col-span-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-warm-900 dark:text-amber-100">
              Двойной радар: Разум и Тело
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70 mt-0.5">
              Янтарный контур — учёба, изумрудный — показатели из раздела «Здоровье».
            </p>
          </div>
          <SkillRadar axes={skillAxes} bodyAxes={bodyAxes} />
        </ObsidianPanel>

        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ObsidianPanel padding="md" className="flex items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs text-warm-500 dark:text-amber-200/70">Общая готовность</div>
              <div className="font-display text-3xl font-bold text-flame-700 dark:text-amber-300 tabular-nums">
                {overallPercent}%
              </div>
              <div className="text-xs text-warm-600 dark:text-amber-200/70">
                уроки, чек-лист и собеседование
              </div>
            </div>
            <CircularProgressRing percent={overallPercent} size={82} strokeWidth={6} label="Общая готовность" />
          </ObsidianPanel>

          <ObsidianPanel padding="md" className="space-y-2">
            <div className="text-xs text-warm-500 dark:text-amber-200/70">Сводка выполненного</div>
            <div className="space-y-1.5 text-sm tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-warm-700 dark:text-amber-100/85">Пройдено уроков</span>
                <strong className="font-mono text-flame-700 dark:text-amber-300">{doneLessonsCount} / {READY_LESSONS.length}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-warm-700 dark:text-amber-100/85">Чек-лист установки</span>
                <strong className="font-mono text-warm-900 dark:text-amber-100">{checkedIds.length} / {totalChecklistSteps}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-warm-700 dark:text-amber-100/85">Написано заметок</span>
                <strong className="font-mono text-warm-900 dark:text-amber-100">{notesCount}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-warm-700 dark:text-amber-100/85">Открыто ачивок</span>
                <strong className="font-mono text-emerald-700 dark:text-emerald-400">{unlockedCount} / {achievements.length}</strong>
              </div>
            </div>
          </ObsidianPanel>

          <ObsidianPanel padding="md" className="sm:col-span-2 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-warm-900 dark:text-amber-100">
                Прогресс по разделам учёбы
              </h3>
              <span className="font-mono text-xs text-warm-500 dark:text-amber-200/65 tabular-nums">
                {doneLessonsCount} / {READY_LESSONS.length}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
              {categoryBreakdown.map((item) => {
                const pct = item.total > 0 ? Math.round((item.done / item.total) * 100) : 0;
                return (
                  <div key={item.sec} className="space-y-1">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-medium text-warm-800 dark:text-amber-100">{item.label}</span>
                      <span className="font-mono text-warm-600 dark:text-amber-300/90">
                        {item.done} / {item.total} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-warm-200 dark:bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-flame-500 to-flame-300 dark:from-amber-600 dark:to-[#FEF08A] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </ObsidianPanel>
        </div>
      </div>

      {/* Heatmap & Weekday Activity */}
      <ObsidianPanel padding="md" className="space-y-3">
        <div>
          <h2 className="font-display text-lg font-bold text-warm-900 dark:text-amber-100">
            Тепловая карта активности
          </h2>
          <p className="text-xs text-warm-600 dark:text-amber-200/70 mt-0.5">
            Записывает каждый закрытый урок, шаг чек-листа и разобранный вопрос собеседования.
          </p>
        </div>
        <ActivityHeatmap dailyActivity={profile.dailyActivity} />
      </ObsidianPanel>

      {/* Achievements Hall */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold text-warm-900 dark:text-amber-100">
              Зал достижений
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70 mt-0.5">
              Открываются автоматически по мере работы с курсом, практикой и заметками.
            </p>
          </div>
          <span className="font-mono text-xs text-flame-700 dark:text-amber-300 tabular-nums">
            Разблокировано: {unlockedCount} из {achievements.length}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {achievements.map((badge) => (
            <ObsidianPanel
              key={badge.id}
              padding="sm"
              className={`flex items-start gap-3.5 transition-all ${
                badge.unlocked
                  ? 'border-amber-500/50 shadow-[0_0_22px_-6px_rgba(245,158,11,0.3)]'
                  : 'opacity-70'
              }`}
            >
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                  badge.unlocked
                    ? 'bg-gradient-to-br from-[#FEF08A] to-amber-500 text-[#1A130C] border-amber-300'
                    : 'bg-warm-200/70 dark:bg-white/[0.06] text-warm-500 dark:text-amber-200/40 border-warm-300/60 dark:border-white/[0.08]'
                }`}
              >
                {badge.unlocked ? (
                  badge.id === 'night-hacker' ? <Sparkles size={18} aria-hidden="true" /> : <Award size={18} aria-hidden="true" />
                ) : (
                  <Lock size={16} aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 space-y-1 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-warm-900 dark:text-amber-100 truncate">
                    {badge.title}
                  </h3>
                  <span className={`font-mono text-[11px] tabular-nums shrink-0 ${
                    badge.unlocked
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-warm-500 dark:text-amber-200/50'
                  }`}>
                    {badge.progressText}
                  </span>
                </div>
                <p className="text-xs text-warm-600 dark:text-amber-200/70 leading-relaxed">
                  {badge.description}
                </p>
              </div>
            </ObsidianPanel>
          ))}
        </div>
      </section>
    </div>
  );
}
