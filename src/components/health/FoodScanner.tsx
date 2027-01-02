import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  Droplets,
  Flame,
  History,
  ImagePlus,
  Loader2,
  RotateCcw,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { EdemaRisk, FoodTier } from '../../data/foodCatalog';
import { formatRouteBadge } from '../../services/aiRouterClient';
import {
  captureVideoFrameCompressed,
  compressFoodImage,
  recalculateAdjustedMeal,
  runFoodScan,
  type CompressedFoodImage,
  type FoodCuisine,
  type FoodOilLevel,
  type FoodPlateSize,
  type FoodScanHistoryItem,
  type FoodScanProgressEvent,
  type FoodScanResult,
} from '../../services/foodScanService';
import { todayIsoDate } from '../profile/profileStorage';
import { ObsidianPanel } from '../ui/ObsidianUI';
import { getTodayLog, type FoodLogEntry, type HealthState } from './healthStorage';

interface FoodScannerProps {
  state: HealthState;
  onUpdateState: (updater: (prev: HealthState) => HealthState) => void;
  onLogHealthAction?: (label: string) => void;
  onOpenDailyLog?: () => void;
  initialDescription?: string;
}

const TIER_COLORS: Record<FoodTier, { text: string; border: string; bg: string; label: string }> = {
  S: { text: 'text-emerald-700 dark:text-emerald-300', border: 'border-emerald-500/45', bg: 'bg-emerald-500/15', label: 'S-Tier · Элита' },
  A: { text: 'text-emerald-700 dark:text-emerald-300', border: 'border-emerald-400/40', bg: 'bg-emerald-500/10', label: 'A-Tier · База' },
  B: { text: 'text-amber-700 dark:text-amber-300', border: 'border-amber-500/45', bg: 'bg-amber-500/15', label: 'B-Tier · Умеренно' },
  C: { text: 'text-orange-700 dark:text-orange-300', border: 'border-orange-500/45', bg: 'bg-orange-500/15', label: 'C-Tier · Риск отёка' },
  F: { text: 'text-rose-700 dark:text-rose-300', border: 'border-rose-500/50', bg: 'bg-rose-500/15', label: 'F-Tier · Стоп-фактор' },
};

const BLOAT_META: Record<EdemaRisk, { label: string; cls: string }> = {
  low: { label: 'Низкий риск отёка', cls: 'text-emerald-700 dark:text-emerald-300 border-emerald-500/35 bg-emerald-500/10' },
  medium: { label: 'Средний риск отёка', cls: 'text-amber-700 dark:text-amber-300 border-amber-500/35 bg-amber-500/10' },
  high: { label: 'Высокий риск отёка', cls: 'text-rose-700 dark:text-rose-300 border-rose-500/40 bg-rose-500/10' },
};

const CUISINE_CHIPS: Array<{ id: FoodCuisine; label: string }> = [
  { id: 'home', label: 'Домашнее' },
  { id: 'cafe', label: 'Столовая/Кафе' },
  { id: 'fastfood', label: 'Фастфуд' },
];

const PLATE_CHIPS: Array<{ id: FoodPlateSize; label: string }> = [
  { id: 'small', label: 'Маленькая (~18см)' },
  { id: 'medium', label: 'Обычная (~24см)' },
  { id: 'large', label: 'Большая (~28см)' },
];

const OIL_CHIPS: Array<{ id: FoodOilLevel; label: string }> = [
  { id: 'minimal', label: 'Без/Минимум' },
  { id: 'medium', label: 'Средне' },
  { id: 'heavy', label: 'Жирное' },
];

const PORTION_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const TEXT_EXAMPLES = [
  'Тарелка плова 350г, салат ачучук и стакан колы',
  'Шаурма куриная средняя в лаваше с чесночным соусом',
  'Гречка 200г с куриной грудкой 150г и свежим огурцом',
  'Борщ со сметаной и 2 куска чёрного хлеба',
];

const MAX_HISTORY_ITEMS = 20;

