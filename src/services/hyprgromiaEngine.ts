/**
 * Local real-time 478-landmark geometric archetype matcher & chart slicer
 * for the fun "Hyprgromia" AR overlay mode.
 *
 * Strictly client-side, zero network calls, zero LLM latency.
 */

import type { CSSProperties } from 'react';
import { LM, type Biometrics3D, type Point3D } from './faceBiometrics3D';

export const HYPRGROMIA_CHART_URL = '/assets/hyprgromia-chart.jpg';

export type HyprgromiaTierId =
  | 'sub3'
  | 'sub5'
  | 'ltn'
  | 'mtn'
  | 'htn'
  | 'chad'
  | 'true_adam';

export interface HyprgromiaTierMeta {
  id: HyprgromiaTierId;
  code: string;
  labelRu: string;
  shortLabelRu: string;
  /** Row & col on the 3×3 chart grid (3 + 3 + 1 centered) */
  row: 0 | 1 | 2;
  col: 0 | 1 | 2;
  /** Ideal composite index center (0..100) used for Gaussian match distribution */
  centerIndex: number;
  /** Minimum index boundary where this tier begins */
  minIndex: number;
  /** Accent color calibrated for the Obsidian AR HUD */
  accentHex: string;
  /** Light description shown on inspect / snapshot */
  summaryRu: string;
}

export const HYPRGROMIA_TIERS: readonly HyprgromiaTierMeta[] = [
  {
    id: 'sub3',
    code: 'sub 3',
    labelRu: 'Уровень старта',
    shortLabelRu: 'Старт',
    row: 0,
    col: 0,
    centerIndex: 24,
    minIndex: 0,
    accentHex: '#94A3B8',
    summaryRu: 'Базовая отправная точка. Лёгкая асимметрия, мягкая линия овала или неудачный ракурс.',
  },
  {
    id: 'sub5',
    code: 'sub 5',
    labelRu: 'Базовый порог',
    shortLabelRu: 'Порог',
    row: 0,
    col: 1,
    centerIndex: 38,
    minIndex: 31,
    accentHex: '#A78BFA',
    summaryRu: 'Есть задел по симметрии и пропорциям, но свет, отёчность или осанка слегка смазывают линии.',
  },
  {
    id: 'ltn',
    code: 'LTN',
    labelRu: 'Ниже среднего',
    shortLabelRu: 'Ниже ср.',
    row: 0,
    col: 2,
    centerIndex: 50,
    minIndex: 44,
    accentHex: '#FBBF24',
    summaryRu: 'Ровный естественный баланс. Пара привычек по сну, воде и посадке шеи быстро выведут выше.',
  },
  {
    id: 'mtn',
    code: 'MTN',
    labelRu: 'Золотая середина',
    shortLabelRu: 'Середина',
    row: 1,
    col: 0,
    centerIndex: 62,
    minIndex: 56,
    accentHex: '#38BDF8',
    summaryRu: 'Уверенные гармоничные пропорции, спокойная ось лица и опрятная геометрия средней трети.',
  },
  {
    id: 'htn',
    code: 'HTN',
    labelRu: 'Выше среднего',
    shortLabelRu: 'Выше ср.',
    row: 1,
    col: 1,
    centerIndex: 74,
    minIndex: 68,
    accentHex: '#34D399',
    summaryRu: 'Выразительные скулы, чёткий контур челюсти и собранная симметрия заметно выше нормы.',
  },
  {
    id: 'chad',
    code: 'Chad',
    labelRu: 'Топ-типаж',
    shortLabelRu: 'Топ',
    row: 1,
    col: 2,
    centerIndex: 85,
    minIndex: 79,
    accentHex: '#10B981',
    summaryRu: 'Резкая линия челюсти, сильный fWHR, положительный наклон глаз и отличная фронтальная ось.',
  },
  {
    id: 'true_adam',
    code: 'True Adam',
    labelRu: 'Легендарный абсолют',
    shortLabelRu: 'Абсолют',
    row: 2,
    col: 1,
    centerIndex: 95,
    minIndex: 90,
    accentHex: '#FDE047',
    summaryRu: 'Максимальное совпадение всех 478 точек с классическим геометрическим эталоном.',
  },
] as const;

export interface HyprgromiaTierScore {
  tier: HyprgromiaTierMeta;
  pct: number;
}

