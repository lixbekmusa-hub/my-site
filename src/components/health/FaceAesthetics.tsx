import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  GitCompareArrows,
  Loader2,
  ScanFace,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AuditPhaseError,
  analyzeImagePreflight,
  formatAuditMarkdown,
  formatCompareMarkdown,
  runFaceCompareAudit,
  runPhase1Audit,
  runPhase2Audit,
  type LabeledAuditImage,
  type SseProgressEvent,
} from '../../services/geminiHealthService';
import { detectStaticFace3D, type Biometrics3D } from '../../services/faceBiometrics3D';
import { optimizeFaceImageDetailed } from '../../utils/imageOptimizer';
import { todayIsoDate } from '../profile/profileStorage';
import { ObsidianPanel } from '../ui/ObsidianUI';
import { BiometricHudVerdict } from './BiometricHudVerdict';
import { FaceBeforeAfterPanel } from './FaceBeforeAfterPanel';
import { FaceExpertComparePanel, type AngleSlotMap } from './FaceExpertComparePanel';
import { GeminiApiModal } from './GeminiApiModal';
import {
  LiveFaceScanner3D,
  type Captured3DFrame,
  type ScannerMode,
} from './LiveFaceScanner3D';
import { HyprgromiaModal } from './HyprgromiaModal';
import {
  blobToBase64,
  currentWeekKey,
  deleteFacePhoto,
  findLatest3DScannerSet,
  findNearestAnglePhoto,
  getPhotoDateKey,
  groupPhotosByDate,
  listFacePhotos,
  saveFacePhoto,
  type FaceAngle,
  type FacePhotoRecord,
} from './healthPhotoDb';
import {
  getTodayLog,
  type FaceAuditRecord,
  type FaceCompareRecord,
  type HealthState,
} from './healthStorage';

type FaceModuleTab = 'compare' | 'expert' | 'oracle';
type PipelineStepState = 'idle' | 'active' | 'done' | 'error';

interface PipelineTelemetry {
  p0: { state: PipelineStepState; detail: string };
  p1: { state: PipelineStepState; detail: string };
  p2: { state: PipelineStepState; detail: string };
  liveProvider: string;
  liveModel: string;
  liveKeyLabel: string;
  retryNote: string;
}

const INITIAL_TELEMETRY: PipelineTelemetry = {
  p0: { state: 'idle', detail: 'Ожидание запуска' },
  p1: { state: 'idle', detail: 'Биометрия & 6 шкал' },
  p2: { state: 'idle', detail: 'Диагностика & протоколы' },
  liveProvider: 'gemini',
  liveModel: 'gemini-helium',
  liveKeyLabel: '',
  retryNote: '',
};

interface FaceAestheticsProps {
  state: HealthState;
  onUpdateState: (updater: (prev: HealthState) => HealthState) => void;
  onSaveAuditNote?: (title: string, markdown: string) => Promise<void>;
  onLogHealthAction?: (label: string) => void;
}

const ANGLES_ORDER: FaceAngle[] = ['front', 'left', 'right'];

const ORACLE_SLOT_LABELS: Record<FaceAngle, string> = {
  front: 'Спереди',
  left: 'Угол слева',
  right: 'Угол справа',
};

const COMPARE_IMAGE_OPT = { maxSize: 896, quality: 0.82 } as const;
const ORACLE_IMAGE_OPT = { maxSize: 896, quality: 0.82 } as const;

type OracleSourceKind = '3d_scanner' | 'manual' | 'archive';

const ANGLE_META: Record<FaceAngle, { label: string; hint: string }> = {
  front: { label: 'Фас', hint: 'Симметрия, отёки под глазами, щёки' },
  left: { label: 'Профиль слева', hint: 'Угол челюсти, положение шеи' },
  right: { label: 'Профиль справа', hint: 'Симметрия овала и затылка' },
};

function getSourceDisplayLabel(source: OracleSourceKind): string {
  if (source === '3d_scanner') return '3D Live-сканер';
  if (source === 'manual') return 'загруженный сет';
  return 'архив чек-инов';
}