export function FoodScanner({
  state,
  onUpdateState,
  onLogHealthAction,
  onOpenDailyLog,
  initialDescription,
}: FoodScannerProps) {
  const [image, setImage] = useState<CompressedFoodImage | null>(null);
  const [description, setDescription] = useState(initialDescription ?? '');

  useEffect(() => {
    if (typeof initialDescription === 'string' && initialDescription.trim()) {
      setDescription(initialDescription.trim());
    }
  }, [initialDescription]);
  const [cuisine, setCuisine] = useState<FoodCuisine | undefined>(undefined);
  const [plateSize, setPlateSize] = useState<FoodPlateSize | undefined>(undefined);
  const [oilLevel, setOilLevel] = useState<FoodOilLevel | undefined>(undefined);
  const [deepMode, setDeepMode] = useState(false);

  // Live WebRTC camera state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);

  // Scan execution state
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<FoodScanProgressEvent | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Result & fine-tuning state
  const [result, setResult] = useState<FoodScanResult | null>(null);
  const [portionMultiplier, setPortionMultiplier] = useState(1);
  const [oilDeltaGrams, setOilDeltaGrams] = useState(0);
  const [disabledComponents, setDisabledComponents] = useState<Set<number>>(new Set());
  const [addedFlash, setAddedFlash] = useState(false);
  const [waterAddedFlash, setWaterAddedFlash] = useState(false);

  const dateKey = todayIsoDate();
  const today = getTodayLog(state, dateKey);
  const history = state.foodScanHistory ?? [];

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      abortRef.current?.abort();
    };
  }, [stopCamera]);

  // Smooth elapsed timer while scanning
  useEffect(() => {
    if (!scanning) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      setElapsedSec((Date.now() - started) / 1000);
    }, 200);
    return () => window.clearInterval(id);
  }, [scanning]);

  const openLiveCamera = async () => {
    setCameraError(null);
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Камера недоступна в этом браузере. Используйте кнопку «Загрузить фото».');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {
            // Autoplay fallback handled by muted + playsInline
          });
        }
      });
    } catch {
      setCameraError('Не удалось открыть камеру. Проверьте разрешение или выберите фото с устройства.');
    }
  };

  const handleCaptureFrame = () => {
    if (!videoRef.current) return;
    try {
      const compressed = captureVideoFrameCompressed(videoRef.current, 1024, 0.85);
      setImage(compressed);
      setError(null);
      stopCamera();
    } catch (err: unknown) {
      setCameraError(err instanceof Error ? err.message : 'Ошибка захвата кадра.');
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    setCameraError(null);
    try {
      const compressed = await compressFoodImage(file, 1024, 0.85);
      setImage(compressed);
      stopCamera();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Не удалось обработать фото.');
    }
  };

  const resetResultAdjustments = () => {
    setPortionMultiplier(1);
    setOilDeltaGrams(0);
    setDisabledComponents(new Set());
    setAddedFlash(false);
    setWaterAddedFlash(false);
  };

  const canAnalyze = Boolean(image || description.trim().length > 0);

  const handleAnalyze = async () => {
    if (!canAnalyze || scanning) return;
    stopCamera();
    setError(null);
    setProgress({ stage: 'connecting', elapsedMs: 0, bytes: 0, approxTokens: 0 });
    setScanning(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const scanResult = await runFoodScan({
        imageBase64: image?.base64,
        mimeType: image?.mimeType,
        description: description.trim() || undefined,
        cuisine,
        plateSize,
        oilLevel,
        deepMode,
        signal: controller.signal,
        onProgress: setProgress,
      });

      setResult(scanResult);
      resetResultAdjustments();

      const inputMode: FoodScanHistoryItem['inputMode'] =
        image && description.trim() ? 'hybrid' : image ? 'photo' : 'text';

      const historyEntry: FoodScanHistoryItem = {
        id: crypto.randomUUID(),
        createdAt: scanResult.analyzedAt,
        inputMode,
        result: scanResult,
      };
      onUpdateState((prev) => ({
        ...prev,
        foodScanHistory: [historyEntry, ...(prev.foodScanHistory ?? [])].slice(0, MAX_HISTORY_ITEMS),
      }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Не удалось распознать блюдо.');
    } finally {
      setScanning(false);
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const adjusted = useMemo(() => {
    if (!result) return null;
    return recalculateAdjustedMeal(result, {
      portionMultiplier,
      oilDeltaGrams,
      disabledComponentIndices: disabledComponents,
    });
  }, [result, portionMultiplier, oilDeltaGrams, disabledComponents]);

  const toggleComponent = (idx: number) => {
    setDisabledComponents((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
    setAddedFlash(false);
  };

  const handleAddToDailyLog = () => {
    if (!result || !adjusted || adjusted.grams <= 0) return;

    const nameSuffix =
      Math.abs(portionMultiplier - 1) >= 0.05
        ? ` (${portionMultiplier.toFixed(2).replace(/\.?0+$/, '')}×)`
        : '';

    const entry: FoodLogEntry = {
      id: crypto.randomUUID(),
      foodId: `ai-scan-${Date.now()}`,
      name: `${result.dishName}${nameSuffix}`,
      tier: result.netguardImpact.tier,
      kcal: adjusted.totals.kcal,
      protein: adjusted.totals.protein,
      fat: adjusted.totals.fat,
      carbs: adjusted.totals.carbs,
      grams: adjusted.grams,
      sodiumMg: adjusted.totals.sodiumMg,
      fiber: adjusted.totals.fiber,
      sugar: adjusted.totals.sugar,
      source: 'ai-scan',
      bloatRisk: adjusted.bloatRisk,
      timestamp: Date.now(),
    };

    onUpdateState((prev) => {
      const cur = getTodayLog(prev, dateKey);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: {
            ...cur,
            foods: [entry, ...cur.foods],
          },
        },
      };
    });
    setAddedFlash(true);
    onLogHealthAction?.(`AI-Едамер: ${entry.name} (${entry.kcal} ккал)`);
  };

  const handleAddExtraWater = (ml: number) => {
    if (ml <= 0) return;
    onUpdateState((prev) => {
      const cur = getTodayLog(prev, dateKey);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: {
            ...cur,
            waterMl: Math.min(8000, cur.waterMl + ml),
          },
        },
      };
    });
    setWaterAddedFlash(true);
    onLogHealthAction?.(`Вода (AI-Едамер): +${ml} мл`);
  };

  const handleMarkSaltyNight = () => {
    onUpdateState((prev) => {
      const cur = getTodayLog(prev, dateKey);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: { ...cur, saltyNight: true },
        },
      };
    });
    onLogHealthAction?.('Отметка: солёное на ночь');
  };

  const handleRemoveHistory = (id: string) => {
    onUpdateState((prev) => ({
      ...prev,
      foodScanHistory: (prev.foodScanHistory ?? []).filter((item) => item.id !== id),
    }));
  };

  const handleOpenHistoryItem = (item: FoodScanHistoryItem) => {
    setResult(item.result);
    resetResultAdjustments();
    setError(null);
  };

  const stageLabel =
    progress?.stage === 'failover'
      ? progress.message || 'Переключение на резервный ключ…'
      : progress?.stage === 'generating'
        ? 'Декомпозиция компонентов и БЖУ…'
        : progress?.stage === 'analyzing'
          ? 'Оценка порции, масла и натрия…'
          : 'Подключение к ИИ-анализатору…';

  const tierStyle = result ? TIER_COLORS[result.netguardImpact.tier] : null;
  const bloatStyle = adjusted ? BLOAT_META[adjusted.bloatRisk] : null;

  return (
    <div className="space-y-6">
      {/* Input Panel */}
      <ObsidianPanel padding="md" className="space-y-5 border-amber-500/25">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              <Sparkles size={13} aria-hidden="true" />
              <span>AI-Едамер · Декомпозиция блюд и БЖУ</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-warm-900 dark:text-white">
              Сканер еды по фото или описанию
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/75 max-w-2xl">
              Распознаёт домашнюю, среднеазиатскую, кавказскую кухню, кафе и фастфуд. Разбирает блюдо по ингредиентам, считает скрытое масло, натрий и риск утреннего отёка.
            </p>
          </div>

          <label className="inline-flex items-center gap-2 text-[11px] text-warm-700 dark:text-amber-200/80 cursor-pointer shrink-0 pt-1">
            <input
              type="checkbox"
              checked={deepMode}
              onChange={(e) => setDeepMode(e.target.checked)}
              className="w-3.5 h-3.5 accent-amber-500 cursor-pointer"
            />
            <span>Углублённый режим</span>
          </label>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={cameraFileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="sr-only"
          aria-label="Снять фото на камеру"
        />
        <input
          ref={galleryFileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          onChange={handleFileChange}
          className="sr-only"
          aria-label="Загрузить фото еды из галереи"
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Camera / Photo zone */}
          <div className="lg:col-span-5 space-y-3">
            {cameraOpen ? (
              <div className="relative rounded-2xl overflow-hidden border border-amber-400/50 bg-black aspect-[4/3]">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                {/* Guide frame + 45 deg hint */}
                <div className="pointer-events-none absolute inset-4 rounded-xl border border-amber-300/45 border-dashed" />
                <div className="pointer-events-none absolute inset-x-3 top-3 rounded-xl bg-black/65 backdrop-blur-sm px-3 py-1.5 text-[11px] text-amber-100 leading-snug">
                  Снимайте под углом 45°, чтобы было видно глубину тарелки. Для точности можно положить рядом вилку/ложку.
                </div>
                <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleCaptureFrame}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#120E0A] font-semibold text-xs inline-flex items-center gap-1.5 shadow-lg cursor-pointer"
                  >
                    <Camera size={15} aria-hidden="true" />
                    Снять кадр
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-3 py-2 rounded-xl bg-black/75 border border-white/20 text-white text-xs cursor-pointer inline-flex items-center gap-1"
                  >
                    <X size={14} aria-hidden="true" />
                    Закрыть
                  </button>
                </div>
              </div>
            ) : image ? (
              <div className="relative rounded-2xl overflow-hidden border border-emerald-500/40 bg-black/40 aspect-[4/3]">
                <img
                  src={image.previewDataUrl}
                  alt="Предпросмотр блюда"
                  className="w-full h-full object-cover"
                />
                <div className="absolute left-2.5 bottom-2.5 rounded-lg bg-black/70 backdrop-blur-sm px-2.5 py-1 font-mono text-[10px] text-emerald-200 tabular-nums">
                  {image.width}×{image.height} · ~{image.kb} КБ
                </div>
                <button
                  type="button"
                  onClick={() => setImage(null)}
                  aria-label="Убрать фото"
                  className="absolute right-2.5 top-2.5 p-1.5 rounded-lg bg-black/75 border border-white/15 text-white hover:text-rose-300 cursor-pointer"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-amber-500/35 bg-warm-100/50 dark:bg-white/[0.03] p-4 aspect-[4/3] flex flex-col items-center justify-center text-center gap-3">
                <ScanLine size={28} className="text-amber-500/80" aria-hidden="true" />
                <p className="text-xs text-warm-700 dark:text-amber-100/80 max-w-xs leading-relaxed">
                  Снимайте под углом <span className="font-semibold text-amber-700 dark:text-amber-300">45°</span>, чтобы было видно глубину тарелки. Для точности можно положить рядом вилку или ложку.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={openLiveCamera}
                    className="ng-bio-btn px-3 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Camera size={14} aria-hidden="true" />
                    Камера
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraFileInputRef.current?.click()}
                    className="ng-knowledge-button px-3 py-2 text-xs inline-flex items-center gap-1.5 sm:hidden"
                  >
                    <ImagePlus size={14} aria-hidden="true" />
                    Фото с тел.
                  </button>
                  <button
                    type="button"
                    onClick={() => galleryFileInputRef.current?.click()}
                    className="ng-knowledge-button px-3 py-2 text-xs inline-flex items-center gap-1.5"
                  >
                    <Upload size={14} aria-hidden="true" />
                    Загрузить
                  </button>
                </div>
              </div>
            )}

            {image && !cameraOpen && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={openLiveCamera}
                  className="ng-knowledge-button px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                >
                  <Camera size={13} aria-hidden="true" />
                  Переснять
                </button>
                <button
                  type="button"
                  onClick={() => galleryFileInputRef.current?.click()}
                  className="ng-knowledge-button px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                >
                  <Upload size={13} aria-hidden="true" />
                  Другое фото
                </button>
              </div>
            )}

            {cameraError && (
              <p className="text-xs text-rose-700 dark:text-rose-300 flex items-start gap-1.5">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>{cameraError}</span>
              </p>
            )}
          </div>

          {/* Right: Hybrid text note + 1-tap context chips */}
          <div className="lg:col-span-7 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="food-scan-note"
                  className="block text-xs font-semibold text-warm-800 dark:text-amber-100"
                >
                  Описание или уточнение <span className="font-normal text-warm-500 dark:text-amber-200/60">(можно без фото)</span>
                </label>
                <textarea
                  id="food-scan-note"
                  rows={3}
                  maxLength={600}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Например: домашний плов с говядиной, ел половину; или гречка с курицей"
                  className="ng-knowledge-input w-full text-xs leading-relaxed resize-none"
                />
                {!image && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {TEXT_EXAMPLES.map((example) => (
                      <button
                        key={example}
                        type="button"
                        onClick={() => setDescription(example)}
                        className="text-[11px] px-2 py-1 rounded-lg border border-warm-300/80 dark:border-white/10 text-warm-600 dark:text-amber-200/70 hover:border-amber-400/60 hover:text-warm-900 dark:hover:text-white cursor-pointer transition-colors"
                      >
                        {example.length > 34 ? `${example.slice(0, 34)}…` : example}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Context Chips */}
              <div className="space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-warm-600 dark:text-amber-200/65 w-full sm:w-28 shrink-0">
                    Тип кухни:
                  </span>
                  {CUISINE_CHIPS.map((chip) => {
                    const active = cuisine === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setCuisine(active ? undefined : chip.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-amber-500/20 border-amber-400 text-amber-900 dark:text-amber-200'
                            : 'border-warm-300 dark:border-white/10 text-warm-700 dark:text-amber-100/70 hover:border-amber-400/50'
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-warm-600 dark:text-amber-200/65 w-full sm:w-28 shrink-0">
                    Размер тарелки:
                  </span>
                  {PLATE_CHIPS.map((chip) => {
                    const active = plateSize === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setPlateSize(active ? undefined : chip.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-900 dark:text-emerald-200'
                            : 'border-warm-300 dark:border-white/10 text-warm-700 dark:text-amber-100/70 hover:border-emerald-400/50'
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-warm-600 dark:text-amber-200/65 w-full sm:w-28 shrink-0">
                    Масло / соус:
                  </span>
                  {OIL_CHIPS.map((chip) => {
                    const active = oilLevel === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setOilLevel(active ? undefined : chip.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-orange-500/20 border-orange-400 text-orange-900 dark:text-orange-200'
                            : 'border-warm-300 dark:border-white/10 text-warm-700 dark:text-amber-100/70 hover:border-orange-400/50'
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Action CTA */}
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-warm-200 dark:border-white/10">
              {!scanning ? (
                <button
                  type="button"
                  disabled={!canAnalyze}
                  onClick={handleAnalyze}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-45 disabled:cursor-not-allowed text-[#120E0A] font-display font-bold text-sm cursor-pointer inline-flex items-center gap-2 shadow-[0_0_24px_-6px_rgba(245,158,11,0.65)] transition-all"
                >
                  <Sparkles size={16} aria-hidden="true" />
                  Распознать БЖУ
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCancel}
                  className="px-4 py-2.5 rounded-xl border border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-200 font-semibold text-xs cursor-pointer inline-flex items-center gap-2"
                >
                  <X size={14} aria-hidden="true" />
                  Отменить
                </button>
              )}

              {(image || description || cuisine || plateSize || oilLevel) && !scanning && (
                <button
                  type="button"
                  onClick={() => {
                    setImage(null);
                    setDescription('');
                    setCuisine(undefined);
                    setPlateSize(undefined);
                    setOilLevel(undefined);
                    setError(null);
                  }}
                  className="text-xs text-warm-500 hover:text-warm-900 dark:text-amber-200/60 dark:hover:text-white cursor-pointer inline-flex items-center gap-1"
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  Сбросить
                </button>
              )}

              {scanning && (
                <div className="flex items-center gap-2.5 text-xs text-amber-700 dark:text-amber-200 font-mono tabular-nums">
                  <Loader2 size={15} className="animate-spin shrink-0" aria-hidden="true" />
                  <span>{stageLabel}</span>
                  <span className="opacity-75">
                    {elapsedSec.toFixed(1)}с
                    {progress && progress.approxTokens > 0 ? ` · ~${progress.approxTokens} ток` : ''}
                    {progress?.provider ? ` · ${progress.provider.toUpperCase()}` : ''}
                    {progress?.keyLabel ? ` (${progress.keyLabel})` : ''}
                  </span>
                </div>
              )}
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/45 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-rose-500" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
          </div>
        </div>
      </ObsidianPanel>

      {/* Result HUD */}
      {result && adjusted && tierStyle && bloatStyle && (
        <ObsidianPanel padding="md" className={`space-y-5 ${tierStyle.border}`}>
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2.5 py-1 rounded-lg border font-mono text-xs font-extrabold ${tierStyle.border} ${tierStyle.bg} ${tierStyle.text}`}>
                  {tierStyle.label}
                </span>
                <span className="font-mono text-[11px] text-warm-600 dark:text-amber-200/75 tabular-nums">
                  Уверенность: {result.confidencePct}%
                </span>
                {result.durationMs > 0 && (
                  <span className="font-mono text-[11px] text-warm-500 dark:text-amber-200/55 inline-flex items-center gap-1 tabular-nums">
                    <Clock size={11} aria-hidden="true" />
                    {(result.durationMs / 1000).toFixed(1)}с
                  </span>
                )}
                {result.routeMeta && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-md border border-amber-500/25 bg-black/20 font-mono text-[10px] text-warm-700 dark:text-amber-200/85">
                    {formatRouteBadge(result.routeMeta)}
                  </span>
                )}
              </div>
              <h3 className="font-display text-2xl font-extrabold text-warm-900 dark:text-white">
                {result.dishName}
              </h3>
              <p className="text-xs text-warm-600 dark:text-amber-200/75 leading-relaxed">
                {result.confidenceNote}
              </p>
            </div>

            <div className="rounded-xl border border-warm-200 dark:border-white/10 bg-warm-100/60 dark:bg-white/[0.04] px-3.5 py-2.5 shrink-0 text-right font-mono tabular-nums">
              <div className="text-[10px] text-warm-600 dark:text-amber-200/65">Итоговый вес</div>
              <div className="text-xl font-extrabold text-warm-900 dark:text-white">
                {adjusted.grams} г
              </div>
              <div className="text-[10px] text-warm-500 dark:text-amber-200/55">
                диапазон {Math.round(result.gramsRange.min * portionMultiplier)}–{Math.round(result.gramsRange.max * portionMultiplier)} г
              </div>
            </div>
          </div>

          {/* Macro KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 font-mono tabular-nums">
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/12 px-3 py-2.5 text-center col-span-2 sm:col-span-1">
              <div className="text-[10px] text-amber-800 dark:text-amber-200/75 inline-flex items-center gap-1">
                <Flame size={11} aria-hidden="true" />Ккал
              </div>
              <div className="font-display text-xl font-extrabold text-amber-700 dark:text-amber-300 mt-0.5">
                {adjusted.totals.kcal}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-center">
              <div className="text-[10px] text-emerald-800 dark:text-emerald-200/75">Белки</div>
              <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5">
                {adjusted.totals.protein} г
              </div>
            </div>
            <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2.5 text-center">
              <div className="text-[10px] text-amber-800 dark:text-amber-200/75">Жиры</div>
              <div className="text-lg font-extrabold text-amber-700 dark:text-amber-200 mt-0.5">
                {adjusted.totals.fat} г
              </div>
            </div>
            <div className="rounded-xl border border-warm-200 dark:border-white/10 bg-warm-100/60 dark:bg-white/[0.04] px-3 py-2.5 text-center">
              <div className="text-[10px] text-warm-600 dark:text-amber-100/70">Углеводы</div>
              <div className="text-lg font-extrabold text-warm-900 dark:text-white mt-0.5">
                {adjusted.totals.carbs} г
              </div>
            </div>
            <div className="rounded-xl border border-warm-200 dark:border-white/10 bg-warm-100/50 dark:bg-white/[0.03] px-3 py-2.5 text-center">
              <div className="text-[10px] text-warm-600 dark:text-amber-100/65">Клетчатка</div>
              <div className="text-base font-bold text-warm-800 dark:text-amber-100 mt-1">
                {adjusted.totals.fiber} г
              </div>
            </div>
            <div className="rounded-xl border border-warm-200 dark:border-white/10 bg-warm-100/50 dark:bg-white/[0.03] px-3 py-2.5 text-center">
              <div className="text-[10px] text-warm-600 dark:text-amber-100/65">Сахар</div>
              <div className="text-base font-bold text-warm-800 dark:text-amber-100 mt-1">
                {adjusted.totals.sugar} г
              </div>
            </div>
            <div className={`rounded-xl border px-3 py-2.5 text-center ${
              adjusted.totals.sodiumMg >= 1200
                ? 'border-rose-500/40 bg-rose-500/10'
                : 'border-warm-200 dark:border-white/10 bg-warm-100/50 dark:bg-white/[0.03]'
            }`}>
              <div className="text-[10px] text-warm-600 dark:text-amber-100/65">Натрий</div>
              <div className={`text-base font-bold mt-1 ${
                adjusted.totals.sodiumMg >= 1200 ? 'text-rose-700 dark:text-rose-300' : 'text-warm-800 dark:text-amber-100'
              }`}>
                {adjusted.totals.sodiumMg} мг
              </div>
            </div>
          </div>

          {/* Fine-tuning sliders */}
          <div className="rounded-xl border border-warm-200 dark:border-white/10 bg-warm-100/50 dark:bg-white/[0.03] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-warm-800 dark:text-amber-100 inline-flex items-center gap-1.5">
                <SlidersHorizontal size={14} aria-hidden="true" />
                Подкрутить порцию и скрытое масло
              </span>
              {(portionMultiplier !== 1 || oilDeltaGrams !== 0 || disabledComponents.size > 0) && (
                <button
                  type="button"
                  onClick={resetResultAdjustments}
                  className="text-[11px] text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
                >
                  Вернуть как распознано
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-warm-700 dark:text-amber-100/80">Множитель порции</span>
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                    {portionMultiplier.toFixed(2).replace(/\.?0+$/, '')}× ({Math.round(result.estimatedGrams * portionMultiplier)} г)
                  </span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={2.5}
                  step={0.05}
                  value={portionMultiplier}
                  onChange={(e) => {
                    setPortionMultiplier(Number(e.target.value));
                    setAddedFlash(false);
                  }}
                  aria-label="Множитель порции"
                  className="w-full accent-amber-500 cursor-pointer"
                />
                <div className="flex flex-wrap gap-1.5">
                  {PORTION_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setPortionMultiplier(p);
                        setAddedFlash(false);
                      }}
                      className={`px-2 py-0.5 rounded-md font-mono text-[11px] border cursor-pointer tabular-nums ${
                        Math.abs(portionMultiplier - p) < 0.01
                          ? 'bg-amber-500/20 border-amber-400 text-amber-800 dark:text-amber-200 font-bold'
                          : 'border-warm-300 dark:border-white/10 text-warm-600 dark:text-amber-200/70'
                      }`}
                    >
                      {p}×
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-warm-700 dark:text-amber-100/80">Коррекция масла / жира</span>
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                    {oilDeltaGrams > 0 ? `+${oilDeltaGrams}` : oilDeltaGrams} г ({oilDeltaGrams >= 0 ? '+' : ''}{oilDeltaGrams * 9} ккал)
                  </span>
                </div>
                <input
                  type="range"
                  min={-15}
                  max={25}
                  step={1}
                  value={oilDeltaGrams}
                  onChange={(e) => {
                    setOilDeltaGrams(Number(e.target.value));
                    setAddedFlash(false);
                  }}
                  aria-label="Коррекция скрытого масла в граммах"
                  className="w-full accent-emerald-500 cursor-pointer"
                />
                <p className="text-[10px] text-warm-500 dark:text-amber-200/55">
                  1 ст. ложка масла ≈ 14 г (126 ккал). Уберите, если готовили без жарки, или добавьте.
                </p>
              </div>
            </div>
          </div>

          {/* Decomposed components table */}
          {adjusted.components.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-warm-800 dark:text-amber-100">
                Разбор ингредиентов <span className="font-normal text-warm-500 dark:text-amber-200/60">(снимите галочку, если не ели компонент)</span>
              </div>
              <div className="overflow-x-auto rounded-xl border border-warm-200 dark:border-white/10">
                <table className="w-full text-xs text-left font-mono tabular-nums">
                  <thead className="bg-warm-100/80 dark:bg-white/[0.04] text-[10px] text-warm-600 dark:text-amber-200/70">
                    <tr>
                      <th className="py-2 px-3 font-semibold font-sans">Компонент</th>
                      <th className="py-2 px-2 text-right font-semibold">Граммы</th>
                      <th className="py-2 px-2 text-right font-semibold">Ккал</th>
                      <th className="py-2 px-2 text-right font-semibold">Б</th>
                      <th className="py-2 px-2 text-right font-semibold">Ж</th>
                      <th className="py-2 px-3 text-right font-semibold">У</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-warm-200/70 dark:divide-white/[0.06]">
                    {adjusted.components.map((c) => {
                      const isHiddenFat = /масл|жир|соус|майон/i.test(c.name);
                      return (
                        <tr
                          key={`${c.baseIndex}-${c.name}`}
                          className={`${!c.active ? 'opacity-40 line-through' : ''} ${
                            isHiddenFat && c.active ? 'bg-amber-500/[0.06]' : ''
                          }`}
                        >
                          <td className="py-2 px-3 font-sans">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={c.active}
                                onChange={() => toggleComponent(c.baseIndex)}
                                className="w-3.5 h-3.5 accent-emerald-500 cursor-pointer"
                              />
                              <span className="text-warm-900 dark:text-amber-50">{c.name}</span>
                            </label>
                          </td>
                          <td className="py-2 px-2 text-right text-warm-700 dark:text-amber-100/80">{c.grams} г</td>
                          <td className="py-2 px-2 text-right font-bold text-amber-700 dark:text-amber-300">{c.kcal}</td>
                          <td className="py-2 px-2 text-right text-emerald-700 dark:text-emerald-300">{c.protein}</td>
                          <td className="py-2 px-2 text-right text-amber-700 dark:text-amber-200">{c.fat}</td>
                          <td className="py-2 px-3 text-right text-warm-700 dark:text-amber-100/80">{c.carbs}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* NetGuard Impact Panel */}
          <div className={`rounded-xl border p-4 space-y-3 ${bloatStyle.cls}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-display text-sm font-bold inline-flex items-center gap-1.5">
                <Droplets size={15} aria-hidden="true" />
                Влияние на лицо и воду · {bloatStyle.label}
              </div>
              {adjusted.extraWaterMl > 0 && (
                <span className="font-mono text-xs font-bold tabular-nums">
                  +{adjusted.extraWaterMl} мл воды
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed opacity-90">{result.netguardImpact.bloatReason}</p>
            <p className="text-xs leading-relaxed font-medium">{result.netguardImpact.advice}</p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {adjusted.extraWaterMl > 0 && (
                <button
                  type="button"
                  onClick={() => handleAddExtraWater(adjusted.extraWaterMl)}
                  className="ng-bio-btn px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  {waterAddedFlash ? <Check size={13} aria-hidden="true" /> : <Droplets size={13} aria-hidden="true" />}
                  {waterAddedFlash ? `Добавлено +${adjusted.extraWaterMl} мл` : `Выпил +${adjusted.extraWaterMl} мл воды`}
                </button>
              )}
              {adjusted.totals.sodiumMg >= 1100 && !today.saltyNight && (
                <button
                  type="button"
                  onClick={handleMarkSaltyNight}
                  className="px-3 py-1.5 rounded-lg border border-rose-500/45 bg-rose-500/15 text-rose-800 dark:text-rose-200 text-xs font-semibold cursor-pointer"
                >
                  Отметить «Солёное на ночь»
                </button>
              )}
            </div>
          </div>

          {/* Primary 1-click Add to Log CTA */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={adjusted.grams <= 0}
              onClick={handleAddToDailyLog}
              className={`px-5 py-3 rounded-xl font-display font-bold text-sm cursor-pointer inline-flex items-center gap-2 transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                addedFlash
                  ? 'bg-emerald-600 text-white shadow-[0_0_24px_-6px_rgba(16,185,129,0.75)]'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-[#071510] shadow-[0_0_24px_-6px_rgba(16,185,129,0.65)]'
              }`}
            >
              {addedFlash ? <Check size={16} aria-hidden="true" /> : <Flame size={16} aria-hidden="true" />}
              {addedFlash
                ? 'Добавлено в «Съедено сегодня»'
                : `Добавить в «Съедено сегодня» · ${adjusted.totals.kcal} ккал`}
            </button>

            {onOpenDailyLog && addedFlash && (
              <button
                type="button"
                onClick={onOpenDailyLog}
                className="ng-knowledge-button px-4 py-2.5 text-xs font-semibold"
              >
                Открыть «Продукты и БЖУ» →
              </button>
            )}
          </div>
        </ObsidianPanel>
      )}

      {/* Recent Scans History */}
      {history.length > 0 && (
        <ObsidianPanel padding="sm" className="space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-warm-800 dark:text-amber-100 inline-flex items-center gap-1.5">
              <History size={14} aria-hidden="true" />
              Недавние распознавания ({history.length})
            </span>
            <span className="text-[11px] text-warm-500 dark:text-amber-200/55">
              Нажмите, чтобы повторно открыть и добавить
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {history.slice(0, 9).map((item) => {
              const t = TIER_COLORS[item.result.netguardImpact.tier];
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-warm-200 dark:border-white/10 bg-warm-100/50 dark:bg-white/[0.03] px-3 py-2 text-xs hover:border-amber-400/50 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => handleOpenHistoryItem(item)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className={`font-mono text-[10px] font-extrabold shrink-0 ${t.text}`}>
                        {item.result.netguardImpact.tier}
                      </span>
                      <span className="truncate font-semibold text-warm-900 dark:text-amber-50">
                        {item.result.dishName}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-warm-600 dark:text-amber-200/65 tabular-nums mt-0.5">
                      {item.result.estimatedGrams}г · {item.result.totals.kcal} ккал · Б{item.result.totals.protein}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Удалить ${item.result.dishName} из истории`}
                    onClick={() => handleRemoveHistory(item.id)}
                    className="text-warm-400 hover:text-rose-500 cursor-pointer shrink-0 p-1"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </ObsidianPanel>
      )}
    </div>
  );
}