export interface HyprgromiaRawMetrics {
  symmetryPct: number;
  fwhr: number;
  canthalTiltDeg: number;
  canthalLabelRu: 'Позитивный' | 'Нейтральный' | 'Негативный';
  eyeSpacingRatio: number; // ideal ~ 1.0 (intercanthal / eye width)
  eyeSpacingLabelRu: string;
  jawToZygomaRatio: number;
  gonialAngleDeg: number;
  chinProjectionRatio: number;
  chinBalancePct: number;
  jawlineScore: number; // 1..10
  thirdsUpperPct: number;
  thirdsMiddlePct: number;
  thirdsLowerPct: number;
  thirdsBalancePct: number; // 0..100
  freshnessScore: number; // 0..100 visual/de-bloat proxy
  lightingScore: number;
  faceScale: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  poseOk: boolean;
  poseHintRu: string;
  rawIndex: number; // 0..100
}

export interface HyprgromiaMatchResult {
  metrics: HyprgromiaRawMetrics;
  overallIndex: number; // EMA-smoothed 0..100
  bestTier: HyprgromiaTierMeta;
  bestPct: number;
  nextTier: HyprgromiaTierMeta | null;
  progressToNextPct: number;
  pointsToNext: number;
  distribution: HyprgromiaTierScore[]; // sorted descending by pct, sums to 100
  byId: Record<HyprgromiaTierId, number>;
  commentsRu: string[];
}

export type HyprgromiaCropMap = Record<HyprgromiaTierId, string>;

const clamp = (v: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, v));

const round = (v: number, digits = 2): number => {
  if (!Number.isFinite(v)) return 0;
  const m = 10 ** digits;
  return Math.round(v * m) / m;
};

const dist2 = (a: Point3D, b: Point3D): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Pure CSS background-crop fallback for any grid cell (3×3 chart: 3 + 3 + 1).
 * Works immediately before canvas slicing completes.
 */
export function getTierCssCropStyle(tier: HyprgromiaTierMeta): CSSProperties {
  const xPos = tier.col === 0 ? '0%' : tier.col === 1 ? '50%' : '100%';
  const yPos = tier.row === 0 ? '0%' : tier.row === 1 ? '50%' : '100%';
  return {
    backgroundImage: `url(${HYPRGROMIA_CHART_URL})`,
    backgroundSize: '300% 300%',
    backgroundPosition: `${xPos} ${yPos}`,
    backgroundRepeat: 'no-repeat',
  };
}

let cachedCrops: HyprgromiaCropMap | null = null;
let pendingCropPromise: Promise<HyprgromiaCropMap | null> | null = null;

/**
 * Slices the single 3×3 (3+3+1) chart image into 7 clean, divider-free square portraits.
 * Caches result in module memory so reopening Hyprgromia is instant.
 */
export function sliceHyprgromiaChart(url = HYPRGROMIA_CHART_URL): Promise<HyprgromiaCropMap | null> {
  if (cachedCrops && url === HYPRGROMIA_CHART_URL) {
    return Promise.resolve(cachedCrops);
  }
  if (pendingCropPromise && url === HYPRGROMIA_CHART_URL) {
    return pendingCropPromise;
  }

  const task = new Promise<HyprgromiaCropMap | null>((resolve) => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') {
      resolve(null);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        if (iw < 60 || ih < 60) {
          resolve(null);
          return;
        }

        const cellW = iw / 3;
        const cellH = ih / 3;
        // Inset slightly so any 1–2px grid divider lines vanish completely
        const insetX = cellW * 0.032;
        const insetTop = cellH * 0.024;
        const insetBottom = cellH * 0.032;
        const outSize = 240;

        const out = {} as HyprgromiaCropMap;
        const canvas = document.createElement('canvas');
        canvas.width = outSize;
        canvas.height = outSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }

        for (const tier of HYPRGROMIA_TIERS) {
          const sx = tier.col * cellW + insetX;
          const sy = tier.row * cellH + insetTop;
          const sw = Math.max(1, cellW - insetX * 2);
          const sh = Math.max(1, cellH - insetTop - insetBottom);

          // Draw cleanly covering square portrait output (slight zoom-in on head)
          const srcAspect = sw / sh;
          let cx = sx;
          let cy = sy;
          let cw = sw;
          let ch = sh;
          if (srcAspect > 1) {
            cw = sh;
            cx = sx + (sw - cw) / 2;
          } else {
            ch = sw;
            cy = sy + (sh - ch) * 0.25;
          }

          ctx.clearRect(0, 0, outSize, outSize);
          ctx.drawImage(img, cx, cy, cw, ch, 0, 0, outSize, outSize);
          out[tier.id] = canvas.toDataURL('image/jpeg', 0.9);
        }

        if (url === HYPRGROMIA_CHART_URL) {
          cachedCrops = out;
        }
        resolve(out);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });

  if (url === HYPRGROMIA_CHART_URL) {
    pendingCropPromise = task;
    void task.finally(() => {
      if (!cachedCrops) pendingCropPromise = null;
    });
  }
  return task;
}

