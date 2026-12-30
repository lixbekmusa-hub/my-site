import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FilePlus2,
  GitCompareArrows,
  Loader2,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { SseProgressEvent } from '../../services/geminiHealthService';
import type { FacePhotoRecord } from './healthPhotoDb';
import type { FaceCompareRecord, FaceCompareVerdict } from './healthStorage';

interface FaceExpertComparePanelProps {
  beforePhoto?: FacePhotoRecord;
  afterPhoto?: FacePhotoRecord;
  daysBetween: number;
  urls: Record<string, string>;
  comparisons: FaceCompareRecord[];
  running: boolean;
  elapsedSec: number;
  progress: SseProgressEvent | null;
  error: string;
  onRunCompare: (goalContext: string) => void;
  onCancel: () => void;
  onSaveToNotes?: (comp: FaceCompareRecord) => Promise<void>;
}

const VERDICT_META: Record<
  FaceCompareVerdict,
  { label: string; badge: string; border: string }
> = {
  improved: {
    label: 'Есть реальный прогресс',
    badge: 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200',
    border: 'border-emerald-500/40',
  },
  no_change: {
    label: 'Без существенных изменений',
    badge: 'bg-amber-500/20 border-amber-400/60 text-amber-200',
    border: 'border-amber-500/35',
  },
  regressed: {
    label: 'Заметен откат',
    badge: 'bg-rose-500/20 border-rose-400/60 text-rose-200',
    border: 'border-rose-500/40',
  },
  inconclusive: {
    label: 'Недостаточно сопоставимо',
    badge: 'bg-sky-500/20 border-sky-400/60 text-sky-200',
    border: 'border-sky-500/40',
  },
};

