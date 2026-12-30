import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Columns2,
  Loader2,
  ScanEye,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  LM,
  detectStaticFace3D,
  expandLandmarks,
  type Biometrics3D,
  type Point3D,
} from '../../services/faceBiometrics3D';
import { saveFacePhoto, type FaceAngle, type FacePhotoRecord } from './healthPhotoDb';

interface FaceBeforeAfterPanelProps {
  photos: FacePhotoRecord[];
  urls: Record<string, string>;
  selectedAngle: FaceAngle;
  onChangeAngle: (angle: FaceAngle) => void;
  beforeId: string;
  afterId: string;
  onChangeBeforeId: (id: string) => void;
  onChangeAfterId: (id: string) => void;
  onSwapPair: () => void;
  onPhotoEnriched: (updated: FacePhotoRecord) => void;
}

const ANGLE_LABELS: Record<FaceAngle, string> = {
  front: 'Фас',
  left: 'Профиль слева',
  right: 'Профиль справа',
};

function getEyeGeometry(pts: Point3D[] | null): { midX: number; midY: number; iod: number; angleRad: number } | null {
  if (!pts || pts.length < 468) return null;
  const left = pts[LM.IRIS_L] ?? {
    x: (pts[LM.EX_L].x + pts[LM.EN_L].x) * 0.5,
    y: (pts[LM.EX_L].y + pts[LM.EN_L].y) * 0.5,
    z: 0,
  };
  const right = pts[LM.IRIS_R] ?? {
    x: (pts[LM.EX_R].x + pts[LM.EN_R].x) * 0.5,
    y: (pts[LM.EX_R].y + pts[LM.EN_R].y) * 0.5,
    z: 0,
  };
  const dx = right.x - left.x;
  const dy = right.y - left.y;
  const iod = Math.hypot(dx, dy);
  if (iod < 0.02) return null;
  return {
    midX: (left.x + right.x) * 0.5,
    midY: (left.y + right.y) * 0.5,
    iod,
    angleRad: Math.atan2(dy, dx),
  };
}

/**
 * Renders a photo onto a fixed 540×680 canvas either raw (object-cover) or
 * similarity-aligned so both faces share exact inter-ocular distance, roll = 0°,
 * and eye midpoint at (50%, 38%).
 */