/**
 * Computes raw geometric metrics and archetype index from 478 MediaPipe landmarks.
 */
export function computeHyprgromiaMetrics(
  landmarks: readonly Point3D[],
  bio: Biometrics3D,
): HyprgromiaRawMetrics {
  const exL = landmarks[LM.EX_L];
  const enL = landmarks[LM.EN_L];
  const enR = landmarks[LM.EN_R];
  const exR = landmarks[LM.EX_R];
  const goL = landmarks[LM.GO_L];
  const goR = landmarks[LM.GO_R];
  const nose = landmarks[LM.NOSE_TIP];
  const pog = landmarks[LM.POG];
  const mouthL = landmarks[LM.MOUTH_L];
  const mouthR = landmarks[LM.MOUTH_R];

  // Pose readiness check (frontal needed for honest geometric match)
  let poseOk = true;
  let poseHintRu = '';
  if (bio.faceScale > 0.78) {
    poseOk = false;
    poseHintRu = 'Отодвиньтесь немного дальше — широкий угол искажает пропорции';
  } else if (bio.faceScale < 0.24) {
    poseOk = false;
    poseHintRu = 'Подойдите ближе к камере для точного матча по 478 точкам';
  } else if (Math.abs(bio.pose.yawDeg) > 15 || Math.abs(bio.pose.pitchDeg) > 16 || Math.abs(bio.pose.rollDeg) > 11) {
    poseOk = false;
    poseHintRu = 'Смотрите прямо в камеру для точного матча';
  } else if (bio.lightingScore < 35) {
    poseOk = false;
    poseHintRu = 'Добавьте фронтальный свет, чтобы линии считывались чётче';
  }

  // Canthal tilt average
  const canthalTiltDeg = round((bio.canthalTiltLeftDeg + bio.canthalTiltRightDeg) / 2, 1);
  const canthalLabelRu: 'Позитивный' | 'Нейтральный' | 'Негативный' =
    canthalTiltDeg >= 2.0 ? 'Позитивный' : canthalTiltDeg <= -1.2 ? 'Негативный' : 'Нейтральный';

  // Eye spacing ratio (intercanthal / average eye width, ideal ~1.0)
  const leftEyeW = Math.max(1e-4, dist2(exL, enL));
  const rightEyeW = Math.max(1e-4, dist2(enR, exR));
  const avgEyeW = (leftEyeW + rightEyeW) / 2;
  const intercanthal = dist2(enL, enR);
  const eyeSpacingRatio = round(clamp(intercanthal / avgEyeW, 0.7, 1.5), 2);
  const eyeSpacingLabelRu =
    eyeSpacingRatio < 0.92 ? 'Близкая посадка' : eyeSpacingRatio > 1.16 ? 'Широкая посадка' : 'Гармоничная';

  // Facial thirds balance (ideal 33 / 33 / 33)
  const { upperPct, middlePct, lowerPct } = bio.facialThirds;
  const thirdsDev =
    Math.abs(upperPct - 33.3) + Math.abs(middlePct - 33.3) + Math.abs(lowerPct - 33.3);
  const thirdsBalancePct = Math.round(clamp(100 - thirdsDev * 2.4, 20, 99));

  // Chin midline balance
  const jawMidX = (goL.x + goR.x) / 2;
  const jawSpan = Math.max(1e-4, Math.abs(goR.x - goL.x));
  const chinOffset = Math.abs(pog.x - (jawMidX * 0.6 + nose.x * 0.4)) / jawSpan;
  const mouthTilt = Math.abs(mouthL.y - mouthR.y) / jawSpan;
  const chinBalancePct = Math.round(clamp(100 - (chinOffset * 180 + mouthTilt * 90), 40, 99));

  // Jawline & gonial angle score (1..10)
  const gonialAngleDeg = round(bio.gonialAngleProfileDeg ?? 126, 1);
  // Ideal front-estimated gonial proxy ~118–130°, ideal Go/Zy ~0.76–0.90
  const jawRatioScore = clamp(1 - Math.abs(bio.jawToZygomaRatio - 0.83) / 0.24, 0, 1);
  const gonialScore = clamp(1 - Math.abs(gonialAngleDeg - 122) / 28, 0, 1);
  const chinProjScore = clamp(1 - Math.abs(bio.chinProjectionRatio - 0.58) / 0.48, 0, 1);
  const jawlineScore = round(clamp(2.8 + (jawRatioScore * 0.45 + gonialScore * 0.3 + chinProjScore * 0.25) * 7.2, 1, 10), 1);

  // Freshness / tone proxy (cheek fullness / tension / lighting balance)
  const bloatScore = clamp(1 - Math.max(0, bio.cheekWidthRatio - 0.72) / 0.26, 0, 1);
  const tensionSum =
    bio.blendshapesTension.browFurrow +
    bio.blendshapesTension.eyeSquint +
    bio.blendshapesTension.jawClench * 0.5;
  const calmScore = clamp(1 - tensionSum / 2.0, 0, 1);
  const lightNorm = clamp(bio.lightingScore / 100, 0.25, 1);
  const freshnessScore = Math.round(clamp((bloatScore * 0.48 + calmScore * 0.24 + lightNorm * 0.28) * 100, 28, 98));

  // Individual normalized sub-scores (0..1)
  const symNorm = clamp((bio.symmetryPct - 62) / 36, 0, 1);
  const fwhrNorm = clamp(1 - Math.abs(bio.fwhr - 1.93) / 0.58, 0, 1);
  const canthalNorm = clamp((canthalTiltDeg + 3.5) / 10.5, 0, 1);
  const spacingNorm = clamp(1 - Math.abs(eyeSpacingRatio - 1.03) / 0.36, 0, 1);
  const thirdsNorm = thirdsBalancePct / 100;
  const jawNorm = (jawlineScore - 1) / 9;
  const freshNorm = freshnessScore / 100;

  // Weighted composite (calibrated to produce a lively, realistic spread across MTN–Chad, with sub3–sub5 and true_adam reachable!)
  const rawScore01 =
    symNorm * 0.22 +
    jawNorm * 0.23 +
    fwhrNorm * 0.16 +
    canthalNorm * 0.14 +
    thirdsNorm * 0.11 +
    spacingNorm * 0.06 +
    freshNorm * 0.08;

  const rawIndex = round(clamp(16 + rawScore01 * 82, 12, 99), 1);

  return {
    symmetryPct: round(bio.symmetryPct, 1),
    fwhr: round(bio.fwhr, 2),
    canthalTiltDeg,
    canthalLabelRu,
    eyeSpacingRatio,
    eyeSpacingLabelRu,
    jawToZygomaRatio: round(bio.jawToZygomaRatio, 3),
    gonialAngleDeg,
    chinProjectionRatio: round(bio.chinProjectionRatio, 2),
    chinBalancePct,
    jawlineScore,
    thirdsUpperPct: upperPct,
    thirdsMiddlePct: middlePct,
    thirdsLowerPct: lowerPct,
    thirdsBalancePct,
    freshnessScore,
    lightingScore: bio.lightingScore,
    faceScale: bio.faceScale,
    yawDeg: bio.pose.yawDeg,
    pitchDeg: bio.pose.pitchDeg,
    rollDeg: bio.pose.rollDeg,
    poseOk,
    poseHintRu,
    rawIndex,
  };
}