export function FaceExpertComparePanel({
  beforePhoto,
  afterPhoto,
  daysBetween,
  urls,
  comparisons,
  running,
  elapsedSec,
  progress,
  error,
  onRunCompare,
  onCancel,
  onSaveToNotes,
}: FaceExpertComparePanelProps) {
  const [goalContext, setGoalContext] = useState('');
  const [selectedHistoryId, setSelectedHistoryId] = useState<string>('');
  const [noteStatus, setNoteStatus] = useState('');

  const activeComp =
    comparisons.find((c) => c.id === selectedHistoryId) ?? comparisons[0];
  const pairValid = Boolean(beforePhoto && afterPhoto && beforePhoto.id !== afterPhoto.id);

  const handleSaveNote = async (comp: FaceCompareRecord) => {
    if (!onSaveToNotes) return;
    setNoteStatus('');
    try {
      await onSaveToNotes(comp);
      setNoteStatus('Сверение сохранено в Заметки.');
    } catch {
      setNoteStatus('Не удалось сохранить заметку.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Pair Preview + Launch Controls */}
      <div className="rounded-xl border border-amber-500/25 bg-[#120E0A] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {pairValid ? (
              <div className="flex items-center gap-2">
                {urls[beforePhoto!.id] && (
                  <img
                    src={urls[beforePhoto!.id]}
                    alt="ДО"
                    className="w-12 h-16 rounded-lg object-cover border border-amber-400/45"
                  />
                )}
                <ArrowRight size={14} className="text-emerald-400" aria-hidden="true" />
                {urls[afterPhoto!.id] && (
                  <img
                    src={urls[afterPhoto!.id]}
                    alt="ПОСЛЕ"
                    className="w-12 h-16 rounded-lg object-cover border border-emerald-400/55"
                  />
                )}
                <div className="text-xs text-amber-100/90 space-y-0.5 pl-1">
                  <div className="font-bold text-white">Выбрана пара ({daysBetween} дн.)</div>
                  <div className="font-mono text-[10.5px] text-amber-200/70">
                    {new Date(beforePhoto!.createdAt).toLocaleDateString('ru-RU')} →{' '}
                    {new Date(afterPhoto!.createdAt).toLocaleDateString('ru-RU')}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-xs text-amber-200/80">
                Выберите 2 разных снимка в блоке «Сравнение ДО и ПОСЛЕ» выше.
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {running && (
              <button
                type="button"
                onClick={onCancel}
                className="ng-knowledge-button px-3 py-2 text-xs font-semibold cursor-pointer"
              >
                Отмена
              </button>
            )}
            <button
              type="button"
              disabled={!pairValid || running}
              onClick={() => onRunCompare(goalContext)}
              className="ng-bio-btn px-4 py-2 text-xs font-bold cursor-pointer inline-flex items-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {running ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <GitCompareArrows size={14} aria-hidden="true" />
              )}
              {running
                ? `Сверение ИИ… ${elapsedSec} с`
                : 'Запустить сверение эксперта от ИИ (ДО vs ПОСЛЕ)'}
            </button>
          </div>
        </div>

        <input
          type="text"
          value={goalContext}
          onChange={(e) => setGoalContext(e.target.value)}
          placeholder="Контекст/цель (необязательно): например, 7 дней де-блоата, режим сна, осанка шеи…"
          className="ng-knowledge-input !py-2 text-xs w-full"
        />

        {running && (
          <div role="status" className="font-mono text-[11px] text-emerald-300 flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
            <span>
              SSE активен · {elapsedSec} с ·{' '}
              {progress?.stage === 'generating'
                ? `генерация JSON (~${progress.approxTokens} tok)`
                : 'сравнение снимков и 3D-метрик…'}
            </span>
            <span className="text-amber-200/60">gemini-helium · keep-alive 4s</span>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/45 bg-rose-500/10 px-3.5 py-2.5 text-xs font-mono text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}
      {noteStatus && (
        <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
          {noteStatus}
        </div>
      )}

      {/* History Chips */}
      {comparisons.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {comparisons.slice(0, 6).map((c) => {
            const active = activeComp?.id === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedHistoryId(c.id)}
                className={`px-2.5 py-1 rounded-lg border font-mono text-[10px] cursor-pointer ${
                  active
                    ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200 font-bold'
                    : 'border-white/10 text-amber-200/65'
                }`}
              >
                {c.beforeDate} → {c.afterDate} ({c.deltaScore >= 0 ? '+' : ''}{c.deltaScore.toFixed(1)})
              </button>
            );
          })}
        </div>
      )}

      {/* Active Expert Verification Card */}
      {activeComp ? (
        <div className={`rounded-2xl border ${VERDICT_META[activeComp.verdict].border} bg-[#120E0A] text-[#FFFBEB] p-4 sm:p-5 space-y-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2.5 py-0.5 rounded border font-mono text-[10.5px] font-bold ${VERDICT_META[activeComp.verdict].badge}`}>
                  {VERDICT_META[activeComp.verdict].label}
                </span>
                <span className="px-2 py-0.5 rounded border border-white/15 font-mono text-[10px] text-amber-200/80">
                  Уверенность: {activeComp.confidence}%
                </span>
                <span className="font-mono text-[10px] text-amber-200/55">
                  {activeComp.beforeDate} → {activeComp.afterDate} ({activeComp.daysBetween} дн.)
                </span>
              </div>
              <h4 className="font-display text-base font-extrabold text-[#FEF08A]">
                {activeComp.headline}
              </h4>
            </div>

            <div className="flex items-center gap-3">
              <div className="text-right font-mono">
                <div className="text-[9.5px] uppercase text-amber-200/55">Балл ДО → ПОСЛЕ</div>
                <div className="text-lg font-black tabular-nums">
                  <span className="text-amber-100/80">{activeComp.overallScoreBefore.toFixed(1)}</span>
                  <span className="mx-1 text-amber-300/60">→</span>
                  <span className="text-emerald-300">{activeComp.overallScoreAfter.toFixed(1)}</span>
                  <span className={`ml-1.5 text-xs ${activeComp.deltaScore >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                    ({activeComp.deltaScore >= 0 ? '+' : ''}{activeComp.deltaScore.toFixed(1)})
                  </span>
                </div>
              </div>
              {onSaveToNotes && (
                <button
                  type="button"
                  onClick={() => void handleSaveNote(activeComp)}
                  title="Сохранить сверение в Заметки"
                  className="p-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                >
                  <FilePlus2 size={15} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <p className="text-sm leading-relaxed text-amber-50/92">{activeComp.summary}</p>

          {/* Shooting Conditions Verification */}
          <div className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
            activeComp.shootingConditions.comparable
              ? 'border-emerald-500/30 bg-emerald-500/8'
              : 'border-amber-400/50 bg-amber-500/12'
          }`}>
            <div className="font-mono text-[10px] uppercase tracking-wider font-bold flex items-center gap-1.5">
              {activeComp.shootingConditions.comparable ? (
                <CheckCircle2 size={13} className="text-emerald-400" aria-hidden="true" />
              ) : (
                <AlertTriangle size={13} className="text-amber-300" aria-hidden="true" />
              )}
              <span>
                Условия съёмки: {activeComp.shootingConditions.comparable ? 'сопоставимы' : 'есть искажения (низкая сопоставимость)'}
              </span>
            </div>
            <div className="text-amber-100/85"><strong>Свет:</strong> {activeComp.shootingConditions.lightingDeltaNote}</div>
            <div className="text-amber-100/85"><strong>Поза/ракурс:</strong> {activeComp.shootingConditions.poseDeltaNote}</div>
            {activeComp.shootingConditions.warning && (
              <div className="text-amber-200 font-semibold pt-1">⚠ {activeComp.shootingConditions.warning}</div>
            )}
          </div>

          {/* 6-row Metrics Delta */}
          {activeComp.metricsDelta.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {activeComp.metricsDelta.map((m) => (
                <div key={m.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{m.name}</span>
                    <span
                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold tabular-nums ${
                        m.status === 'improved'
                          ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                          : m.status === 'worsened'
                            ? 'border-rose-400/45 bg-rose-500/15 text-rose-300'
                            : 'border-white/15 bg-white/5 text-amber-200/75'
                      }`}
                    >
                      {m.status === 'improved' ? <TrendingUp size={10} /> : m.status === 'worsened' ? <TrendingDown size={10} /> : null}
                      {m.beforeScore.toFixed(1)} → {m.afterScore.toFixed(1)} ({m.delta >= 0 ? '+' : ''}{m.delta.toFixed(1)})
                    </span>
                  </div>
                  <p className="text-[11px] leading-snug text-amber-100/80">{m.observation}</p>
                </div>
              ))}
            </div>
          )}

          {/* Key Changes */}
          {activeComp.keyChanges.length > 0 && (
            <div className="space-y-2">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-amber-300">
                Ключевые изменения
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {activeComp.keyChanges.map((kc, idx) => (
                  <div key={`${kc.area}-${idx}`} className="rounded-xl border border-amber-500/25 bg-[#18120C] p-3 text-xs space-y-1">
                    <div className="font-bold text-[#FEF08A]">{kc.area}</div>
                    <div className="text-amber-50/90">{kc.change}</div>
                    <div className="text-[11px] text-amber-200/70">Причина: {kc.likelyCause}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Next Steps */}
          {activeComp.nextSteps.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-emerald-300 inline-flex items-center gap-1.5">
                <Sparkles size={12} aria-hidden="true" />
                Рекомендации до следующего чек-ина
              </div>
              <ul className="space-y-1 text-xs text-amber-50/90 list-disc pl-5">
                {activeComp.nextSteps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="text-[10px] font-mono text-amber-200/45 pt-1 border-t border-white/[0.06]">
            Сверение носит эстетический и бытовой характер и не является медицинским диагнозом.
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-amber-500/25 p-6 text-center text-xs text-amber-200/70">
          Экспертных сверений пока нет. Выберите 2 снимка выше и нажмите «Запустить сверение эксперта от ИИ».
        </div>
      )}
    </div>
  );
}