export function FaceAesthetics({
  state,
  onUpdateState,
  onSaveAuditNote,
  onLogHealthAction,
}: FaceAestheticsProps) {
  const [activeTab, setActiveTab] = useState<FaceModuleTab>('compare');
  const [photos, setPhotos] = useState<FacePhotoRecord[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [uploadAngle, setUploadAngle] = useState<FaceAngle>('front');
  const [compareAngle, setCompareAngle] = useState<FaceAngle>('front');
  const [selectedPhotoId, setSelectedPhotoId] = useState<string>('');
  const [beforeId, setBeforeId] = useState<string>('');
  const [afterId, setAfterId] = useState<string>('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMode, setScannerMode] = useState<ScannerMode>('full3d');
  const [hyprgromiaOpen, setHyprgromiaOpen] = useState(false);

  // Mode B (6 photos: 2 days × 3 angles) state
  const [expertBeforeDateKey, setExpertBeforeDateKey] = useState<string>('');
  const [expertAfterDateKey, setExpertAfterDateKey] = useState<string>('');
  const [beforeOverrides, setBeforeOverrides] = useState<Partial<Record<FaceAngle, FacePhotoRecord | null>>>({});
  const [afterOverrides, setAfterOverrides] = useState<Partial<Record<FaceAngle, FacePhotoRecord | null>>>({});

  // Mode C (3 fresh angles) Cyber-Oracle state
  const [oracleSlots, setOracleSlots] = useState<AngleSlotMap>({});
  const [oracleSource, setOracleSource] = useState<OracleSourceKind>('archive');
  const [oracleSlotUrls, setOracleSlotUrls] = useState<Partial<Record<FaceAngle, string>>>({});
  const [lastScanBanner, setLastScanBanner] = useState<{ count: number; dateKey: string } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [retryingPhase2, setRetryingPhase2] = useState(false);
  const [telemetry, setTelemetry] = useState<PipelineTelemetry>(INITIAL_TELEMETRY);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState('');
  const [noteMessage, setNoteMessage] = useState('');

  // Expert Before vs After AI comparison state (Mode B)
  const [comparing, setComparing] = useState(false);
  const [compareElapsedSec, setCompareElapsedSec] = useState(0);
  const [compareProgress, setCompareProgress] = useState<SseProgressEvent | null>(null);
  const [compareError, setCompareError] = useState('');

  const fileRef = useRef<HTMLInputElement>(null);
  const oracleFileRef = useRef<HTMLInputElement>(null);
  const oracleUploadAngleRef = useRef<FaceAngle>('front');
  const auditAbortRef = useRef<AbortController | null>(null);
  const compareAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const onLaunchMode = (event: Event) => {
      const mode = (event as CustomEvent<{ mode?: string }>).detail?.mode;
      if (mode === 'ar') {
        setScannerMode('trainer');
        setScannerOpen(true);
      } else if (mode === 'scanner3d') {
        setScannerMode('full3d');
        setScannerOpen(true);
      } else if (mode === 'hyprgromia') {
        setHyprgromiaOpen(true);
      }
    };
    window.addEventListener('netguard:launch-face-mode', onLaunchMode);
    return () => window.removeEventListener('netguard:launch-face-mode', onLaunchMode);
  }, []);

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

  useEffect(() => {
    if (!comparing) {
      setCompareElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setCompareElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [comparing]);

  const today = getTodayLog(state, todayIsoDate());
  const latestAudit = state.audits[0];
  const comparisons = state.comparisons ?? [];

  const syncCompareDefaults = useCallback((list: FacePhotoRecord[], angle: FaceAngle) => {
    const filtered = list.filter((p) => p.angle === angle).sort((a, b) => a.createdAt - b.createdAt);
    if (filtered.length >= 2) {
      setBeforeId((prev) => (filtered.some((p) => p.id === prev) ? prev : filtered[0].id));
      setAfterId((prev) => (filtered.some((p) => p.id === prev) ? prev : filtered[filtered.length - 1].id));
    } else if (filtered.length === 1) {
      setBeforeId(filtered[0].id);
      setAfterId(filtered[0].id);
    } else {
      setBeforeId('');
      setAfterId('');
    }
  }, []);

  const reloadPhotos = async () => {
    try {
      const list = await listFacePhotos();
      setPhotos(list);
      if (list.length > 0 && !selectedPhotoId) setSelectedPhotoId(list[0].id);
      syncCompareDefaults(list, compareAngle);
    } catch {
      setError('Не удалось прочитать локальное хранилище фото IndexedDB.');
    }
  };

  useEffect(() => {
    void reloadPhotos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    syncCompareDefaults(photos, compareAngle);
  }, [compareAngle, photos, syncCompareDefaults]);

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

  const dayGroups = useMemo(() => groupPhotosByDate(photos), [photos]);

  // Default Day BEFORE = earliest complete (3/3) or best day; Day AFTER = latest complete (3/3) or best day
  useEffect(() => {
    if (dayGroups.length === 0) {
      setExpertBeforeDateKey('');
      setExpertAfterDateKey('');
      return;
    }
    const completeDays = dayGroups.filter((g) => g.count === 3);
    const bestEarliest = (completeDays[0] ?? dayGroups[0]).dateKey;
    const bestLatest = (completeDays[completeDays.length - 1] ?? dayGroups[dayGroups.length - 1]).dateKey;

    setExpertBeforeDateKey((prev) =>
      prev && dayGroups.some((g) => g.dateKey === prev) ? prev : bestEarliest,
    );
    setExpertAfterDateKey((prev) =>
      prev && dayGroups.some((g) => g.dateKey === prev) ? prev : bestLatest,
    );
  }, [dayGroups]);

  // Compute active 3+3 slots for Mode B
  const expertBeforeSlots = useMemo<AngleSlotMap>(() => {
    const group = dayGroups.find((g) => g.dateKey === expertBeforeDateKey);
    const out: AngleSlotMap = {};
    for (const ang of ANGLES_ORDER) {
      if (Object.prototype.hasOwnProperty.call(beforeOverrides, ang)) {
        const val = beforeOverrides[ang];
        if (val) out[ang] = val;
      } else if (group?.[ang]) {
        out[ang] = group[ang];
      }
    }
    return out;
  }, [dayGroups, expertBeforeDateKey, beforeOverrides]);

  const expertAfterSlots = useMemo<AngleSlotMap>(() => {
    const group = dayGroups.find((g) => g.dateKey === expertAfterDateKey);
    const out: AngleSlotMap = {};
    for (const ang of ANGLES_ORDER) {
      if (Object.prototype.hasOwnProperty.call(afterOverrides, ang)) {
        const val = afterOverrides[ang];
        if (val) out[ang] = val;
      } else if (group?.[ang]) {
        out[ang] = group[ang];
      }
    }
    return out;
  }, [dayGroups, expertAfterDateKey, afterOverrides]);

  const expertDaysBetween = useMemo(() => {
    if (!expertBeforeDateKey || !expertAfterDateKey) return 0;
    const a = Date.parse(`${expertBeforeDateKey}T12:00:00Z`);
    const b = Date.parse(`${expertAfterDateKey}T12:00:00Z`);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    return Math.max(0, Math.round(Math.abs(b - a) / 86_400_000));
  }, [expertBeforeDateKey, expertAfterDateKey]);

  // Maintain object URLs for manual oracle slots that may not be in IndexedDB list yet
  useEffect(() => {
    const created: Partial<Record<FaceAngle, string>> = {};
    for (const ang of ANGLES_ORDER) {
      const p = oracleSlots[ang];
      if (p && !urls[p.id]) {
        created[ang] = URL.createObjectURL(p.blob);
      }
    }
    setOracleSlotUrls(created);
    return () => {
      for (const url of Object.values(created)) {
        if (url) URL.revokeObjectURL(url);
      }
    };
  }, [oracleSlots, urls]);

  const latest3DSet = useMemo(() => findLatest3DScannerSet(photos), [photos]);
  const latestFrontPhoto = useMemo(() => {
    const fronts = photos.filter((p) => p.angle === 'front').sort((a, b) => b.createdAt - a.createdAt);
    return fronts[0] ?? null;
  }, [photos]);

  // Auto-seed oracleSlots once when photos load and slots are empty
  const oracleSeededRef = useRef(false);
  useEffect(() => {
    if (oracleSeededRef.current || photos.length === 0) return;
    const scanSet = findLatest3DScannerSet(photos);
    if (scanSet) {
      setOracleSlots({
        front: scanSet.front,
        left: scanSet.left,
        right: scanSet.right,
      });
      setOracleSource('3d_scanner');
      oracleSeededRef.current = true;
    } else if (dayGroups.length > 0) {
      const latestDay = dayGroups[dayGroups.length - 1];
      setOracleSlots({
        front: latestDay.front,
        left: latestDay.left,
        right: latestDay.right,
      });
      setOracleSource('archive');
      oracleSeededRef.current = true;
    }
  }, [photos, dayGroups]);

  const oracleFilledAngles = useMemo(
    () => ANGLES_ORDER.filter((a) => Boolean(oracleSlots[a])),
    [oracleSlots],
  );
  const oraclePrimaryPhoto = oracleSlots.front ?? oracleSlots.left ?? oracleSlots.right;

  const selectedPhoto = useMemo(
    () => photos.find((p) => p.id === selectedPhotoId) ?? photos[0],
    [photos, selectedPhotoId],
  );

  const handlePhotoEnriched = useCallback((updated: FacePhotoRecord) => {
    setPhotos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setOracleSlots((prev) => {
      const match = prev[updated.angle];
      if (match && match.id === updated.id) {
        return { ...prev, [updated.angle]: updated };
      }
      return prev;
    });
  }, []);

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
    const dateKey = todayIsoDate();
    const record: FacePhotoRecord = {
      id: crypto.randomUUID(),
      weekKey: week,
      dateKey,
      source: 'upload',
      label: `${dateKey} · ${ANGLE_META[uploadAngle].label}`,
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
      setCompareAngle(uploadAngle);
      setAfterId(record.id);
      onLogHealthAction?.(`Чек-ин лица: ${ANGLE_META[uploadAngle].label}`);

      // Non-blocking static MediaPipe 3D extraction for instant alignment & fast audits
      void detectStaticFace3D(file, uploadAngle).then(async (detected) => {
        if (!detected) return;
        const enriched: FacePhotoRecord = {
          ...record,
          biometrics3D: detected.biometrics3D,
          landmarks: detected.landmarks,
        };
        try {
          await saveFacePhoto(enriched);
          handlePhotoEnriched(enriched);
        } catch {
          // Ignore enrichment failure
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
    const dateKey = todayIsoDate();
    const baseTime = Date.now();
    const freshSlots: AngleSlotMap = {};
    let frontId = '';
    try {
      for (let i = 0; i < frames.length; i += 1) {
        const frame = frames[i];
        const id = crypto.randomUUID();
        if (frame.angle === 'front' || !frontId) frontId = id;
        const rec: FacePhotoRecord = {
          id,
          weekKey: week,
          dateKey,
          source: '3d_scanner',
          label: `${dateKey} · ${ANGLE_META[frame.angle].label} (3D)`,
          angle: frame.angle,
          mimeType: frame.mimeType,
          blob: frame.blob,
          createdAt: baseTime + i,
          biometrics3D: frame.biometrics3D,
          landmarks: frame.landmarks,
        };
        await saveFacePhoto(rec);
        freshSlots[frame.angle] = rec;
      }
      const next = await listFacePhotos();
      setPhotos(next);
      if (frontId) {
        setSelectedPhotoId(frontId);
        setCompareAngle('front');
        setAfterId(frontId);
      }
      // Make captured 3-angle set the active fresh set for Cyber-Oracle (Mode C)
      setOracleSlots(freshSlots);
      setOracleSource('3d_scanner');
      oracleSeededRef.current = true;
      setExpertAfterDateKey(dateKey);
      setAfterOverrides({});
      setLastScanBanner({ count: frames.length, dateKey });
      onLogHealthAction?.(`3D-скан сохранён (${frames.length} ракурс.)`);
      setNoteMessage(`3D-скан завершён: сохранено ${frames.length} кадр(ов) с 478 точками в группу ${dateKey}.`);
    } catch {
      setError('Не удалось сохранить кадры 3D-скана в IndexedDB.');
    }
  };

  const handleLoadLatest3DSet = () => {
    const scanSet = findLatest3DScannerSet(photos);
    if (!scanSet) {
      setError('В IndexedDB пока нет снимков из 3D Live-сканера. Запустите сканер или загрузите 3 фото вручную.');
      return;
    }
    setError('');
    setOracleSlots({
      front: scanSet.front,
      left: scanSet.left,
      right: scanSet.right,
    });
    setOracleSource('3d_scanner');
    oracleSeededRef.current = true;
    setNoteMessage(`Загружен последний сет из 3D-сканера (${scanSet.dateKey}, ${scanSet.count}/3 ракурса).`);
  };

  const handleUploadOracleSlot = async (angle: FaceAngle, file: File) => {
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Загрузите изображение в формате JPEG, PNG или WebP.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setError('Размер фото не должен превышать 6 МБ.');
      return;
    }
    const dateKey = todayIsoDate();
    const record: FacePhotoRecord = {
      id: crypto.randomUUID(),
      weekKey: currentWeekKey(),
      dateKey,
      source: 'upload',
      label: `${dateKey} · ${ORACLE_SLOT_LABELS[angle]} (Oracle)`,
      angle,
      mimeType: file.type,
      blob: file,
      createdAt: Date.now(),
    };
    setOracleSlots((prev) => ({ ...prev, [angle]: record }));
    setOracleSource('manual');
    oracleSeededRef.current = true;
    try {
      await saveFacePhoto(record);
      const next = await listFacePhotos();
      setPhotos(next);
      void detectStaticFace3D(file, angle).then(async (detected) => {
        if (!detected) return;
        const enriched: FacePhotoRecord = {
          ...record,
          biometrics3D: detected.biometrics3D,
          landmarks: detected.landmarks,
        };
        try {
          await saveFacePhoto(enriched);
          handlePhotoEnriched(enriched);
        } catch {
          // Ignore enrichment error
        }
      });
    } catch {
      setError('Не удалось сохранить загруженный ракурс в IndexedDB.');
    }
  };

  const handleFillNearestExpertSlot = (side: 'before' | 'after', angle: FaceAngle) => {
    const targetDay = side === 'before' ? expertBeforeDateKey : expertAfterDateKey;
    const otherSlots = side === 'before' ? expertAfterSlots : expertBeforeSlots;
    const exclude = new Set<string>();
    const sameAngleOther = otherSlots[angle];
    if (sameAngleOther) exclude.add(sameAngleOther.id);

    const found = findNearestAnglePhoto(photos, targetDay || todayIsoDate(), angle, exclude)
      ?? findNearestAnglePhoto(photos, targetDay || todayIsoDate(), angle);
    if (!found) {
      setCompareError(`В IndexedDB нет ни одного снимка для ракурса «${ANGLE_META[angle].label}». Загрузите его в слот вручную.`);
      return;
    }
    setCompareError('');
    if (side === 'before') {
      setBeforeOverrides((prev) => ({ ...prev, [angle]: found }));
    } else {
      setAfterOverrides((prev) => ({ ...prev, [angle]: found }));
    }
  };

  const handleClearExpertSlot = (side: 'before' | 'after', angle: FaceAngle) => {
    if (side === 'before') {
      setBeforeOverrides((prev) => ({ ...prev, [angle]: null }));
    } else {
      setAfterOverrides((prev) => ({ ...prev, [angle]: null }));
    }
  };

  const handleUploadExpertSlot = async (side: 'before' | 'after', angle: FaceAngle, file: File) => {
    setCompareError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setCompareError('Загрузите изображение в формате JPEG, PNG или WebP.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setCompareError('Размер фото не должен превышать 6 МБ.');
      return;
    }
    const targetDateKey = (side === 'before' ? expertBeforeDateKey : expertAfterDateKey) || todayIsoDate();
    const record: FacePhotoRecord = {
      id: crypto.randomUUID(),
      weekKey: currentWeekKey(),
      dateKey: targetDateKey,
      source: 'upload',
      label: `${targetDateKey} · ${ANGLE_META[angle].label}`,
      angle,
      mimeType: file.type,
      blob: file,
      createdAt: Date.now(),
    };
    try {
      await saveFacePhoto(record);
      const next = await listFacePhotos();
      setPhotos(next);
      if (side === 'before') {
        setBeforeOverrides((prev) => ({ ...prev, [angle]: record }));
        if (!expertBeforeDateKey) setExpertBeforeDateKey(targetDateKey);
      } else {
        setAfterOverrides((prev) => ({ ...prev, [angle]: record }));
        if (!expertAfterDateKey) setExpertAfterDateKey(targetDateKey);
      }
      void detectStaticFace3D(file, angle).then(async (detected) => {
        if (!detected) return;
        const enriched: FacePhotoRecord = {
          ...record,
          biometrics3D: detected.biometrics3D,
          landmarks: detected.landmarks,
        };
        try {
          await saveFacePhoto(enriched);
          handlePhotoEnriched(enriched);
        } catch {
          // Ignore enrichment failure
        }
      });
    } catch {
      setCompareError('Не удалось сохранить снимок в IndexedDB.');
    }
  };

  const removePhoto = async (id: string) => {
    try {
      await deleteFacePhoto(id);
      const next = await listFacePhotos();
      setPhotos(next);
      if (selectedPhotoId === id) setSelectedPhotoId(next[0]?.id ?? '');
      if (beforeId === id) setBeforeId('');
      if (afterId === id) setAfterId('');
      setOracleSlots((prev) => {
        const updated = { ...prev };
        for (const ang of ANGLES_ORDER) {
          if (updated[ang]?.id === id) delete updated[ang];
        }
        return updated;
      });
    } catch {
      setError('Не удалось удалить снимок.');
    }
  };

  const swapPair = () => {
    if (!beforeId || !afterId) return;
    const prevB = beforeId;
    setBeforeId(afterId);
    setAfterId(prevB);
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
    if (ev.stage === 'failover') {
      return `${ev.message || 'переключение на резервный ключ…'} · ${sec}s`;
    }
    return ev.stage === 'generating'
      ? `поток активен · ${sec}s · ~${ev.approxTokens} tok`
      : ev.stage === 'thinking'
        ? `thinking/keep-alive · ${sec}s${ev.thoughtTicks ? ` · шагов мысли: ${ev.thoughtTicks}` : ''}`
        : `подключение SSE… ${sec}s`;
  };

  // Helper to compress a FacePhotoRecord to max 896px JPEG 0.82 and ensure 3D data if available
  const prepareLabeledImage = async (
    photo: FacePhotoRecord,
    label: string,
    opts: { maxSize: number; quality: number },
  ): Promise<{ item: LabeledAuditImage; dataUrl: string; width: number; height: number; bytes: number }> => {
    let base64: string;
    let mimeType: string;
    let dataUrl = '';
    let width = 0;
    let height = 0;
    let bytes = photo.blob.size;

    try {
      const opt = await optimizeFaceImageDetailed(photo.blob, opts);
      base64 = opt.base64;
      mimeType = opt.mimeType;
      dataUrl = opt.dataUrl;
      width = opt.width;
      height = opt.height;
      bytes = opt.bytes;
    } catch {
      base64 = await blobToBase64(photo.blob);
      mimeType = photo.mimeType;
    }

    let bio = photo.biometrics3D;
    if (!bio) {
      const det = await detectStaticFace3D(photo.blob, photo.angle);
      if (det) {
        bio = det.biometrics3D;
        const upd: FacePhotoRecord = { ...photo, biometrics3D: det.biometrics3D, landmarks: det.landmarks };
        void saveFacePhoto(upd).then(() => handlePhotoEnriched(upd)).catch(() => {});
      }
    }

    return {
      item: {
        label,
        angle: photo.angle,
        dateKey: getPhotoDateKey(photo),
        base64,
        mimeType,
        biometrics3D: bio,
      },
      dataUrl,
      width,
      height,
      bytes,
    };
  };

  // --- Panel B: AI Expert Comparison (6 Photos: 2 Days × 3 Angles) ---
  const handleRunCompare = async (goalContext: string) => {
    const beforeList = ANGLES_ORDER.map((ang) => expertBeforeSlots[ang]).filter((p): p is FacePhotoRecord => Boolean(p));
    const afterList = ANGLES_ORDER.map((ang) => expertAfterSlots[ang]).filter((p): p is FacePhotoRecord => Boolean(p));
    if (beforeList.length === 0 || afterList.length === 0 || comparing) return;

    setCompareError('');
    setCompareProgress(null);
    setComparing(true);

    const controller = new AbortController();
    compareAbortRef.current = controller;

    try {
      const [beforePrepared, afterPrepared] = await Promise.all([
        Promise.all(beforeList.map((p) => prepareLabeledImage(p, `BEFORE_${p.angle.toUpperCase()}`, COMPARE_IMAGE_OPT))),
        Promise.all(afterList.map((p) => prepareLabeledImage(p, `AFTER_${p.angle.toUpperCase()}`, COMPARE_IMAGE_OPT))),
      ]);

      const beforeImages = beforePrepared.map((x) => x.item);
      const afterImages = afterPrepared.map((x) => x.item);

      const missingAngles: string[] = [];
      for (const ang of ANGLES_ORDER) {
        if (!expertBeforeSlots[ang]) missingAngles.push(`BEFORE_${ang.toUpperCase()}`);
        if (!expertAfterSlots[ang]) missingAngles.push(`AFTER_${ang.toUpperCase()}`);
      }

      const bDate = expertBeforeDateKey || getPhotoDateKey(beforeList[0]);
      const aDate = expertAfterDateKey || getPhotoDateKey(afterList[0]);

      const res = await runFaceCompareAudit({
        beforePhotoId: expertBeforeSlots.front?.id ?? beforeList[0].id,
        afterPhotoId: expertAfterSlots.front?.id ?? afterList[0].id,
        beforePhotoIds: beforeList.map((p) => p.id),
        afterPhotoIds: afterList.map((p) => p.id),
        beforeDate: bDate,
        afterDate: aDate,
        beforeDateKey: bDate,
        afterDateKey: aDate,
        daysBetween: expertDaysBetween,
        angle: expertBeforeSlots.front || expertAfterSlots.front ? 'front' : beforeList[0].angle,
        beforeImages,
        afterImages,
        anglesUsed: [...beforeImages, ...afterImages].map((i) => i.label),
        missingAngles,
        goalContext,
        strictness: state.strictness,
        signal: controller.signal,
        onProgress: setCompareProgress,
      });

      onUpdateState((prev) => ({
        ...prev,
        comparisons: [res.record, ...(prev.comparisons ?? []).slice(0, 19)],
      }));
      onLogHealthAction?.(`Сверка ${beforeImages.length + afterImages.length}/6 фото: ${res.record.deltaScore >= 0 ? '+' : ''}${res.record.deltaScore.toFixed(1)}`);
    } catch (err: unknown) {
      const msg = err instanceof AuditPhaseError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? err.message
          : 'Ошибка сверки 6 фото ДО vs ПОСЛЕ.';
      setCompareError(msg);
    } finally {
      compareAbortRef.current = null;
      setComparing(false);
    }
  };

  // --- Panel C: 3-Angle 2-phase Cyber-Oracle Audit ---
  const executePhase2 = async (
    targetRecord: FaceAuditRecord,
    imagesPayload: LabeledAuditImage[],
    controller: AbortController,
    primaryBio3D?: Biometrics3D,
  ) => {
    setTelemetry((prev) => ({
      ...prev,
      p2: { state: 'active', detail: 'Запуск SSE-потока…' },
      retryNote: '',
    }));

    try {
      const p2 = await runPhase2Audit({
        record: targetRecord,
        images: imagesPayload,
        biometrics3D: primaryBio3D ?? targetRecord.biometrics3D,
        strictness: state.strictness,
        saltyNight: today.saltyNight,
        signal: controller.signal,
        onProgress: (ev) => {
          setTelemetry((prev) => ({
            ...prev,
            liveProvider: ev.provider || prev.liveProvider,
            liveModel: ev.model || prev.liveModel,
            liveKeyLabel: ev.keyLabel || prev.liveKeyLabel,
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
            ? { ...item, phase2Status: 'failed', phase2Error: msg }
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
    const slotPhotos = ANGLES_ORDER.map((a) => oracleSlots[a]).filter((p): p is FacePhotoRecord => Boolean(p));
    if (slotPhotos.length === 0 || analyzing) return;

    const primaryPhoto = oracleSlots.front ?? slotPhotos[0];
    setError('');
    setNoteMessage('');
    setAnalyzing(true);
    setTelemetry({
      p0: { state: 'active', detail: `Сжатие ${slotPhotos.length} ракурс(а/ов) (≤896px, JPEG 0.82) и 3D-анализ…` },
      p1: { state: 'idle', detail: 'Ожидание Фазы 0' },
      p2: { state: 'idle', detail: 'Ожидание Фазы 1' },
      liveProvider: 'gemini',
      liveModel: 'gemini-helium',
      liveKeyLabel: '',
      retryNote: '',
    });

    const controller = new AbortController();
    auditAbortRef.current = controller;

    try {
      const prepared = await Promise.all(
        slotPhotos.map((p) => prepareLabeledImage(p, p.angle.toUpperCase(), ORACLE_IMAGE_OPT)),
      );
      const imagesPayload = prepared.map((x) => x.item);
      const primaryPrep = prepared.find((x) => x.item.angle === 'front') ?? prepared[0];
      const totalBytes = prepared.reduce((sum, x) => sum + x.bytes, 0);

      const preflight = await analyzeImagePreflight(
        primaryPrep.dataUrl,
        primaryPrep.width,
        primaryPrep.height,
        totalBytes,
        collectHealthContext7d(),
      );

      const anglesUsed = imagesPayload.map((i) => i.angle);
      const bio3DCount = imagesPayload.filter((i) => Boolean(i.biometrics3D)).length;
      const sourceLabel = getSourceDisplayLabel(oracleSource);

      setTelemetry((prev) => ({
        ...prev,
        p0: {
          state: 'done',
          detail: `${(preflight.durationMs / 1000).toFixed(2)}s · ${imagesPayload.length}/3 ракурса · ${preflight.kb} КБ всего · свет ${preflight.brightness}/255${bio3DCount ? ` · 3D ${bio3DCount}/${imagesPayload.length}` : ''}`,
        },
        p1: { state: 'active', detail: `Запуск SSE Фазы 1 (${imagesPayload.length} ракурса)…` },
      }));

      const p1 = await runPhase1Audit({
        photoId: primaryPhoto.id,
        photoIds: slotPhotos.map((p) => p.id),
        anglesUsed,
        sourceLabel,
        weekKey: primaryPhoto.weekKey,
        angle: primaryPhoto.angle,
        images: imagesPayload,
        biometrics3D: primaryPrep.item.biometrics3D,
        strictness: state.strictness,
        saltyNight: today.saltyNight,
        preflight,
        signal: controller.signal,
        onProgress: (ev) => {
          setTelemetry((prev) => ({
            ...prev,
            liveProvider: ev.provider || prev.liveProvider,
            liveModel: ev.model || prev.liveModel,
            liveKeyLabel: ev.keyLabel || prev.liveKeyLabel,
            p1: { state: 'active', detail: formatStreamProgress(ev) },
          }));
        },
      });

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
      onLogHealthAction?.(`AI-аудит (${imagesPayload.length} ракурса): ${p1.record.overallScore.toFixed(1)}/10 (${p1.record.tier})`);

      await executePhase2(p1.record, imagesPayload, controller, primaryPrep.item.biometrics3D);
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
    const ids = audit.photoIds && audit.photoIds.length > 0 ? audit.photoIds : [audit.photoId];
    const matched = ids.map((id) => photos.find((p) => p.id === id)).filter((p): p is FacePhotoRecord => Boolean(p));
    const fallback = ANGLES_ORDER.map((a) => oracleSlots[a]).filter((p): p is FacePhotoRecord => Boolean(p));
    const sourceList = matched.length > 0 ? matched : fallback;

    if (sourceList.length === 0) {
      setError('Исходные снимки для повторного запуска Фазы 2 не найдены в IndexedDB.');
      return;
    }
    setError('');
    setRetryingPhase2(true);
    setAnalyzing(true);
    const controller = new AbortController();
    auditAbortRef.current = controller;
    try {
      const prepared = await Promise.all(
        sourceList.map((p) => prepareLabeledImage(p, p.angle.toUpperCase(), ORACLE_IMAGE_OPT)),
      );
      const imagesPayload = prepared.map((x) => x.item);
      const primaryBio = prepared.find((x) => x.item.angle === 'front')?.item.biometrics3D ?? prepared[0]?.item.biometrics3D;
      await executePhase2(audit, imagesPayload, controller, primaryBio);
    } finally {
      auditAbortRef.current = null;
      setRetryingPhase2(false);
      setAnalyzing(false);
    }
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

  const saveCompareToNotes = async (comp: FaceCompareRecord) => {
    if (!onSaveAuditNote) return;
    const title = `Сверение ДО vs ПОСЛЕ (${comp.beforeDate} → ${comp.afterDate})`;
    await onSaveAuditNote(title, formatCompareMarkdown(comp));
  };

  return (
    <div className="space-y-6">
      {/* Live salty-night sync warning */}
      {today.saltyNight && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-500/45 bg-rose-500/10 px-4 py-3 text-sm text-rose-800 dark:text-rose-200">
          <AlertTriangle size={18} className="shrink-0 mt-0.5 text-rose-500" aria-hidden="true" />
          <div>
            <strong>Синхронизация с модулем питания:</strong> отмечено «Ел солёное на ночь». Утром высокий риск отёка под глазами и сглаженных скул — учтите это перед чек-ином.
          </div>
        </div>
      )}

      {/* 1. Check-ins Manager */}
      <ObsidianPanel padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
              <Camera className="w-5 h-5 text-emerald-500" aria-hidden="true" />
              Еженедельные чек-ины (IndexedDB)
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              Снимки и 478 3D-точек хранятся локально в базе `netguard_health_photos`.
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
              onClick={() => setHyprgromiaOpen(true)}
              className="px-3 py-2 text-xs font-semibold rounded-xl border border-amber-400/50 bg-amber-500/10 text-amber-800 dark:text-amber-200 cursor-pointer inline-flex items-center gap-1.5 hover:bg-amber-500/20 whitespace-nowrap"
            >
              <Sparkles size={14} aria-hidden="true" />
              Hyprgromia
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

        {lastScanBanner && (
          <div role="status" className="rounded-xl border border-emerald-400/55 bg-emerald-500/15 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-100">
            <div className="inline-flex items-center gap-2">
              <CheckCircle2 size={15} className="text-emerald-500 shrink-0" aria-hidden="true" />
              <span>
                <strong>3D-сет ({lastScanBanner.count}/3) сохранён за {lastScanBanner.dateKey}</strong> — добавлен в чек-ины и подставлен в Cyber-Oracle.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab('oracle');
                setLastScanBanner(null);
              }}
              className="ng-bio-btn px-3 py-1.5 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1.5"
            >
              <ScanFace size={13} aria-hidden="true" />
              Открыть в Cyber-Oracle
            </button>
          </div>
        )}

        {noteMessage && !lastScanBanner && (
          <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-200">
            {noteMessage}
          </div>
        )}

        {photos.length === 0 ? (
          <div className="rounded-xl border border-dashed border-warm-300 dark:border-emerald-500/25 p-8 text-center text-sm text-warm-600 dark:text-amber-200/70">
            Снимков пока нет. Запустите «3D Live-сканер» или загрузите фото, чтобы начать сравнение и AI-аудит.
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

      {/* Clear Independent Navigation Tabs (A / B / C) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        {(
          [
            {
              id: 'compare',
              label: 'А · Сравнение ДО и ПОСЛЕ',
              sub: 'Строго 2 фото (1 До + 1 После) · выравнивание и 3D-дельта',
              Icon: SlidersHorizontal,
            },
            {
              id: 'expert',
              label: 'Б · Сверка эксперта от ИИ',
              sub: 'Сравнение 6 фото (2 дня × 3 ракурса) · gemini-helium',
              Icon: GitCompareArrows,
            },
            {
              id: 'oracle',
              label: 'В · Cyber-Oracle (3 ракурса)',
              sub: 'Глубокий аудит 3 свежих фото + симулятор потенциала',
              Icon: ScanFace,
            },
          ] as const
        ).map(({ id, label, sub, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`text-left rounded-2xl border p-3.5 transition-all cursor-pointer flex items-start gap-3 ${
                active
                  ? 'border-emerald-400 bg-[#120E0A] text-[#FFFBEB] shadow-[0_0_24px_-8px_rgba(16,185,129,0.5)]'
                  : 'border-warm-300/70 dark:border-white/10 bg-warm-50/70 dark:bg-[#16110C] text-warm-800 dark:text-amber-100/75 hover:border-amber-400/50'
              }`}
            >
              <Icon size={18} className={`shrink-0 mt-0.5 ${active ? 'text-emerald-400' : 'text-amber-500'}`} aria-hidden="true" />
              <div className="space-y-0.5 min-w-0">
                <div className={`font-display text-xs sm:text-sm font-extrabold ${active ? 'text-[#FEF08A]' : ''}`}>
                  {label}
                </div>
                <div className={`text-[11px] leading-snug ${active ? 'text-amber-100/75' : 'text-warm-600 dark:text-amber-200/55'}`}>
                  {sub}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* SECTION A: Strictly 2-Photo Before / After Comparison */}
      {activeTab === 'compare' && (
        <ObsidianPanel padding="md" className="space-y-4 border-amber-500/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white">
                А · Сравнение ДО и ПОСЛЕ (2 фото: 1 До + 1 После)
              </h2>
              <p className="text-xs text-warm-600 dark:text-amber-200/70">
                Быстрое сравнение двух снимков одного ракурса из IndexedDB с выравниванием по зрачкам и 3D-дельтой по 478 точкам.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('expert')}
              className="ng-bio-btn px-3 py-1.5 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
            >
              <GitCompareArrows size={13} aria-hidden="true" />
              Перейти к сверке 6 фото
            </button>
          </div>

          <FaceBeforeAfterPanel
            photos={photos}
            urls={urls}
            selectedAngle={compareAngle}
            onChangeAngle={setCompareAngle}
            beforeId={beforeId}
            afterId={afterId}
            onChangeBeforeId={setBeforeId}
            onChangeAfterId={setAfterId}
            onSwapPair={swapPair}
            onPhotoEnriched={handlePhotoEnriched}
          />
        </ObsidianPanel>
      )}

      {/* SECTION B: AI Expert 6-Photo Comparison (2 days × 3 angles) */}
      {activeTab === 'expert' && (
        <ObsidianPanel padding="md" className="space-y-4 border-emerald-500/30">
          <div>
            <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
              <GitCompareArrows className="w-5 h-5 text-emerald-500" aria-hidden="true" />
              Б · Сверка эксперта от ИИ — Сравнение 6 фото (2 дня × 3 ракурса)
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              `gemini-helium` одновременно сопоставляет фас, левый и правый угол Дня ДО и Дня ПОСЛЕ (`BEFORE_*` / `AFTER_*`), отличая реальный прогресс от света и позы.
            </p>
          </div>

          <FaceExpertComparePanel
            dayGroups={dayGroups}
            beforeDateKey={expertBeforeDateKey}
            afterDateKey={expertAfterDateKey}
            onChangeBeforeDateKey={(d) => {
              setExpertBeforeDateKey(d);
              setBeforeOverrides({});
            }}
            onChangeAfterDateKey={(d) => {
              setExpertAfterDateKey(d);
              setAfterOverrides({});
            }}
            beforeSlots={expertBeforeSlots}
            afterSlots={expertAfterSlots}
            daysBetween={expertDaysBetween}
            urls={urls}
            comparisons={comparisons}
            running={comparing}
            elapsedSec={compareElapsedSec}
            progress={compareProgress}
            error={compareError}
            onFillNearestSlot={handleFillNearestExpertSlot}
            onClearSlotOverride={handleClearExpertSlot}
            onUploadSlot={handleUploadExpertSlot}
            onRunCompare={(goal) => void handleRunCompare(goal)}
            onCancel={() => compareAbortRef.current?.abort()}
            onSaveToNotes={onSaveAuditNote ? saveCompareToNotes : undefined}
          />
        </ObsidianPanel>
      )}

      {/* SECTION C: 3-Angle Cyber-Oracle Audit + 3D Potential Simulator */}
      {activeTab === 'oracle' && (
        <ObsidianPanel padding="md" className="space-y-4 border-emerald-500/30">
          <input
            ref={oracleFileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-label="Загрузить ракурс для Cyber-Oracle"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void handleUploadOracleSlot(oracleUploadAngleRef.current, file);
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
                <ScanFace className="w-5 h-5 text-emerald-500" aria-hidden="true" />
                В · Cyber-Oracle (3 ракурса) — Глубокий аудит + симулятор потенциала
              </h2>
              <p className="text-xs text-warm-600 dark:text-amber-200/70">
                Одновременный 2-фазный анализ 3 свежих ракурсов (фас, угол слева, угол справа). Режим:{' '}
                <strong className="text-emerald-700 dark:text-emerald-300">
                  {state.strictness === 'strict' ? 'жёсткий' : 'сбалансированный'}
                </strong>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {analyzing && (
                <button
                  type="button"
                  onClick={() => auditAbortRef.current?.abort()}
                  className="ng-knowledge-button px-3 py-2 text-xs font-semibold cursor-pointer"
                >
                  Отмена
                </button>
              )}
              <button
                type="button"
                disabled={oracleFilledAngles.length === 0 || analyzing}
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
                    : `Запустить Cyber-Oracle (${oracleFilledAngles.length}/3)`}
                </span>
              </button>
            </div>
          </div>

          {/* 3-Angle Fresh Set Selector (3D Scanner or Direct Upload) */}
          <div className="rounded-xl border border-emerald-500/25 bg-[#120E0A] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="px-2 py-0.5 rounded border border-emerald-400/45 bg-emerald-500/15 text-emerald-200 font-bold">
                  источник: {getSourceDisplayLabel(oracleSource)} · {oracleFilledAngles.length}/3 ракурс.
                  {oracleFilledAngles.length > 0 && ` (${oracleFilledAngles.map((a) => (a === 'left' ? 'лево' : a === 'right' ? 'право' : 'фас')).join(', ')})`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleLoadLatest3DSet}
                  disabled={!latest3DSet}
                  className="px-3 py-1.5 rounded-xl border border-sky-400/45 bg-sky-500/10 hover:bg-sky-500/20 text-[11px] font-semibold text-sky-200 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ScanFace size={13} aria-hidden="true" />
                  Взять последний сет из 3D-сканера{latest3DSet ? ` (${latest3DSet.count}/3)` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScannerMode('full3d');
                    setScannerOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/10 hover:bg-emerald-500/20 text-[11px] font-semibold text-emerald-200 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Camera size={13} aria-hidden="true" />
                  Новый 3D-скан (3 угла)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              {ANGLES_ORDER.map((ang) => {
                const slotPhoto = oracleSlots[ang];
                const slotUrl = slotPhoto ? urls[slotPhoto.id] || oracleSlotUrls[ang] : undefined;
                return (
                  <div
                    key={`oracle-${ang}`}
                    className={`rounded-xl overflow-hidden border bg-[#0D0A07] flex flex-col ${
                      slotPhoto ? 'border-emerald-400/55' : 'border-dashed border-white/15'
                    }`}
                  >
                    <div className="aspect-[3/4] max-h-56 w-full bg-black/50 relative overflow-hidden">
                      {slotPhoto && slotUrl ? (
                        <>
                          <img
                            src={slotUrl}
                            alt={`Cyber-Oracle: ${ORACLE_SLOT_LABELS[ang]}`}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            aria-label={`Убрать ракурс ${ORACLE_SLOT_LABELS[ang]}`}
                            onClick={() =>
                              setOracleSlots((prev) => {
                                const next = { ...prev };
                                delete next[ang];
                                return next;
                              })
                            }
                            className="absolute top-1.5 right-1.5 w-6 h-6 rounded-md bg-black/75 text-amber-200 hover:bg-rose-500 hover:text-white flex items-center justify-center cursor-pointer"
                          >
                            <X size={12} aria-hidden="true" />
                          </button>
                          {slotPhoto.biometrics3D && (
                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-sky-500/85 font-mono text-[8.5px] font-bold text-white">
                              478pt 3D
                            </span>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            oracleUploadAngleRef.current = ang;
                            oracleFileRef.current?.click();
                          }}
                          className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-2 text-center hover:bg-white/[0.03] cursor-pointer"
                        >
                          <Upload size={16} className="text-amber-300/70" aria-hidden="true" />
                          <span className="text-[10.5px] font-semibold text-amber-100/80">
                            {ORACLE_SLOT_LABELS[ang]}
                          </span>
                          <span className="text-[9.5px] font-mono text-amber-200/50">
                            Загрузить фото
                          </span>
                        </button>
                      )}
                    </div>
                    <div className="px-2.5 py-1.5 flex items-center justify-between gap-1 bg-[#16110C]">
                      <span className="font-mono text-[10px] font-bold text-emerald-300">
                        {ORACLE_SLOT_LABELS[ang]}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          oracleUploadAngleRef.current = ang;
                          oracleFileRef.current?.click();
                        }}
                        title={`Загрузить другое фото (${ORACLE_SLOT_LABELS[ang]})`}
                        className="text-amber-200/60 hover:text-emerald-300 cursor-pointer"
                      >
                        <Upload size={12} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {oracleFilledAngles.length > 0 && oracleFilledAngles.length < 3 && (
              <div className="text-[11px] text-amber-200/85 flex items-center gap-1.5">
                <AlertTriangle size={13} className="text-amber-300 shrink-0" aria-hidden="true" />
                <span>
                  Заполнено {oracleFilledAngles.length}/3 ракурса. Можно запустить аудит сейчас, но для точной 3D-оценки челюсти и шеи лучше добавить все 3 угла.
                </span>
              </div>
            )}
          </div>

          {(analyzing || telemetry.p0.state !== 'idle') && (
            <div role="status" className="rounded-xl border border-amber-500/40 bg-[#120E0A] p-3.5 flex flex-col sm:flex-row sm:items-start gap-4">
              {oraclePrimaryPhoto && (urls[oraclePrimaryPhoto.id] || oracleSlotUrls[oraclePrimaryPhoto.angle]) && (
                <div className="relative w-20 h-24 rounded-lg overflow-hidden border border-emerald-400/60 shrink-0 bg-black">
                  <img
                    src={urls[oraclePrimaryPhoto.id] || oracleSlotUrls[oraclePrimaryPhoto.angle]}
                    alt="Сканируемый сет"
                    className="w-full h-full object-cover opacity-80"
                  />
                  {analyzing && <div className="ng-scan-laser" aria-hidden="true" />}
                </div>
              )}
              <div className="space-y-2 flex-1 min-w-0 font-mono text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2 uppercase tracking-wider">
                  <span className="text-emerald-300 font-bold">
                    {analyzing ? `SSE PIPELINE ACTIVE · ${elapsedSec}s (Idle timeout 45s)` : 'PIPELINE TELEMETRY'}
                  </span>
                  <span className="text-[10px] text-amber-300/80">
                    {(telemetry.liveProvider || 'gemini').toUpperCase()}
                    {telemetry.liveKeyLabel ? ` · ${telemetry.liveKeyLabel}` : ''}
                    {telemetry.liveModel ? ` · ${telemetry.liveModel}` : ''}
                    {` · ${oracleFilledAngles.length}/3 ракурса · ≤896px · keep-alive 4s`}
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

          {latestAudit ? (
            <div className="space-y-2.5">
              {error && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-amber-900 dark:text-amber-200/90">
                  <span className="font-bold uppercase tracking-wider">
                    Последний сохранённый аудит (предыдущий успешный запуск)
                  </span>
                  <span className="opacity-80">
                    {latestAudit.analyzedAt.slice(0, 10)} · {latestAudit.weekKey}
                  </span>
                </div>
              )}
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
            </div>
          ) : (
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              Сделайте 3-ракурсный 3D-скан или загрузите 3 свежих фото выше и запустите глубокий аудит Cyber-Oracle. Прошлые аудиты сохраняются автоматически (история: {state.audits.length}).
            </p>
          )}
        </ObsidianPanel>
      )}

      <LiveFaceScanner3D
        open={scannerOpen}
        initialMode={scannerMode}
        onClose={() => setScannerOpen(false)}
        onCapturedFrames={handleCaptured3DFrames}
        onFallbackUpload={() => fileRef.current?.click()}
      />

      <HyprgromiaModal
        open={hyprgromiaOpen}
        onClose={() => setHyprgromiaOpen(false)}
        latestFrontPhoto={latestFrontPhoto}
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