function buildDistribution(index: number): {
  distribution: HyprgromiaTierScore[];
  byId: Record<HyprgromiaTierId, number>;
} {
  // Gaussian affinity kernel around each archetype center (sigma = 8.6 gives clean top-2/3 blend)
  const sigma = 8.6;
  const rawWeights = HYPRGROMIA_TIERS.map((tier) => {
    const d = index - tier.centerIndex;
    return Math.exp(-(d * d) / (2 * sigma * sigma));
  });
  const total = rawWeights.reduce((acc, w) => acc + w, 0) || 1;

  const exact = rawWeights.map((w) => (w / total) * 100);
  const rounded = exact.map((x) => Math.floor(x));
  let remainder = 100 - rounded.reduce((a, b) => a + b, 0);
  const orderByFrac = exact
    .map((val, idx) => ({ idx, frac: val - Math.floor(val) }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remainder; i += 1) {
    rounded[orderByFrac[i % orderByFrac.length].idx] += 1;
  }

  const byId = {} as Record<HyprgromiaTierId, number>;
  const list: HyprgromiaTierScore[] = HYPRGROMIA_TIERS.map((tier, idx) => {
    byId[tier.id] = rounded[idx];
    return { tier, pct: rounded[idx] };
  });

  list.sort((a, b) => b.pct - a.pct);
  return { distribution: list, byId };
}

function buildCommentsRu(m: HyprgromiaRawMetrics): string[] {
  const strengths: string[] = [];
  const tweaks: string[] = [];

  if (m.jawlineScore >= 7.6) strengths.push('чёткая линия челюсти');
  else if (m.jawlineScore <= 5.4) tweaks.push('угол челюсти можно подчеркнуть ракурсом и осанкой');

  if (m.canthalTiltDeg >= 2.2) strengths.push('хороший позитивный наклон глаз');
  else if (m.canthalTiltDeg <= -1.0) tweaks.push('слегка опущенные внешние углы глаз');

  if (m.symmetryPct >= 90) strengths.push('очень ровная симметрия осей');
  else if (m.symmetryPct < 81) tweaks.push('небольшая асимметрия по осям');

  if (m.fwhr >= 1.82 && m.fwhr <= 2.08) strengths.push(`сильный индекс fWHR (${m.fwhr.toFixed(2)})`);
  else if (m.fwhr < 1.72) tweaks.push('вытянутый овал снижает fWHR');

  if (m.thirdsBalancePct >= 86) strengths.push('сбалансированные трети лица');
  else if (m.thirdsBalancePct < 70) tweaks.push('трети лица чуть смещены от 33/33/33');

  if (m.freshnessScore < 66) tweaks.push('лёгкий отёк или нехватка света чуть сбавляют балл');
  else if (m.freshnessScore >= 82) strengths.push('свежий тонус без лишнего отёка');

  const lines: string[] = [];
  if (strengths.length > 0 && tweaks.length > 0) {
    lines.push(`${capitalize(strengths.slice(0, 2).join(', '))}, но ${tweaks[0]}.`);
  } else if (strengths.length > 0) {
    lines.push(`${capitalize(strengths.slice(0, 3).join(', '))} — отличная геометрия!`);
  } else if (tweaks.length > 0) {
    lines.push(`${capitalize(tweaks.slice(0, 2).join(' и '))}.`);
  } else {
    lines.push('Ровная база — держите голову прямо и следите за светом.');
  }

  if (m.lightingScore < 48) {
    lines.push('Подсветка спереди даст более точный и стабильный замер.');
  } else if (m.jawlineScore >= 7.2 && m.symmetryPct >= 88) {
    lines.push('Чуть опущенный подбородок и ровная шея добавляют рельеф кадру.');
  } else if (m.freshnessScore < 68) {
    lines.push('Стакан воды и прохладное умывание быстро подтянут индекс свежести.');
  }

  return lines.slice(0, 2);
}

function capitalize(str: string): string {
  if (!str) return '';
  return str[0].toUpperCase() + str.slice(1);
}

/**
 * Exponential Moving Average smoother (~1.2–1.5s settling window)
 * with tier hysteresis so live readouts never jitter or flicker between archetypes.
 */
export class HyprgromiaSmoother {
  private state: HyprgromiaRawMetrics | null = null;
  private smoothedIndex: number | null = null;
  private lastTsMs: number | null = null;
  private activeTierId: HyprgromiaTierId | null = null;

  reset(): void {
    this.state = null;
    this.smoothedIndex = null;
    this.lastTsMs = null;
    this.activeTierId = null;
  }

  update(raw: HyprgromiaRawMetrics, tsMs: number): HyprgromiaMatchResult {
    const dtSec = this.lastTsMs === null ? 0.033 : clamp((tsMs - this.lastTsMs) / 1000, 0.008, 0.25);
    this.lastTsMs = tsMs;

    // If user stays off-angle, freeze score drift gently so turning sideways doesn't crash the rank
    const tauMetrics = 0.55; // ~1.2-1.5s for ~90% settling
    const alphaMetrics = this.state === null ? 1 : 1 - Math.exp(-dtSec / tauMetrics);
    const tauIndex = raw.poseOk ? 0.72 : 4.5;
    const alphaIndex = this.smoothedIndex === null ? 1 : 1 - Math.exp(-dtSec / tauIndex);

    const lerp = (prev: number, next: number, a: number) => prev + (next - prev) * a;

    if (!this.state) {
      this.state = { ...raw };
    } else {
      const s = this.state;
      this.state = {
        ...raw,
        symmetryPct: round(lerp(s.symmetryPct, raw.symmetryPct, alphaMetrics), 1),
        fwhr: round(lerp(s.fwhr, raw.fwhr, alphaMetrics), 2),
        canthalTiltDeg: round(lerp(s.canthalTiltDeg, raw.canthalTiltDeg, alphaMetrics), 1),
        eyeSpacingRatio: round(lerp(s.eyeSpacingRatio, raw.eyeSpacingRatio, alphaMetrics), 2),
        jawToZygomaRatio: round(lerp(s.jawToZygomaRatio, raw.jawToZygomaRatio, alphaMetrics), 3),
        gonialAngleDeg: round(lerp(s.gonialAngleDeg, raw.gonialAngleDeg, alphaMetrics), 1),
        chinProjectionRatio: round(lerp(s.chinProjectionRatio, raw.chinProjectionRatio, alphaMetrics), 2),
        chinBalancePct: Math.round(lerp(s.chinBalancePct, raw.chinBalancePct, alphaMetrics)),
        jawlineScore: round(lerp(s.jawlineScore, raw.jawlineScore, alphaMetrics), 1),
        thirdsUpperPct: Math.round(lerp(s.thirdsUpperPct, raw.thirdsUpperPct, alphaMetrics)),
        thirdsMiddlePct: Math.round(lerp(s.thirdsMiddlePct, raw.thirdsMiddlePct, alphaMetrics)),
        thirdsLowerPct: Math.round(lerp(s.thirdsLowerPct, raw.thirdsLowerPct, alphaMetrics)),
        thirdsBalancePct: Math.round(lerp(s.thirdsBalancePct, raw.thirdsBalancePct, alphaMetrics)),
        freshnessScore: Math.round(lerp(s.freshnessScore, raw.freshnessScore, alphaMetrics)),
      };
      this.state.thirdsLowerPct = Math.max(0, 100 - this.state.thirdsUpperPct - this.state.thirdsMiddlePct);
      this.state.canthalLabelRu =
        this.state.canthalTiltDeg >= 2.0
          ? 'Позитивный'
          : this.state.canthalTiltDeg <= -1.2
            ? 'Негативный'
            : 'Нейтральный';
    }

    this.smoothedIndex =
      this.smoothedIndex === null
        ? raw.rawIndex
        : round(lerp(this.smoothedIndex, raw.rawIndex, alphaIndex), 1);

    return this.buildResult(this.state, this.smoothedIndex);
  }

  /** Instant evaluation for a static saved photo (no lag). */
  evaluateStatic(raw: HyprgromiaRawMetrics): HyprgromiaMatchResult {
    this.state = { ...raw };
    this.smoothedIndex = raw.rawIndex;
    this.lastTsMs = null;
    this.activeTierId = null;
    return this.buildResult(this.state, raw.rawIndex);
  }

  private buildResult(metrics: HyprgromiaRawMetrics, overallIndex: number): HyprgromiaMatchResult {
    const { distribution, byId } = buildDistribution(overallIndex);
    let best = distribution[0];

    // Subtle hysteresis (3% margin) prevents twitching between neighboring ranks
    if (this.activeTierId && best.tier.id !== this.activeTierId) {
      const prevPct = byId[this.activeTierId] ?? 0;
      if (best.pct - prevPct < 3) {
        const prevMeta = HYPRGROMIA_TIERS.find((t) => t.id === this.activeTierId);
        if (prevMeta) {
          best = { tier: prevMeta, pct: prevPct };
        }
      }
    }
    this.activeTierId = best.tier.id;

    const currentIdx = HYPRGROMIA_TIERS.findIndex((t) => t.id === best.tier.id);
    const nextTier = currentIdx < HYPRGROMIA_TIERS.length - 1 ? HYPRGROMIA_TIERS[currentIdx + 1] : null;
    let progressToNextPct = 100;
    let pointsToNext = 0;

    if (nextTier) {
      const span = Math.max(1, nextTier.centerIndex - best.tier.centerIndex);
      progressToNextPct = Math.round(clamp(((overallIndex - best.tier.centerIndex) / span) * 100, 5, 99));
      pointsToNext = Math.max(0, Math.round(nextTier.centerIndex - overallIndex));
    }

    return {
      metrics,
      overallIndex,
      bestTier: best.tier,
      bestPct: best.pct,
      nextTier,
      progressToNextPct,
      pointsToNext,
      distribution,
      byId,
      commentsRu: buildCommentsRu(metrics),
    };
  }
}
