import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Loader2,
  ScanFace,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatAuditMarkdown, runFaceAudit } from '../../services/geminiHealthService';
import { todayIsoDate } from '../profile/profileStorage';
import { ObsidianPanel } from '../ui/ObsidianUI';
import { BiometricHudVerdict } from './BiometricHudVerdict';
import { GeminiApiModal } from './GeminiApiModal';
import {
  blobToBase64,
  currentWeekKey,
  deleteFacePhoto,
  listFacePhotos,
  saveFacePhoto,
  type FaceAngle,
  type FacePhotoRecord,
} from './healthPhotoDb';
import { getTodayLog, type FaceAuditRecord, type HealthState } from './healthStorage';

interface FaceAestheticsProps {
  state: HealthState;
  onUpdateState: (updater: (prev: HealthState) => HealthState) => void;
  onSaveAuditNote?: (title: string, markdown: string) => Promise<void>;
  onLogHealthAction?: (label: string) => void;
}

const ANGLE_META: Record<FaceAngle, { label: string; hint: string }> = {
  front: { label: 'Фас', hint: 'Симметрия, отёки под глазами, щёки' },
  left: { label: 'Профиль слева', hint: 'Угол челюсти, положение шеи' },
  right: { label: 'Профиль справа', hint: 'Симметрия овала и затылка' },
};