function renderAlignedFrame(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  pts: Point3D[] | null,
  align: boolean,
) {
  const cw = 540;
  const ch = 680;
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#0D0A07';
  ctx.fillRect(0, 0, cw, ch);

  const iw = img.naturalWidth || 1;
  const ih = img.naturalHeight || 1;
  const eye = align ? getEyeGeometry(pts) : null;

  if (eye) {
    // Convert normalized eye points to image pixel coordinates
    const eyeMidX = eye.midX * iw;
    const eyeMidY = eye.midY * ih;
    const eyeDistPx = Math.hypot(
      ((pts![LM.IRIS_R]?.x ?? pts![LM.EX_R].x) - (pts![LM.IRIS_L]?.x ?? pts![LM.EX_L].x)) * iw,
      ((pts![LM.IRIS_R]?.y ?? pts![LM.EX_R].y) - (pts![LM.IRIS_L]?.y ?? pts![LM.EX_L].y)) * ih,
    );
    const targetIodPx = cw * 0.34;
    const targetMidX = cw * 0.5;
    const targetMidY = ch * 0.38;
    const scale = eyeDistPx > 12 ? targetIodPx / eyeDistPx : Math.max(cw / iw, ch / ih);
    const anglePx = Math.atan2(
      ((pts![LM.IRIS_R]?.y ?? pts![LM.EX_R].y) - (pts![LM.IRIS_L]?.y ?? pts![LM.EX_L].y)) * ih,
      ((pts![LM.IRIS_R]?.x ?? pts![LM.EX_R].x) - (pts![LM.IRIS_L]?.x ?? pts![LM.EX_L].x)) * iw,
    );

    ctx.save();
    ctx.translate(targetMidX, targetMidY);
    ctx.rotate(-anglePx);
    ctx.scale(scale, scale);
    ctx.drawImage(img, -eyeMidX, -eyeMidY);
    ctx.restore();
  } else {
    // Standard center cover crop
    const scale = Math.max(cw / iw, ch / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
  }
}

function formatPhotoOption(p: FacePhotoRecord): string {
  const dt = new Date(p.createdAt);
  const dateStr = dt.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const timeStr = dt.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return `${dateStr} ${timeStr}${p.biometrics3D ? ' · 3D' : ''}`;
}

function DeltaCell({
  label,
  before,
  after,
  unit = '',
  lowerIsBetter = false,
  digits = 1,
}: {
  label: string;
  before: number;
  after: number;
  unit?: string;
  lowerIsBetter?: boolean;
  digits?: number;
}) {
  const diff = Number((after - before).toFixed(digits));
  const neutral = Math.abs(diff) < 10 ** -digits * 0.5;
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  return (
    <div className="rounded-xl border border-white/10 bg-[#120E0A] p-3 space-y-1">
      <div className="font-mono text-[9.5px] uppercase tracking-wider text-amber-200/60">{label}</div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-xs text-amber-100/80 tabular-nums">
          {before.toFixed(digits)}{unit} → <strong className="text-white">{after.toFixed(digits)}{unit}</strong>
        </span>
        {!neutral ? (
          <span
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border font-mono text-[9.5px] font-bold tabular-nums ${
              good
                ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                : 'border-rose-400/45 bg-rose-500/15 text-rose-300'
            }`}
          >
            {diff > 0 ? <TrendingUp size={10} aria-hidden="true" /> : <TrendingDown size={10} aria-hidden="true" />}
            {diff > 0 ? '+' : ''}{diff.toFixed(digits)}{unit}
          </span>
        ) : (
          <span className="font-mono text-[9.5px] text-amber-200/45">0{unit}</span>
        )}
      </div>
    </div>
  );
}

export function FaceBeforeAfterPanel({
  photos,
  urls,
  selectedAngle,
  onChangeAngle,
  beforeId,
  afterId,
  onChangeBeforeId,
  onChangeAfterId,
  onSwapPair,
  onPhotoEnriched,
}: FaceBeforeAfterPanelProps) {
  const [viewMode, setViewMode] = useState<'slider' | 'side'>('slider');
  const [autoAlign, setAutoAlign] = useState(true);
  const [sliderPos, setSliderPos] = useState(50);
  const [enriching, setEnriching] = useState(false);

  const beforeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const afterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sideBeforeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sideAfterCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const anglePhotos = useMemo(
    () => photos.filter((p) => p.angle === selectedAngle).sort((a, b) => a.createdAt - b.createdAt),
    [photos, selectedAngle],
  );

  const beforePhoto = useMemo(
    () => anglePhotos.find((p) => p.id === beforeId) ?? anglePhotos[0],
    [anglePhotos, beforeId],
  );
  const afterPhoto = useMemo(
    () => anglePhotos.find((p) => p.id === afterId) ?? anglePhotos[anglePhotos.length - 1],
    [anglePhotos, afterId],
  );

  const daysBetween = useMemo(() => {
    if (!beforePhoto || !afterPhoto) return 0;
    return Math.max(0, Math.round(Math.abs(afterPhoto.createdAt - beforePhoto.createdAt) / 86_400_000));
  }, [beforePhoto, afterPhoto]);

  // Automatically backfill missing 3D landmarks for older photos in IndexedDB
  useEffect(() => {
    let cancelled = false;
    const targets = [beforePhoto, afterPhoto].filter(
      (p): p is FacePhotoRecord => Boolean(p && (!p.biometrics3D || !p.landmarks)),
    );
    const uniqueTargets = Array.from(new Map(targets.map((p) => [p.id, p])).values());
    if (uniqueTargets.length === 0) return;

    setEnriching(true);
    void (async () => {
      for (const photo of uniqueTargets) {
        if (cancelled) break;
        const detected = await detectStaticFace3D(photo.blob, photo.angle);
        if (!detected || cancelled) continue;
        const updated: FacePhotoRecord = {
          ...photo,
          biometrics3D: detected.biometrics3D,
          landmarks: detected.landmarks,
        };
        try {
          await saveFacePhoto(updated);
          if (!cancelled) onPhotoEnriched(updated);
        } catch {
          // Ignore IDB update failure
        }
      }
      if (!cancelled) setEnriching(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [beforePhoto?.id, afterPhoto?.id, onPhotoEnriched]);

  // Render both images onto aligned canvases whenever pair / mode / align changes
  useEffect(() => {
    if (!beforePhoto || !afterPhoto) return;
    const bUrl = urls[beforePhoto.id];
    const aUrl = urls[afterPhoto.id];
    if (!bUrl || !aUrl) return;

    const bPts = beforePhoto.landmarks ? expandLandmarks(beforePhoto.landmarks) : null;
    const aPts = afterPhoto.landmarks ? expandLandmarks(afterPhoto.landmarks) : null;

    const bImg = new Image();
    bImg.onload = () => {
      if (beforeCanvasRef.current) renderAlignedFrame(beforeCanvasRef.current, bImg, bPts, autoAlign);
      if (sideBeforeCanvasRef.current) renderAlignedFrame(sideBeforeCanvasRef.current, bImg, bPts, autoAlign);
    };
    bImg.src = bUrl;

    const aImg = new Image();
    aImg.onload = () => {
      if (afterCanvasRef.current) renderAlignedFrame(afterCanvasRef.current, aImg, aPts, autoAlign);
      if (sideAfterCanvasRef.current) renderAlignedFrame(sideAfterCanvasRef.current, aImg, aPts, autoAlign);
    };
    aImg.src = aUrl;
  }, [beforePhoto, afterPhoto, urls, autoAlign, viewMode]);

  const bBio: Biometrics3D | undefined = beforePhoto?.biometrics3D;
  const aBio: Biometrics3D | undefined = afterPhoto?.biometrics3D;

  const conditionWarnings = useMemo(() => {
    if (!bBio || !aBio) return [];
    const list: string[] = [];
    const bLight = bBio.brightnessRaw ?? Math.round((bBio.lightingScore / 100) * 145);
    const aLight = aBio.brightnessRaw ?? Math.round((aBio.lightingScore / 100) * 145);
    const lightDeltaPct = bLight > 0 ? Math.round((Math.abs(aLight - bLight) / Math.max(bLight, aLight, 1)) * 100) : 0;
    if (lightDeltaPct > 25) {
      list.push(`Освещение отличается на ${lightDeltaPct}% (${bLight} vs ${aLight}/255).`);
    }
    const yawDiff = Math.abs(aBio.pose.yawDeg - bBio.pose.yawDeg);
    const pitchDiff = Math.abs(aBio.pose.pitchDeg - bBio.pose.pitchDeg);
    const rollDiff = Math.abs(aBio.pose.rollDeg - bBio.pose.rollDeg);
    if (yawDiff > 7 || pitchDiff > 7 || rollDiff > 7) {
      list.push(`Угол головы отличается (ΔYaw ${yawDiff.toFixed(1)}°, ΔPitch ${pitchDiff.toFixed(1)}°, ΔRoll ${rollDiff.toFixed(1)}°).`);
    }
    return list;
  }, [bBio, aBio]);

  const samePhoto = beforePhoto && afterPhoto && beforePhoto.id === afterPhoto.id;

  return (
    <div className="space-y-4">
      {/* Angle Filter & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['front', 'left', 'right'] as const).map((ang) => {
            const count = photos.filter((p) => p.angle === ang).length;
            return (
              <button
                key={ang}
                type="button"
                onClick={() => onChangeAngle(ang)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                  selectedAngle === ang
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200'
                    : 'border-warm-300 dark:border-white/10 text-warm-700 dark:text-amber-200/70'
                }`}
              >
                {ANGLE_LABELS[ang]} <span className="font-mono text-[10px] opacity-75">({count})</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoAlign((v) => !v)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
              autoAlign
                ? 'border-sky-400/60 bg-sky-500/15 text-sky-800 dark:text-sky-200'
                : 'border-warm-300 dark:border-white/10 text-warm-600 dark:text-amber-200/60'
            }`}
          >
            <ScanEye size={13} aria-hidden="true" />
            Авто-выравнивание: {autoAlign ? 'ВКЛ' : 'ВЫКЛ'}
          </button>

          <div className="inline-flex rounded-xl border border-warm-300 dark:border-white/10 overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => setViewMode('slider')}
              className={`px-2.5 py-1.5 inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'slider'
                  ? 'bg-amber-500/20 text-amber-900 dark:text-[#FEF08A] font-bold'
                  : 'text-warm-600 dark:text-amber-200/65'
              }`}
            >
              <SlidersHorizontal size={12} aria-hidden="true" />
              Шторка
            </button>
            <button
              type="button"
              onClick={() => setViewMode('side')}
              className={`px-2.5 py-1.5 inline-flex items-center gap-1 cursor-pointer border-l border-warm-300 dark:border-white/10 ${
                viewMode === 'side'
                  ? 'bg-amber-500/20 text-amber-900 dark:text-[#FEF08A] font-bold'
                  : 'text-warm-600 dark:text-amber-200/65'
              }`}
            >
              <Columns2 size={12} aria-hidden="true" />
              Рядом
            </button>
          </div>
        </div>
      </div>

      {anglePhotos.length === 0 ? (
        <div className="rounded-xl border border-dashed border-warm-300 dark:border-amber-500/25 p-8 text-center text-sm text-warm-600 dark:text-amber-200/75">
          Нет снимков в ракурсе <strong>«{ANGLE_LABELS[selectedAngle]}»</strong>. Сохраните фото через «3D Live-сканер» или «Загрузить».
        </div>
      ) : anglePhotos.length === 1 ? (
        <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-5 flex flex-col sm:flex-row items-center gap-4">
          {urls[anglePhotos[0].id] && (
            <img
              src={urls[anglePhotos[0].id]}
              alt="Первый чек-ин"
              className="w-24 h-32 rounded-xl object-cover border border-amber-400/40 shrink-0"
            />
          )}
          <div className="space-y-1 text-xs text-amber-900 dark:text-amber-100">
            <div className="font-bold text-sm">В ракурсе «{ANGLE_LABELS[selectedAngle]}» пока 1 снимок</div>
            <p className="opacity-85 leading-relaxed">
              Сделайте второй чек-ин в этом же ракурсе (через несколько дней или недель), чтобы открыть шторку «ДО / ПОСЛЕ», авто-выравнивание лиц и расчёт 3D-дельты.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Explicit Before / After selectors + Swap + Interval */}
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-center rounded-xl border border-amber-500/25 bg-[#120E0A] p-3">
            <div className="space-y-1">
              <label className="font-mono text-[10px] uppercase tracking-wider text-amber-300/80 block">
                Фото ДО (Точка отсчёта)
              </label>
              <select
                aria-label="Фото ДО"
                value={beforePhoto?.id ?? ''}
                onChange={(e) => onChangeBeforeId(e.target.value)}
                className="ng-knowledge-input !py-1.5 text-xs font-mono w-full"
              >
                {anglePhotos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatPhotoOption(p)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col items-center gap-1 pt-1">
              <button
                type="button"
                onClick={onSwapPair}
                title="Поменять ДО и ПОСЛЕ местами"
                className="px-2.5 py-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 cursor-pointer inline-flex items-center gap-1 text-[11px] font-semibold"
              >
                <ArrowLeftRight size={13} aria-hidden="true" />
                Поменять
              </button>
              <span className="font-mono text-[10px] text-emerald-300 whitespace-nowrap">
                Прошло: <strong>{daysBetween} дн.</strong>
              </span>
            </div>

            <div className="space-y-1">
              <label className="font-mono text-[10px] uppercase tracking-wider text-emerald-300/80 block">
                Фото ПОСЛЕ (Текущий срез)
              </label>
              <select
                aria-label="Фото ПОСЛЕ"
                value={afterPhoto?.id ?? ''}
                onChange={(e) => onChangeAfterId(e.target.value)}
                className="ng-knowledge-input !py-1.5 text-xs font-mono w-full"
              >
                {anglePhotos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatPhotoOption(p)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {enriching && (
            <div className="flex items-center gap-2 text-xs font-mono text-sky-300">
              <Loader2 size={13} className="animate-spin" aria-hidden="true" />
              Вычисляю 3D-точки MediaPipe для выравнивания старых снимков…
            </div>
          )}

          {samePhoto && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              Выбран один и тот же снимок для «ДО» и «ПОСЛЕ». Выберите разные даты выше.
            </div>
          )}

          {/* Condition Mismatch Warning */}
          {conditionWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-500/12 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-100">
              <AlertTriangle size={16} className="text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-bold text-amber-200">
                  Условия съёмки отличаются (свет/ракурс), визуальная разница может быть искажена
                </div>
                <div className="text-[11px] opacity-85 mt-0.5">{conditionWarnings.join(' ')}</div>
              </div>
            </div>
          )}

          {/* Viewer: Split Slider OR Side-by-Side */}
          {viewMode === 'slider' ? (
            <div className="relative mx-auto w-full max-w-[460px] rounded-2xl overflow-hidden border border-amber-500/35 bg-[#0D0A07] aspect-[540/680] select-none">
              <canvas ref={afterCanvasRef} className="absolute inset-0 w-full h-full object-contain" />
              <div
                className="absolute inset-0 overflow-hidden"
                style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
              >
                <canvas ref={beforeCanvasRef} className="absolute inset-0 w-full h-full object-contain" />
              </div>
              <div
                className="absolute inset-y-0 w-0.5 bg-[#FEF08A] shadow-[0_0_12px_rgba(254,240,138,0.9)] pointer-events-none"
                style={{ left: `${sliderPos}%` }}
                aria-hidden="true"
              >
                <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#120E0A] border-2 border-[#FEF08A] flex items-center justify-center text-[#FEF08A]">
                  <ArrowLeftRight size={12} />
                </div>
              </div>
              <span className="ng-compare-badge left-2.5">
                ДО · {beforePhoto ? new Date(beforePhoto.createdAt).toLocaleDateString('ru-RU') : ''}
              </span>
              <span className="ng-compare-badge right-2.5">
                ПОСЛЕ · {afterPhoto ? new Date(afterPhoto.createdAt).toLocaleDateString('ru-RU') : ''}
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={sliderPos}
                aria-label="Шторка сравнения ДО и ПОСЛЕ"
                onChange={(e) => setSliderPos(Number(e.target.value))}
                className="ng-compare-range"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative rounded-2xl overflow-hidden border border-amber-500/35 bg-[#0D0A07] aspect-[540/680]">
                <canvas ref={sideBeforeCanvasRef} className="w-full h-full object-contain" />
                <span className="ng-compare-badge left-2.5">
                  ДО · {beforePhoto ? new Date(beforePhoto.createdAt).toLocaleDateString('ru-RU') : ''}
                </span>
              </div>
              <div className="relative rounded-2xl overflow-hidden border border-emerald-500/40 bg-[#0D0A07] aspect-[540/680]">
                <canvas ref={sideAfterCanvasRef} className="w-full h-full object-contain" />
                <span className="ng-compare-badge right-2.5">
                  ПОСЛЕ · {afterPhoto ? new Date(afterPhoto.createdAt).toLocaleDateString('ru-RU') : ''}
                </span>
              </div>
            </div>
          )}

          {/* Mathematical 3D Delta Table */}
          {bBio && aBio && (
            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] uppercase tracking-wider text-amber-300">
                <span>Математическая 3D-дельта (MediaPipe · без ИИ)</span>
                <span className="text-amber-200/60">
                  {autoAlign && beforePhoto?.landmarks && afterPhoto?.landmarks ? 'Зрачки выровнены' : 'Исходный кроп'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                <DeltaCell
                  label="Ширина щёк / Zy (отёчность)"
                  before={bBio.cheekWidthRatio * 100}
                  after={aBio.cheekWidthRatio * 100}
                  unit="%"
                  lowerIsBetter
                />
                <DeltaCell
                  label="Челюсть Go / Zy"
                  before={bBio.jawToZygomaRatio}
                  after={aBio.jawToZygomaRatio}
                  digits={2}
                />
                <DeltaCell
                  label="Симметрия лица"
                  before={bBio.symmetryPct}
                  after={aBio.symmetryPct}
                  unit="%"
                />
                <DeltaCell
                  label="Кантус (L / R средн.)"
                  before={(bBio.canthalTiltLeftDeg + bBio.canthalTiltRightDeg) / 2}
                  after={(aBio.canthalTiltLeftDeg + aBio.canthalTiltRightDeg) / 2}
                  unit="°"
                />
                <DeltaCell
                  label="Поза Yaw / Pitch Δ"
                  before={Math.abs(bBio.pose.yawDeg) + Math.abs(bBio.pose.pitchDeg)}
                  after={Math.abs(aBio.pose.yawDeg) + Math.abs(aBio.pose.pitchDeg)}
                  unit="°"
                  lowerIsBetter
                />
                <DeltaCell
                  label="Освещённость (свет/255)"
                  before={bBio.brightnessRaw ?? Math.round((bBio.lightingScore / 100) * 145)}
                  after={aBio.brightnessRaw ?? Math.round((aBio.lightingScore / 100) * 145)}
                  digits={0}
                />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
