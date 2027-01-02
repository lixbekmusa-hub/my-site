import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  FilePlus2,
  GitCompareArrows,
  Loader2,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { SseProgressEvent } from '../../services/geminiHealthService';
import {
  getPhotoDateKey,
  type FaceAngle,
  type FacePhotoDayGroup,
  type FacePhotoRecord,
} from './healthPhotoDb';
import type { FaceCompareRecord, FaceCompareVerdict } from './healthStorage';

export type AngleSlotMap = Partial<Record<FaceAngle, FacePhotoRecord>>;

interface FaceExpertComparePanelProps {
  dayGroups: FacePhotoDayGroup[];
  beforeDateKey: string;
  afterDateKey: string;
  onChangeBeforeDateKey: (dateKey: string) => void;
  onChangeAfterDateKey: (dateKey: string) => void;
  beforeSlots: AngleSlotMap;
  afterSlots: AngleSlotMap;
  daysBetween: number;
  urls: Record<string, string>;
  comparisons: FaceCompareRecord[];
  running: boolean;
  elapsedSec: number;
  progress: SseProgressEvent | null;
  error: string;
  onFillNearestSlot: (side: 'before' | 'after', angle: FaceAngle) => void;
  onClearSlotOverride: (side: 'before' | 'after', angle: FaceAngle) => void;
  onUploadSlot: (side: 'before' | 'after', angle: FaceAngle, file: File) => Promise<void>;
  onRunCompare: (goalContext: string) => void;
  onCancel: () => void;
  onSaveToNotes?: (comp: FaceCompareRecord) => Promise<void>;
}

const ANGLES: FaceAngle[] = ['front', 'left', 'right'];