export function FaceAesthetics({
  state,
  onUpdateState,
  onSaveAuditNote,
  onLogHealthAction,
}: FaceAestheticsProps) {
  const [photos, setPhotos] = useState<FacePhotoRecord[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [uploadAngle, setUploadAngle] = useState<FaceAngle>('front');
  const [selectedPhotoId, setSelectedPhotoId] = useState<string>('');
  const [beforeId, setBeforeId] = useState<string>('');
  const [afterId, setAfterId] = useState<string>('');
  const [sliderPos, setSliderPos] = useState<number>(50);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState('');
  const [noteMessage, setNoteMessage] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const auditAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!analyzing) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [analyzing]);

  const today = getTodayLog(state, todayIsoDate());
  const latestAudit = state.audits[0];

  const reloadPhotos = async () => {
    try {
      const list = await listFacePhotos();
      setPhotos(list);
      if (list.length > 0 && !selectedPhotoId) setSelectedPhotoId(list[0].id);
      if (list.length >= 2) {
        if (!beforeId) setBeforeId(list[list.length - 1].id);
        if (!afterId) setAfterId(list[0].id);
      } else if (list.length === 1) {
        if (!beforeId) setBeforeId(list[0].id);
        if (!afterId) setAfterId(list[0].id);
      }
    } catch {
      setError('Не удалось прочитать локальное хранилище фото IndexedDB.');
    }
  };

  useEffect(() => {
    void reloadPhotos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const nextUrls: Record<string, string> = {};
    for (const photo of photos) {
      nextUrls[photo.id] = URL.createObjectURL(photo.blob);
    }
    setUrls(nextUrls);
    return () => {
      for (const url of Object.values(nextUrls)) URL.revokeObjectURL(url);
    };
  }, [photos]);

  const selectedPhoto = useMemo(
    () => photos.find((p) => p.id === selectedPhotoId) ?? photos[0],
    [photos, selectedPhotoId],
  );
  const beforePhoto = useMemo(() => photos.find((p) => p.id === beforeId), [photos, beforeId]);
  const afterPhoto = useMemo(() => photos.find((p) => p.id === afterId), [photos, afterId]);

  const handleUpload = async (file: File) => {
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Загрузите изображение в формате JPEG, PNG или WebP.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setError('Размер фото не должен превышать 6 МБ.');
      return;
    }
    const week = currentWeekKey();
    const record: FacePhotoRecord = {
      id: crypto.randomUUID(),
      weekKey: week,
      label: `${todayIsoDate()} · ${ANGLE_META[uploadAngle].label}`,
      angle: uploadAngle,
      mimeType: file.type,
      blob: file,
      createdAt: Date.now(),
    };
    try {
      await saveFacePhoto(record);
      const next = await listFacePhotos();
      setPhotos(next);
      setSelectedPhotoId(record.id);
      if (next.length === 1) {
        setBeforeId(record.id);
        setAfterId(record.id);
      } else {
        setAfterId(record.id);
        if (!beforeId) setBeforeId(next[next.length - 1].id);
      }
      onLogHealthAction?.(`Чек-ин лица: ${ANGLE_META[uploadAngle].label}`);
    } catch {
      setError('Ошибка сохранения снимка в IndexedDB.');
    }
  };

  const removePhoto = async (id: string) => {
    try {
      await deleteFacePhoto(id);
      const next = await listFacePhotos();
      setPhotos(next);
      if (selectedPhotoId === id) setSelectedPhotoId(next[0]?.id ?? '');
      if (beforeId === id) setBeforeId(next[0]?.id ?? '');
      if (afterId === id) setAfterId(next[0]?.id ?? '');
    } catch {
      setError('Не удалось удалить снимок.');
    }
  };

  const prepareImageForAudit = async (blob: Blob, fallbackMime: string): Promise<{ base64: string; mimeType: string }> => {
    try {
      const bitmap = await createImageBitmap(blob);
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      if (scale === 1 && blob.size <= 700 * 1024) {
        bitmap.close();
        return { base64: await blobToBase64(blob), mimeType: fallbackMime };
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        bitmap.close();
        return { base64: await blobToBase64(blob), mimeType: fallbackMime };
      }
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
      const comma = dataUrl.indexOf(',');
      return { base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl, mimeType: 'image/jpeg' };
    } catch {
      return { base64: await blobToBase64(blob), mimeType: fallbackMime };
    }
  };

  const launchAudit = async () => {
    if (!selectedPhoto || analyzing) return;
    setError('');
    setNoteMessage('');
    setAnalyzing(true);
    const controller = new AbortController();
    auditAbortRef.current = controller;
    try {
      const { base64, mimeType } = await prepareImageForAudit(selectedPhoto.blob, selectedPhoto.mimeType);
      const audit = await runFaceAudit({
        photoId: selectedPhoto.id,
        weekKey: selectedPhoto.weekKey,
        angle: selectedPhoto.angle,
        imageBase64: base64,
        mimeType,
        strictness: state.strictness,
        saltyNight: today.saltyNight,
        signal: controller.signal,
      });
      onUpdateState((prev) => ({
        ...prev,
        audits: [audit, ...prev.audits.slice(0, 29)],
      }));
      onLogHealthAction?.(`AI-аудит лица: ${audit.overallScore.toFixed(1)}/10`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка AI-аудита.');
    } finally {
      auditAbortRef.current = null;
      setAnalyzing(false);
    }
  };

  const cancelAudit = () => {
    auditAbortRef.current?.abort();
  };

  const togglePlanTask = (auditId: string, taskIndex: number) => {
    onUpdateState((prev) => ({
      ...prev,
      audits: prev.audits.map((item) => {
        if (item.id !== auditId) return item;
        if (item.ascendProtocol && item.ascendProtocol.length > 0) {
          return {
            ...item,
            ascendProtocol: item.ascendProtocol.map((step, i) =>
              i === taskIndex ? { ...step, done: !step.done } : step,
            ),
            sevenDayPlan: item.sevenDayPlan.map((task, i) =>
              i === taskIndex ? { ...task, done: !task.done } : task,
            ),
          };
        }
        return {
          ...item,
          sevenDayPlan: item.sevenDayPlan.map((task, i) =>
            i === taskIndex ? { ...task, done: !task.done } : task,
          ),
        };
      }),
    }));
  };

  const saveAuditToNotes = async (audit: FaceAuditRecord) => {
    if (!onSaveAuditNote) return;
    setNoteMessage('');
    try {
      const title = `Аудит лица ${audit.analyzedAt.slice(0, 10)} (${audit.weekKey})`;
      await onSaveAuditNote(title, formatAuditMarkdown(audit));
      setNoteMessage('Вердикт сохранён в Заметки → Здоровье/Аудиты лица.');
    } catch {
      setNoteMessage('Не удалось сохранить заметку.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Live salty-night sync warning */}
      {today.saltyNight && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-500/45 bg-rose-500/10 px-4 py-3 text-sm text-rose-800 dark:text-rose-200">
          <AlertTriangle size={18} className="shrink-0 mt-0.5 text-rose-500" aria-hidden="true" />
          <div>
            <strong>Синхронизация с модулем питания:</strong> отмечено «Ел солёное на ночь». Утром высокий риск отёка под глазами и сглаженных скул — учтите это перед чек-ином и обязательно выполните утренний де-паффинг.
          </div>
        </div>
      )}

      {/* Upload + Check-in Grid */}
      <ObsidianPanel padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
              <Camera className="w-5 h-5 text-emerald-500" aria-hidden="true" />
              Еженедельные чек-ины (IndexedDB)
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              Снимки хранятся локально как Blob в базе `netguard_health_photos`, не занимая localStorage.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="ng-knowledge-button px-3 py-2 text-xs"
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            Настройки аудита
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {(['front', 'left', 'right'] as const).map((ang) => (
            <button
              key={ang}
              type="button"
              onClick={() => setUploadAngle(ang)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer ${
                uploadAngle === ang
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-800 dark:text-emerald-200'
                  : 'border-warm-300 dark:border-white/10 text-warm-700 dark:text-amber-200/75'
              }`}
            >
              {ANGLE_META[ang].label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="ng-bio-btn px-4 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ml-auto"
          >
            <Upload size={14} aria-hidden="true" />
            Загрузить фото ({ANGLE_META[uploadAngle].label})
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-label="Загрузить фото чек-ина"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void handleUpload(file);
            }}
          />
        </div>

        {photos.length === 0 ? (
          <div className="rounded-xl border border-dashed border-warm-300 dark:border-emerald-500/25 p-8 text-center text-sm text-warm-600 dark:text-amber-200/70">
            Снимков пока нет. Выберите ракурс (Фас / Профиль) и загрузите фото для старта сравнения и AI-аудита.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {photos.map((photo) => {
              const active = selectedPhoto?.id === photo.id;
              return (
                <div
                  key={photo.id}
                  className={`relative rounded-xl overflow-hidden border transition-all bg-[#120E0A] ${
                    active
                      ? 'border-emerald-400 shadow-[0_0_16px_rgba(16,185,129,0.35)]'
                      : 'border-warm-300/60 dark:border-white/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedPhotoId(photo.id)}
                    className="block w-full text-left cursor-pointer"
                  >
                    <div className="aspect-[3/4] w-full bg-black/40 overflow-hidden">
                      {urls[photo.id] && (
                        <img
                          src={urls[photo.id]}
                          alt={photo.label}
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="px-2.5 py-2 space-y-0.5">
                      <div className="font-mono text-[10px] text-emerald-300">{photo.weekKey}</div>
                      <div className="text-[11px] font-semibold text-amber-50 truncate">
                        {ANGLE_META[photo.angle].label}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Удалить снимок ${photo.label}`}
                    onClick={() => void removePhoto(photo.id)}
                    className="absolute top-1.5 right-1.5 w-7 h-7 rounded-lg bg-black/70 text-rose-300 hover:bg-rose-500 hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </ObsidianPanel>

      {/* AI Cyber-Oracle Audit Terminal */}
      <ObsidianPanel padding="md" className="space-y-4 border-emerald-500/30">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
              <ScanFace className="w-5 h-5 text-emerald-500" aria-hidden="true" />
              AI-Агент «Cyber-Oracle»
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              Честный аудит отёчности, угла челюсти, осанки шеи и кожи. Режим:{' '}
              <strong className="text-emerald-700 dark:text-emerald-300">
                {state.strictness === 'strict' ? 'жёсткий' : 'сбалансированный'}
              </strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {analyzing && (
              <button
                type="button"
                onClick={cancelAudit}
                className="ng-knowledge-button px-3 py-2 text-xs font-semibold cursor-pointer"
              >
                Отмена
              </button>
            )}
            <button
              type="button"
              disabled={!selectedPhoto || analyzing}
              onClick={() => void launchAudit()}
              className="ng-bio-btn px-4 py-2.5 text-xs font-bold cursor-pointer inline-flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {analyzing ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={15} aria-hidden="true" />
              )}
              <span>
                {analyzing
                  ? `Сканирование… ${elapsedSec} с`
                  : 'Запустить глубокий AI-анализ фото'}
              </span>
            </button>
          </div>
        </div>

        {analyzing && (
          <div role="status" className="rounded-xl border border-amber-500/40 bg-[#120E0A] p-3.5 flex flex-col sm:flex-row sm:items-center gap-4">
            {selectedPhoto && urls[selectedPhoto.id] && (
              <div className="relative w-20 h-24 rounded-lg overflow-hidden border border-emerald-400/60 shrink-0 bg-black">
                <img src={urls[selectedPhoto.id]} alt="Сканируемый снимок" className="w-full h-full object-cover opacity-80" />
                <div className="ng-scan-laser" aria-hidden="true" />
              </div>
            )}
            <div className="space-y-1 flex-1 text-xs text-amber-100/90">
              <div className="font-mono uppercase tracking-wider text-emerald-300 font-bold">
                BIOMETRIC SCAN ACTIVE · {elapsedSec} / 45 с
              </div>
              <p className="leading-relaxed">
                Модель Gemini Vision рассчитывает 6 морфологических метрик (De-bloat, Jawline, Eyes, Midface, Posture, Skin), классификацию Tier и протокол апгрейда. Обычно занимает <strong>5–15 секунд</strong>.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-rose-500/45 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200">
            {error}
          </div>
        )}
        {noteMessage && (
          <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-200">
            {noteMessage}
          </div>
        )}

        {latestAudit ? (
          <BiometricHudVerdict
            audit={latestAudit}
            onSaveToNotes={onSaveAuditNote ? saveAuditToNotes : undefined}
            onToggleProtocolStep={togglePlanTask}
          />
        ) : (
          <p className="text-xs text-warm-600 dark:text-amber-200/70">
            Выберите загруженный снимок выше и запустите биометрический сканер. Прошлые аудиты сохраняются автоматически (история: {state.audits.length}).
          </p>
        )}
      </ObsidianPanel>

      {/* Before / After Comparison Slider */}
      {photos.length >= 2 && beforePhoto && afterPhoto && (
        <ObsidianPanel padding="md" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white">
                Сравнение «До / После»
              </h2>
              <p className="text-xs text-warm-600 dark:text-amber-200/70">
                Перетаскивайте ползунок, чтобы сравнить динамику между двумя неделями.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Снимок До"
                value={beforeId}
                onChange={(e) => setBeforeId(e.target.value)}
                className="ng-knowledge-input !w-auto !py-1.5 text-xs font-mono"
              >
                {photos.map((p) => (
                  <option key={p.id} value={p.id}>До: {p.label}</option>
                ))}
              </select>
              <select
                aria-label="Снимок После"
                value={afterId}
                onChange={(e) => setAfterId(e.target.value)}
                className="ng-knowledge-input !w-auto !py-1.5 text-xs font-mono"
              >
                {photos.map((p) => (
                  <option key={p.id} value={p.id}>После: {p.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="ng-compare-frame mx-auto max-w-[420px]">
            {urls[afterPhoto.id] && (
              <img src={urls[afterPhoto.id]} alt={`После: ${afterPhoto.label}`} className="ng-compare-img" />
            )}
            <div className="ng-compare-overlay" style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}>
              {urls[beforePhoto.id] && (
                <img src={urls[beforePhoto.id]} alt={`До: ${beforePhoto.label}`} className="ng-compare-img" />
              )}
            </div>
            <div className="ng-compare-divider" style={{ left: `${sliderPos}%` }} aria-hidden="true" />
            <span className="ng-compare-badge left-2.5">ДО · {beforePhoto.weekKey}</span>
            <span className="ng-compare-badge right-2.5">ПОСЛЕ · {afterPhoto.weekKey}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={sliderPos}
              aria-label="Позиция шторки сравнения До и После"
              onChange={(e) => setSliderPos(Number(e.target.value))}
              className="ng-compare-range"
            />
          </div>
        </ObsidianPanel>
      )}

      <GeminiApiModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        strictness={state.strictness}
        onChangeStrictness={(mode) =>
          onUpdateState((prev) => ({ ...prev, strictness: mode }))
        }
      />
    </div>
  );
}
