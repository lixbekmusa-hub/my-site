import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  Loader2,
  ScanFace,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AuditPhaseError,
  analyzeImagePreflight,
  formatAuditMarkdown,
  runPhase1Audit,
  runPhase2Audit,
  type SseProgressEvent,
} from '../../services/geminiHealthService';
import { detectStaticFace3D } from '../../services/faceBiometrics3D';
import { optimizeFaceImageDetailed } from '../../utils/imageOptimizer';
import { todayIsoDate } from '../profile/profileStorage';
import { ObsidianPanel } from '../ui/ObsidianUI';
import { BiometricHudVerdict } from './BiometricHudVerdict';
import { GeminiApiModal } from './GeminiApiModal';
import {
  LiveFaceScanner3D,
  type Captured3DFrame,
  type ScannerMode,
} from './LiveFaceScanner3D';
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

type PipelineStepState = 'idle' | 'active' | 'done' | 'error';

interface PipelineTelemetry {
  p0: { state: PipelineStepState; detail: string };
  p1: { state: PipelineStepState; detail: string };
  p2: { state: PipelineStepState; detail: string };
  retryNote: string;
}

const INITIAL_TELEMETRY: PipelineTelemetry = {
  p0: { state: 'idle', detail: 'Ожидание запуска' },
  p1: { state: 'idle', detail: 'Биометрия & 6 шкал' },
  p2: { state: 'idle', detail: 'Диагностика & протоколы' },
  retryNote: '',
};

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
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMode, setScannerMode] = useState<ScannerMode>('quick');
  const [analyzing, setAnalyzing] = useState(false);
  const [retryingPhase2, setRetryingPhase2] = useState(false);
  const [telemetry, setTelemetry] = useState<PipelineTelemetry>(INITIAL_TELEMETRY);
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

      // Non-blocking fallback: run static MediaPipe 3D analysis on uploaded photo
      void detectStaticFace3D(file, uploadAngle).then(async (detected) => {
        if (!detected) return;
        const enriched: FacePhotoRecord = {
          ...record,
          biometrics3D: detected.biometrics3D,
          landmarks: detected.landmarks,
        };
        try {
          await saveFacePhoto(enriched);
          const refreshed = await listFacePhotos();
          setPhotos(refreshed);
        } catch {
          // Ignore enrichment save failure; photo itself is already persisted
        }
      });
    } catch {
      setError('Ошибка сохранения снимка в IndexedDB.');
    }
  };

  const handleCaptured3DFrames = async (frames: Captured3DFrame[]) => {
    if (frames.length === 0) return;
    setError('');
    const week = currentWeekKey();
    const baseTime = Date.now();
    let frontId = '';
    try {
      for (let i = 0; i < frames.length; i += 1) {
        const frame = frames[i];
        const id = crypto.randomUUID();
        if (frame.angle === 'front' || !frontId) frontId = id;
        const rec: FacePhotoRecord = {
          id,
          weekKey: week,
          label: `${todayIsoDate()} · ${ANGLE_META[frame.angle].label} (3D)`,
          angle: frame.angle,
          mimeType: frame.mimeType,
          blob: frame.blob,
          createdAt: baseTime + i,
          biometrics3D: frame.biometrics3D,
          landmarks: frame.landmarks,
        };
        await saveFacePhoto(rec);
      }
      const next = await listFacePhotos();
      setPhotos(next);
      if (frontId) {
        setSelectedPhotoId(frontId);
        setAfterId(frontId);
        if (!beforeId && next.length > 1) setBeforeId(next[next.length - 1].id);
      }
      onLogHealthAction?.(`3D-скан сохранён (${frames.length} ракурс.)`);
      setNoteMessage(`3D-скан завершён: сохранено ${frames.length} кадр(ов) с 478 точками.`);
    } catch {
      setError('Не удалось сохранить кадры 3D-скана в IndexedDB.');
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

  const collectHealthContext7d = () => {
    const keys: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      keys.push(todayIsoDate(d));
    }
    const sleepVals = keys.map((k) => state.dailyLogs[k]?.sleepHours ?? 0).filter((h) => h > 0);
    const avgSleep7d = sleepVals.length
      ? Math.round((sleepVals.reduce((a, b) => a + b, 0) / sleepVals.length) * 10) / 10
      : 0;
    const workouts7d = keys.filter((k) => state.dailyLogs[k]?.workoutDone).length;
    return {
      saltyNight: today.saltyNight,
      waterTodayMl: today.waterMl,
      avgSleep7d,
      workouts7d,
    };
  };

  const formatStreamProgress = (ev: SseProgressEvent): string => {
    const sec = (ev.elapsedMs / 1000).toFixed(1);
    const stageText =
      ev.stage === 'generating'
        ? `поток активен · ${sec}s · ~${ev.approxTokens} tok`
        : ev.stage === 'thinking'
          ? `thinking/keep-alive · ${sec}s${ev.thoughtTicks ? ` · шагов мысли: ${ev.thoughtTicks}` : ''}`
          : `подключение SSE… ${sec}s`;
    return stageText;
  };

  const executePhase2 = async (
    targetRecord: FaceAuditRecord,
    imageBase64: string,
    mimeType: string,
    controller: AbortController,
    profilePayload?: { base64: string; mimeType: string },
  ) => {
    setTelemetry((prev) => ({
      ...prev,
      p2: { state: 'active', detail: 'Запуск SSE-потока…' },
      retryNote: '',
    }));

    try {
      const p2 = await runPhase2Audit({
        record: targetRecord,
        imageBase64,
        mimeType,
        profileImageBase64: profilePayload?.base64,
        profileMimeType: profilePayload?.mimeType,
        biometrics3D: targetRecord.biometrics3D,
        strictness: state.strictness,
        saltyNight: today.saltyNight,
        signal: controller.signal,
        onProgress: (ev) => {
          setTelemetry((prev) => ({
            ...prev,
            p2: { state: 'active', detail: formatStreamProgress(ev) },
          }));
        },
        onRetry: (attempt, err) => {
          setTelemetry((prev) => ({
            ...prev,
            retryNote: `Повтор Фазы 2 (${attempt}/2) после сбоя: ${err.message}`,
          }));
        },
      });

      onUpdateState((prev) => ({
        ...prev,
        audits: prev.audits.map((item) =>
          item.id === targetRecord.id
            ? {
                ...item,
                deepAnalysis: p2.deepAnalysis,
                systemDiagnostics: p2.systemDiagnostics,
                ascendProtocol: p2.ascendProtocol,
                groomingAdvice: p2.groomingAdvice,
                sevenDayPlan: p2.sevenDayPlan,
                phase2Status: 'complete',
                phase2Error: undefined,
              }
            : item,
        ),
      }));

      setTelemetry((prev) => ({
        ...prev,
        p2: {
          state: 'done',
          detail: `${(p2.durationMs / 1000).toFixed(1)}s · ${(p2.bytes / 1024).toFixed(1)} KB · ~${p2.approxTokens} tok`,
        },
        retryNote: '',
      }));
      onLogHealthAction?.(`Протоколы Фазы 2 готовы: ${targetRecord.overallScore.toFixed(1)}/10`);
    } catch (err: unknown) {
      const msg = err instanceof AuditPhaseError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? err.message
          : 'Ошибка Фазы 2.';
      onUpdateState((prev) => ({
        ...prev,
        audits: prev.audits.map((item) =>
          item.id === targetRecord.id
            ? {
                ...item,
                phase2Status: 'failed',
                phase2Error: msg,
              }
            : item,
        ),
      }));
      setTelemetry((prev) => ({
        ...prev,
        p2: { state: 'error', detail: msg },
      }));
    }
  };

  const launchAudit = async () => {
    if (!selectedPhoto || analyzing) return;
    setError('');
    setNoteMessage('');
    setAnalyzing(true);
    setTelemetry({
      p0: { state: 'active', detail: 'Сжатие кадра (≤1200px) и анализ яркости…' },
      p1: { state: 'idle', detail: 'Ожидание Фазы 0' },
      p2: { state: 'idle', detail: 'Ожидание Фазы 1' },
      retryNote: '',
    });

    const controller = new AbortController();
    auditAbortRef.current = controller;

    try {
      // Phase 0: client optimization + brightness/contrast preflight
      let base64: string;
      let mimeType: string;
      let width = 0;
      let height = 0;
      let bytes = selectedPhoto.blob.size;
      let dataUrl = '';

      try {
        const optimized = await optimizeFaceImageDetailed(selectedPhoto.blob, {
          maxSize: 1200,
          quality: 0.86,
        });
        base64 = optimized.base64;
        mimeType = optimized.mimeType;
        width = optimized.width;
        height = optimized.height;
        bytes = optimized.bytes;
        dataUrl = optimized.dataUrl;
      } catch {
        base64 = await blobToBase64(selectedPhoto.blob);
        mimeType = selectedPhoto.mimeType;
      }

      const preflight = await analyzeImagePreflight(
        dataUrl,
        width,
        height,
        bytes,
        collectHealthContext7d(),
      );

      // Ensure 3D biometrics exist (use saved 3D scan or run static MediaPipe fallback)
      let bio3D = selectedPhoto.biometrics3D;
      if (!bio3D) {
        setTelemetry((prev) => ({
          ...prev,
          p0: { state: 'active', detail: 'Извлечение 478 3D-точек (MediaPipe fallback)…' },
        }));
        const detected = await detectStaticFace3D(selectedPhoto.blob, selectedPhoto.angle);
        if (detected) {
          bio3D = detected.biometrics3D;
          const updatedPhoto: FacePhotoRecord = {
            ...selectedPhoto,
            biometrics3D: detected.biometrics3D,
            landmarks: detected.landmarks,
          };
          void saveFacePhoto(updatedPhoto).then(() => reloadPhotos()).catch(() => {});
        }
      }

      // Optional paired profile frame from same weekKey for better gonial/FHP assessment
      let profilePayload: { base64: string; mimeType: string } | undefined;
      if (selectedPhoto.angle === 'front') {
        const companionProfile = photos.find(
          (p) => p.weekKey === selectedPhoto.weekKey && (p.angle === 'left' || p.angle === 'right'),
        );
        if (companionProfile) {
          try {
            const profOpt = await optimizeFaceImageDetailed(companionProfile.blob, { maxSize: 960, quality: 0.8 });
            profilePayload = { base64: profOpt.base64, mimeType: profOpt.mimeType };
          } catch {
            // Optional profile image failure shouldn't block audit
          }
        }
      }

      setTelemetry((prev) => ({
        ...prev,
        p0: {
          state: 'done',
          detail: `${(preflight.durationMs / 1000).toFixed(2)}s · ${preflight.width || '?'}×${preflight.height || '?'} · ${preflight.kb} КБ · свет ${preflight.brightness}/255${bio3D ? ' · 478pt 3D ✓' : ''}${profilePayload ? ' · +профиль' : ''}`,
        },
        p1: { state: 'active', detail: bio3D ? 'Запуск ускоренного SSE (thinking: low)…' : 'Запуск SSE-потока Фазы 1…' },
      }));

      // Phase 1: Biometric Scoring & Landmarks (saved immediately upon completion!)
      const p1 = await runPhase1Audit({
        photoId: selectedPhoto.id,
        weekKey: selectedPhoto.weekKey,
        angle: selectedPhoto.angle,
        imageBase64: base64,
        mimeType,
        profileImageBase64: profilePayload?.base64,
        profileMimeType: profilePayload?.mimeType,
        biometrics3D: bio3D,
        strictness: state.strictness,
        saltyNight: today.saltyNight,
        preflight,
        signal: controller.signal,
        onProgress: (ev) => {
          setTelemetry((prev) => ({
            ...prev,
            p1: { state: 'active', detail: formatStreamProgress(ev) },
          }));
        },
      });

      // Immediately persist Phase 1 checkpoint so user sees Radar & Scores right away!
      onUpdateState((prev) => ({
        ...prev,
        audits: [p1.record, ...prev.audits.slice(0, 29)],
      }));

      setTelemetry((prev) => ({
        ...prev,
        p1: {
          state: 'done',
          detail: `${(p1.durationMs / 1000).toFixed(1)}s · ${(p1.bytes / 1024).toFixed(1)} KB · ~${p1.approxTokens} tok`,
        },
      }));
      onLogHealthAction?.(`AI-аудит Фаза 1: ${p1.record.overallScore.toFixed(1)}/10 (${p1.record.tier})`);

      // Phase 2: Deep Corrective Physiology & Protocols (failure won't erase Phase 1!)
      await executePhase2(p1.record, base64, mimeType, controller, profilePayload);
    } catch (err: unknown) {
      const msg = err instanceof AuditPhaseError
        ? `${err.code} (Фаза ${err.phase}): ${err.message}`
        : err instanceof Error
          ? err.message
          : 'Ошибка AI-аудита.';
      setError(msg);
      setTelemetry((prev) => ({
        ...prev,
        p1: prev.p1.state === 'active' ? { state: 'error', detail: msg } : prev.p1,
      }));
    } finally {
      auditAbortRef.current = null;
      setAnalyzing(false);
    }
  };

  const handleRetryPhase2 = async (audit: FaceAuditRecord) => {
    if (analyzing || retryingPhase2) return;
    const sourcePhoto = photos.find((p) => p.id === audit.photoId) ?? selectedPhoto;
    if (!sourcePhoto) {
      setError('Исходный снимок для повторного запуска Фазы 2 не найден в IndexedDB.');
      return;
    }
    setError('');
    setRetryingPhase2(true);
    setAnalyzing(true);
    const controller = new AbortController();
    auditAbortRef.current = controller;
    try {
      let base64: string;
      let mimeType: string;
      try {
        const optimized = await optimizeFaceImageDetailed(sourcePhoto.blob, { maxSize: 1200, quality: 0.86 });
        base64 = optimized.base64;
        mimeType = optimized.mimeType;
      } catch {
        base64 = await blobToBase64(sourcePhoto.blob);
        mimeType = sourcePhoto.mimeType;
      }
      await executePhase2(audit, base64, mimeType, controller);
    } finally {
      auditAbortRef.current = null;
      setRetryingPhase2(false);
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
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => {
                setScannerMode('full3d');
                setScannerOpen(true);
              }}
              className="ng-bio-btn px-3.5 py-2 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
            >
              <ScanFace size={14} aria-hidden="true" />
              3D Live-сканер
            </button>
            <button
              type="button"
              onClick={() => {
                setScannerMode('trainer');
                setScannerOpen(true);
              }}
              className="px-3 py-2 text-xs font-semibold rounded-xl border border-emerald-400/45 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200 cursor-pointer inline-flex items-center gap-1.5 hover:bg-emerald-500/20"
            >
              <Activity size={14} aria-hidden="true" />
              AR-тренер
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="ng-knowledge-button px-3.5 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
            >
              <Upload size={14} aria-hidden="true" />
              Загрузить ({ANGLE_META[uploadAngle].label})
            </button>
          </div>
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
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[10px] text-emerald-300">{photo.weekKey}</span>
                        {photo.biometrics3D && (
                          <span className="px-1 rounded bg-sky-500/20 border border-sky-400/40 font-mono text-[8.5px] font-bold text-sky-200">
                            3D
                          </span>
                        )}
                      </div>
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

        {(analyzing || telemetry.p0.state !== 'idle') && (
          <div role="status" className="rounded-xl border border-amber-500/40 bg-[#120E0A] p-3.5 flex flex-col sm:flex-row sm:items-start gap-4">
            {selectedPhoto && urls[selectedPhoto.id] && (
              <div className="relative w-20 h-24 rounded-lg overflow-hidden border border-emerald-400/60 shrink-0 bg-black">
                <img src={urls[selectedPhoto.id]} alt="Сканируемый снимок" className="w-full h-full object-cover opacity-80" />
                {analyzing && <div className="ng-scan-laser" aria-hidden="true" />}
              </div>
            )}
            <div className="space-y-2 flex-1 min-w-0 font-mono text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2 uppercase tracking-wider">
                <span className="text-emerald-300 font-bold">
                  {analyzing ? `SSE PIPELINE ACTIVE · ${elapsedSec}s (Idle timeout 45s)` : 'PIPELINE TELEMETRY'}
                </span>
                <span className="text-[10px] text-amber-300/75">
                  gemini-helium · thinking: {selectedPhoto?.biometrics3D ? 'low (3D fast)' : 'medium'} · keep-alive 4s
                </span>
              </div>

              <div className="space-y-1 text-amber-100/90">
                {[
                  { label: 'Фаза 0', info: telemetry.p0 },
                  { label: 'Фаза 1', info: telemetry.p1 },
                  { label: 'Фаза 2', info: telemetry.p2 },
                ].map(({ label, info }) => {
                  const icon =
                    info.state === 'done'
                      ? '✓'
                      : info.state === 'active'
                        ? '⟳'
                        : info.state === 'error'
                          ? '✕'
                          : '·';
                  const color =
                    info.state === 'done'
                      ? 'text-emerald-300'
                      : info.state === 'active'
                        ? 'text-[#FEF08A]'
                        : info.state === 'error'
                          ? 'text-rose-300'
                          : 'text-amber-200/45';
                  return (
                    <div key={label} className={`flex items-start gap-2 ${color}`}>
                      <span className="shrink-0 w-5">[{icon}]</span>
                      <span className="font-bold shrink-0">{label}:</span>
                      <span className="min-w-0 break-words">{info.detail}</span>
                    </div>
                  );
                })}
              </div>

              {telemetry.retryNote && (
                <div className="text-[10.5px] text-amber-300 pt-1 border-t border-white/10">
                  {telemetry.retryNote}
                </div>
              )}
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-rose-500/45 bg-rose-500/10 px-3.5 py-2.5 text-xs font-mono text-rose-800 dark:text-rose-200">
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
            previousAudit={state.audits[1]}
            photoUrl={urls[latestAudit.photoId]}
            landmarks={photos.find((p) => p.id === latestAudit.photoId)?.landmarks}
            onSaveToNotes={onSaveAuditNote ? saveAuditToNotes : undefined}
            onToggleProtocolStep={togglePlanTask}
            onRetryPhase2={(target) => void handleRetryPhase2(target)}
            retryingPhase2={retryingPhase2}
          />
        ) : (
          <p className="text-xs text-warm-600 dark:text-amber-200/70">
            Выберите загруженный снимок выше и запустите 2-фазный биометрический сканер. Прошлые аудиты сохраняются автоматически (история: {state.audits.length}).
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

      <LiveFaceScanner3D
        open={scannerOpen}
        initialMode={scannerMode}
        onClose={() => setScannerOpen(false)}
        onCapturedFrames={handleCaptured3DFrames}
        onFallbackUpload={() => fileRef.current?.click()}
      />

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