const ANGLE_META: Record<FaceAngle, { label: string; apiLabel: string }> = {
  front: { label: 'Фас', apiLabel: 'FRONT' },
  left: { label: 'Слева', apiLabel: 'LEFT' },
  right: { label: 'Справа', apiLabel: 'RIGHT' },
};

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
  dayGroups,
  beforeDateKey,
  afterDateKey,
  onChangeBeforeDateKey,
  onChangeAfterDateKey,
  beforeSlots,
  afterSlots,
  daysBetween,
  urls,
  comparisons,
  running,
  elapsedSec,
  progress,
  error,
  onFillNearestSlot,
  onClearSlotOverride,
  onUploadSlot,
  onRunCompare,
  onCancel,
  onSaveToNotes,
}: FaceExpertComparePanelProps) {
  const [goalContext, setGoalContext] = useState('');
  const [selectedHistoryId, setSelectedHistoryId] = useState<string>('');
  const [noteStatus, setNoteStatus] = useState('');
  const uploadTargetRef = useRef<{ side: 'before' | 'after'; angle: FaceAngle } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeComp =
    comparisons.find((c) => c.id === selectedHistoryId) ?? comparisons[0];

  const beforeFilledCount = ANGLES.filter((a) => Boolean(beforeSlots[a])).length;
  const afterFilledCount = ANGLES.filter((a) => Boolean(afterSlots[a])).length;
  const totalFilled = beforeFilledCount + afterFilledCount;
  const canLaunch = beforeFilledCount > 0 && afterFilledCount > 0;

  const missingLabels = useMemo(() => {
    const out: string[] = [];
    for (const ang of ANGLES) {
      if (!beforeSlots[ang]) out.push(`ДО · ${ANGLE_META[ang].label}`);
    }
    for (const ang of ANGLES) {
      if (!afterSlots[ang]) out.push(`ПОСЛЕ · ${ANGLE_META[ang].label}`);
    }
    return out;
  }, [beforeSlots, afterSlots]);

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

  const triggerSlotUpload = (side: 'before' | 'after', angle: FaceAngle) => {
    uploadTargetRef.current = { side, angle };
    fileInputRef.current?.click();
  };

  const renderSlotCard = (side: 'before' | 'after', angle: FaceAngle, photo?: FacePhotoRecord) => {
    const targetDay = side === 'before' ? beforeDateKey : afterDateKey;
    const isFromOtherDay = photo && targetDay && getPhotoDateKey(photo) !== targetDay;
    const accentBorder = side === 'before' ? 'border-amber-400/50' : 'border-emerald-400/55';
    const labelColor = side === 'before' ? 'text-amber-300' : 'text-emerald-300';

    return (
      <div
        key={`${side}-${angle}`}
        className={`relative rounded-xl overflow-hidden border bg-[#0D0A07] flex flex-col ${
          photo ? accentBorder : 'border-dashed border-white/15'
        }`}
      >
        <div className="aspect-[3/4] w-full bg-black/50 relative overflow-hidden">
          {photo && urls[photo.id] ? (
            <>
              <img
                src={urls[photo.id]}
                alt={`${side === 'before' ? 'ДО' : 'ПОСЛЕ'} ${ANGLE_META[angle].label}`}
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                aria-label={`Очистить слот ${side === 'before' ? 'ДО' : 'ПОСЛЕ'} ${ANGLE_META[angle].label}`}
                onClick={() => onClearSlotOverride(side, angle)}
                className="absolute top-1 right-1 w-6 h-6 rounded-md bg-black/75 text-amber-200 hover:bg-rose-500 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={12} aria-hidden="true" />
              </button>
              {photo.biometrics3D && (
                <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-sky-500/80 font-mono text-[8px] font-bold text-white">
                  3D
                </span>
              )}
              {isFromOtherDay && (
                <span className="absolute bottom-1 left-1 right-1 px-1 py-0.5 rounded bg-amber-500/85 font-mono text-[8.5px] font-bold text-black text-center truncate">
                  из {getPhotoDateKey(photo)}
                </span>
              )}
            </>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-2 text-center">
              <span className="text-[10px] font-mono text-amber-200/50">Нет фото</span>
              <button
                type="button"
                onClick={() => onFillNearestSlot(side, angle)}
                className="w-full px-1.5 py-1 rounded-md border border-amber-400/35 bg-amber-500/10 hover:bg-amber-500/20 text-[9.5px] font-semibold text-amber-200 cursor-pointer inline-flex items-center justify-center gap-1"
              >
                <Wand2 size={10} aria-hidden="true" />
                Из ближайшего
              </button>
              <button
                type="button"
                onClick={() => triggerSlotUpload(side, angle)}
                className="w-full px-1.5 py-1 rounded-md border border-white/15 bg-white/5 hover:bg-white/10 text-[9.5px] font-semibold text-amber-100/80 cursor-pointer inline-flex items-center justify-center gap-1"
              >
                <Upload size={10} aria-hidden="true" />
                Загрузить
              </button>
            </div>
          )}
        </div>
        <div className="px-2 py-1.5 flex items-center justify-between gap-1 bg-[#16110C]">
          <span className={`font-mono text-[9.5px] font-bold uppercase ${labelColor}`}>
            {ANGLE_META[angle].label}
          </span>
          <button
            type="button"
            title={`Загрузить другое фото (${ANGLE_META[angle].label})`}
            onClick={() => triggerSlotUpload(side, angle)}
            className="text-amber-200/55 hover:text-emerald-300 cursor-pointer"
          >
            <Upload size={11} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-label="Загрузить фото в слот сравнения"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const target = uploadTargetRef.current;
          e.target.value = '';
          if (file && target) {
            void onUploadSlot(target.side, target.angle, file);
          }
        }}
      />

      {/* 6-Photo Day Selectors & 3+3 Thumbnail Grid */}
      <div className="rounded-xl border border-amber-500/25 bg-[#120E0A] p-4 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-4 items-stretch">
          {/* Day BEFORE */}
          <div className="rounded-xl border border-amber-500/30 bg-[#18120C] p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase text-amber-300">
                <Calendar size={13} aria-hidden="true" />
                День ДО ({beforeFilledCount}/3)
              </label>
              <select
                value={beforeDateKey}
                onChange={(e) => onChangeBeforeDateKey(e.target.value)}
                className="rounded-lg border border-amber-500/35 bg-[#0D0A07] px-2.5 py-1 text-[11px] font-mono text-amber-100 cursor-pointer"
                aria-label="Выбрать День ДО"
              >
                {dayGroups.length === 0 && <option value="">Нет снимков</option>}
                {dayGroups.map((g) => (
                  <option key={`b-${g.dateKey}`} value={g.dateKey}>
                    {g.dateKey} ({g.count}/3{g.has3D ? ' · 3D' : ''})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {ANGLES.map((ang) => renderSlotCard('before', ang, beforeSlots[ang]))}
            </div>
          </div>

          <div className="hidden lg:flex flex-col items-center justify-center gap-1 px-1 text-center">
            <ArrowRight size={18} className="text-emerald-400" aria-hidden="true" />
            <span className="font-mono text-[10px] font-bold text-amber-200/80 whitespace-nowrap">
              {daysBetween} дн.
            </span>
            <span className="font-mono text-[9.5px] text-emerald-300/80 whitespace-nowrap">
              {totalFilled}/6 фото
            </span>
          </div>

          {/* Day AFTER */}
          <div className="rounded-xl border border-emerald-500/30 bg-[#18120C] p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase text-emerald-300">
                <Calendar size={13} aria-hidden="true" />
                День ПОСЛЕ ({afterFilledCount}/3)
              </label>
              <select
                value={afterDateKey}
                onChange={(e) => onChangeAfterDateKey(e.target.value)}
                className="rounded-lg border border-emerald-500/35 bg-[#0D0A07] px-2.5 py-1 text-[11px] font-mono text-emerald-100 cursor-pointer"
                aria-label="Выбрать День ПОСЛЕ"
              >
                {dayGroups.length === 0 && <option value="">Нет снимков</option>}
                {dayGroups.map((g) => (
                  <option key={`a-${g.dateKey}`} value={g.dateKey}>
                    {g.dateKey} ({g.count}/3{g.has3D ? ' · 3D' : ''})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {ANGLES.map((ang) => renderSlotCard('after', ang, afterSlots[ang]))}
            </div>
          </div>
        </div>

        {/* Missing Angles Warning */}
        {missingLabels.length > 0 && (
          <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100 flex items-start gap-2.5">
            <AlertTriangle size={15} className="text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <strong>Не хватает {missingLabels.length} ракурс(а/ов) до полного сета 6 фото:</strong>{' '}
              <span className="text-amber-200/90">{missingLabels.join(', ')}.</span>{' '}
              {canLaunch
                ? 'Можно подставить фото кнопками в пустых слотах или запустить сверку по доступным ракурсам (уверенность ИИ будет ниже).'
                : 'Нужно минимум по 1 снимку в Дне ДО и в Дне ПОСЛЕ.'}
            </div>
          </div>
        )}

        {/* Goal Context + Launch Button */}
        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
          <input
            type="text"
            value={goalContext}
            onChange={(e) => setGoalContext(e.target.value)}
            placeholder="Контекст/цель (необязательно): например, 7 дней де-блоата, режим сна, осанка шеи…"
            className="ng-knowledge-input !py-2 text-xs flex-1"
          />
          <div className="flex items-center gap-2 shrink-0">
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
              disabled={!canLaunch || running}
              onClick={() => onRunCompare(goalContext)}
              className="ng-bio-btn px-4 py-2 text-xs font-bold cursor-pointer inline-flex items-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {running ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <GitCompareArrows size={14} aria-hidden="true" />
              )}
              {running
                ? `Сверка ИИ… ${elapsedSec} с`
                : `Сравнить ${totalFilled} фото (ДО vs ПОСЛЕ)`}
            </button>
          </div>
        </div>

        {running && (
          <div role="status" className="font-mono text-[11px] text-emerald-300 flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
            <span>
              SSE активен · {elapsedSec} с ·{' '}
              {progress?.stage === 'generating'
                ? `генерация JSON (~${progress.approxTokens} tok)`
                : `анализ ${totalFilled} фото (сжатие ≤896px) и 3D-дельты…`}
            </span>
            <span className="text-amber-200/70">
              {progress?.provider ? progress.provider.toUpperCase() : 'GEMINI'}
              {progress?.model ? ` · ${progress.model}` : ''}
              {progress?.keyLabel ? ` · ${progress.keyLabel}` : ''}
              {' · keep-alive 4s'}
            </span>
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
                {c.anglesCount ? ` · ${c.anglesCount}/6` : ''}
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
                {activeComp.anglesCount !== undefined && (
                  <span className="px-2 py-0.5 rounded border border-sky-400/40 bg-sky-500/15 font-mono text-[10px] text-sky-200">
                    {activeComp.anglesCount}/6 фото
                  </span>
                )}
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
                  title="Сохранить сверку в Заметки"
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
          Экспертных сверений пока нет. Выберите День ДО и День ПОСЛЕ (3 + 3 ракурса) и запустите сверку от `gemini-helium`.
        </div>
      )}
    </div>
  );
}
