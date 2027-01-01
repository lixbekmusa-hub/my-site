/**
 * Local real-time 478-landmark geometric archetype matcher & chart slicer
 * for the fun "Hyprgromia" AR overlay mode.
 *
 * Strictly client-side, zero network calls, zero LLM latency.
 */

import type { CSSProperties } from 'react';
import { LM, type Biometrics3D, type Point3D } from './faceBiometrics3D';
import {
  computeStrictCompositeScore,
  deriveStrictTierId,
  type StrictTierId,
} from './strictCalibration';

export const HYPRGROMIA_CHART_URL = '/assets/hyprgromia-chart.jpg';

export type HyprgromiaTierId = StrictTierId;

export interface HyprgromiaTierMeta {
  id: HyprgromiaTierId;
  code: string;
  labelRu: string;
  shortLabelRu: string;
  /** Row & col on the 3×3 chart grid (3 + 3 + 1 centered) */
  row: 0 | 1 | 2;
  col: 0 | 1 | 2;
  /** Unified strict 1.0–10.0 scale center used for Gaussian affinity blend */
  centerIndex: number;
  /** Unified strict 1.0–10.0 lower boundary */
  minIndex: number;
  /** Unified strict 1.0–10.0 upper boundary */
  maxIndex: number;
  /** Accent color calibrated for the Obsidian AR HUD */
  accentHex: string;
  /** Honest description shown on inspect / snapshot */
  summaryRu: string;
}

export const HYPRGROMIA_TIERS: readonly HyprgromiaTierMeta[] = [
  {
    id: 'sub3',
    code: 'Sub 3',
    labelRu: 'Критически низкий',
    shortLabelRu: 'Sub 3',
    row: 0,
    col: 0,
    centerIndex: 2.2,
    minIndex: 1.0,
    maxIndex: 2.9,
    accentHex: '#F43F5E',
    summaryRu: 'Серьёзные дефициты по нескольким ключевым зонам (кожа, орбиты, каркас челюсти или сильная асимметрия).',
  },
  {
    id: 'sub5',
    code: 'Sub 5',
    labelRu: 'Ниже базового',
    shortLabelRu: 'Sub 5',
    row: 0,
    col: 1,
    centerIndex: 3.5,
    minIndex: 3.0,
    maxIndex: 3.9,
    accentHex: '#FB7185',
    summaryRu: 'Явные слабые звенья тянут общий балл вниз. Требуется системная работа с кожей, веками, весом и осанкой.',
  },
  {
    id: 'ltn',
    code: 'LTN',
    labelRu: 'Ниже среднего',
    shortLabelRu: 'LTN',
    row: 0,
    col: 2,
    centerIndex: 4.35,
    minIndex: 4.0,
    maxIndex: 4.7,
    accentHex: '#F59E0B',
    summaryRu: 'Заметно ниже 50-го перцентиля: геометрия не сходится по углу челюсти, средней трети или тону кожи.',
  },
  {
    id: 'mtn',
    code: 'MTN',
    labelRu: 'Середина (50-й %)',
    shortLabelRu: 'MTN',
    row: 1,
    col: 0,
    centerIndex: 5.1,
    minIndex: 4.8,
    maxIndex: 5.4,
    accentHex: '#38BDF8',
    summaryRu: 'Среднестатистическая норма без грубых провалов и без выраженного костного преимущества.',
  },
  {
    id: 'htn',
    code: 'HTN',
    labelRu: 'Выше среднего',
    shortLabelRu: 'HTN',
    row: 1,
    col: 1,
    centerIndex: 5.95,
    minIndex: 5.5,
    maxIndex: 6.4,
    accentHex: '#34D399',
    summaryRu: 'Чистый костный каркас, сбалансированные трети и отсутствие критических слабых зон.',
  },
  {
    id: 'chad',
    code: 'Chad',
    labelRu: 'Топ-типаж',
    shortLabelRu: 'Chad',
    row: 1,
    col: 2,
    centerIndex: 7.1,
    minIndex: 6.5,
    maxIndex: 7.9,
    accentHex: '#10B981',
    summaryRu: 'Высокая гармония костной структуры, чёткая нижняя челюсть, сильная орбитальная зона и кожа.',
  },
  {
    id: 'true_adam',
    code: 'True Adam',
    labelRu: 'Эталон',
    shortLabelRu: 'Абсолют',
    row: 2,
    col: 1,
    centerIndex: 8.9,
    minIndex: 8.0,
    maxIndex: 10.0,
    accentHex: '#FDE047',
    summaryRu: 'Исключительное совпадение всех ключевых антропометрических и визуальных критериев.',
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
  canthalValid: boolean;
  canthalInvalidReason: string;
  canthalLabelRu: 'Позитивный' | 'Нейтральный' | 'Негативный' | 'Недействителен';
  eyeSpacingRatio: number; // ideal ~ 1.0 (intercanthal / eye width)
  eyeSpacingLabelRu: string;
  jawToZygomaRatio: number;
  gonialAngleDeg: number | null;
  chinProjectionRatio: number;
  chinBalancePct: number;
  jawlineScore: number; // 1..10 (no artificial floor)
  orbitalScore: number; // 1..10 (includes pixel under-eye drop + scleral show when available)
  dermalScore: number | null; // 1..10 (null when no pixel sampling available — never fakes 4.8!)
  dermalIssuesRu: string;
  orbitalIssuesRu: string;
  thirdsUpperPct: number;
  thirdsMiddlePct: number;
  thirdsLowerPct: number;
  thirdsBalancePct: number; // 0..100
  freshnessScore: number; // 0..100 visual/de-bloat proxy
  lightingScore: number;
  eyeSquint: number;
  faceScale: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  poseOk: boolean;
  poseHintRu: string;
  rawIndex: number; // unified strict 1.0..10.0
}

export interface HyprgromiaMatchResult {
  metrics: HyprgromiaRawMetrics;
  overallIndex: number; // EMA-smoothed unified strict 1.0..10.0
  bestTier: HyprgromiaTierMeta;
  bestPct: number;
  nextTier: HyprgromiaTierMeta | null;
  progressToNextPct: number;
  pointsToNext: number; // delta on 1.0..10.0 scale (e.g. 0.4)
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
 * Computes raw strict geometric & pixel-sampled metrics on the unified 1.0–10.0 scale.
 * Zero artificial score floors; squint/pitch/yaw locks canthal tilt and triggers penalties.
 */
export function computeHyprgromiaMetrics(
  landmarks: readonly Point3D[],
  bio: Biometrics3D,
  frameWidth?: number,
  frameHeight?: number,
): HyprgromiaRawMetrics {
  const safeW = Number.isFinite(frameWidth) && (frameWidth ?? 0) > 0
    ? (frameWidth as number)
    : Number.isFinite(bio.frameWidth) && (bio.frameWidth ?? 0) > 0
      ? (bio.frameWidth as number)
      : 1;
  const safeH = Number.isFinite(frameHeight) && (frameHeight ?? 0) > 0
    ? (frameHeight as number)
    : Number.isFinite(bio.frameHeight) && (bio.frameHeight ?? 0) > 0
      ? (bio.frameHeight as number)
      : 1;

  const iso = (idx: number): Point3D => {
    const p = landmarks[idx];
    return { x: p.x * safeW, y: p.y * safeH, z: p.z * safeW };
  };

  const exL = iso(LM.EX_L);
  const enL = iso(LM.EN_L);
  const enR = iso(LM.EN_R);
  const exR = iso(LM.EX_R);
  const goL = iso(LM.GO_L);
  const goR = iso(LM.GO_R);
  const nose = iso(LM.NOSE_TIP);
  const pog = iso(LM.POG);
  const mouthL = iso(LM.MOUTH_L);
  const mouthR = iso(LM.MOUTH_R);
  const origin = iso(LM.NASION);

  // Level into head-horizontal frame using iris axis (468/473) with inner-canthus fallback
  const hasIris = landmarks.length > LM.IRIS_R && landmarks[LM.IRIS_L] !== undefined && landmarks[LM.IRIS_R] !== undefined;
  const irisL = hasIris ? iso(LM.IRIS_L) : enL;
  const irisR = hasIris ? iso(LM.IRIS_R) : enR;
  const rollRad = Math.hypot(irisR.x - irisL.x, irisR.y - irisL.y) > 1e-5
    ? Math.atan2(irisR.y - irisL.y, irisR.x - irisL.x)
    : 0;
  const cosR = Math.cos(-rollRad);
  const sinR = Math.sin(-rollRad);
  const levelPt = (p: Point3D) => {
    const dx = p.x - origin.x;
    const dy = p.y - origin.y;
    return {
      x: dx * cosR - dy * sinR,
      y: dx * sinR + dy * cosR,
    };
  };

  const eyeSquint = bio.blendshapesTension.eyeSquint;
  const squintDetected = Boolean(bio.squintDetected) || eyeSquint > 0.22;
  const canthalValid =
    bio.canthalValid !== false
    && !squintDetected
    && Math.abs(bio.pose.pitchDeg) <= 6
    && Math.abs(bio.pose.yawDeg) <= 8;
  const canthalInvalidReason = canthalValid
    ? ''
    : bio.canthalInvalidReason
      || (squintDetected
        ? `Кантус недействителен: прищур (${Math.round(eyeSquint * 100)}%)`
        : `Кантус недействителен: наклон/поворот (pitch ${bio.pose.pitchDeg}°, yaw ${bio.pose.yawDeg}°)`);

  // Strict pose readiness check (refuses distorted close-ups, tilts, squint, dim light)
  let poseOk = true;
  let poseHintRu = '';
  if (bio.lensDistortionFlag || bio.faceScale > 0.62) {
    poseOk = false;
    poseHintRu = bio.distanceWarning || `Слишком близко (масштаб ${bio.faceScale.toFixed(2)} > 0.62) — отодвиньтесь на 60–90 см`;
  } else if (bio.faceScale < 0.28) {
    poseOk = false;
    poseHintRu = 'Подойдите ближе к камере для точного замера по 478 точкам';
  } else if (squintDetected) {
    poseOk = false;
    poseHintRu = `Прищур обнаружен (${Math.round(eyeSquint * 100)}%) — расслабьте глаза, кантус заблокирован`;
  } else if (Math.abs(bio.pose.yawDeg) > 8 || Math.abs(bio.pose.pitchDeg) > 6 || Math.abs(bio.pose.rollDeg) > 6) {
    poseOk = false;
    poseHintRu = `Выровняйте голову (yaw ${bio.pose.yawDeg}°, pitch ${bio.pose.pitchDeg}°, roll ${bio.pose.rollDeg}°)`;
  } else if (bio.lightingScore < 48) {
    poseOk = false;
    poseHintRu = `Слабый свет (${bio.lightingScore}%) — повернитесь к источнику света`;
  }

  // Canthal tilt average (locked to neutral/invalid when squinting or tilted)
  const canthalTiltDeg = round((bio.canthalTiltLeftDeg + bio.canthalTiltRightDeg) / 2, 1);
  const canthalLabelRu: 'Позитивный' | 'Нейтральный' | 'Негативный' | 'Недействителен' = !canthalValid
    ? 'Недействителен'
    : canthalTiltDeg >= 2.5
      ? 'Позитивный'
      : canthalTiltDeg <= -0.8
        ? 'Негативный'
        : 'Нейтральный';

  // Eye spacing ratio in isotropic pixel space (intercanthal / average eye width, ideal ~1.0)
  const leftEyeW = Math.max(1e-4, dist2(exL, enL));
  const rightEyeW = Math.max(1e-4, dist2(enR, exR));
  const avgEyeW = (leftEyeW + rightEyeW) / 2;
  const intercanthal = dist2(enL, enR);
  const eyeSpacingRatio = round(clamp(intercanthal / avgEyeW, 0.65, 1.6), 2);
  const eyeSpacingLabelRu =
    eyeSpacingRatio < 0.9 ? 'Близкая посадка' : eyeSpacingRatio > 1.15 ? 'Широкая посадка' : 'Норма';

  // Facial thirds balance (ideal 33 / 33 / 33) — elongated midface >38% penalized steeply
  const { upperPct, middlePct, lowerPct } = bio.facialThirds;
  const thirdsDev =
    Math.abs(upperPct - 33.3) + Math.abs(middlePct - 33.3) + Math.abs(lowerPct - 33.3);
  const thirdsBalancePct = Math.round(clamp(100 - thirdsDev * 3.8, 5, 99));
  const thirdsScore = round(clamp(1.0 + (thirdsBalancePct / 100) * 6.2, 1.0, 7.2), 1);
  const midfacePenalty = middlePct > 38 ? clamp((middlePct - 38) * 0.07, 0, 0.4) : 0;

  // Chin midline balance in isotropic roll-leveled space (no artificial 40% floor)
  const goLLev = levelPt(goL);
  const goRLev = levelPt(goR);
  const noseLev = levelPt(nose);
  const pogLev = levelPt(pog);
  const mouthLLev = levelPt(mouthL);
  const mouthRLev = levelPt(mouthR);
  const jawMidX = (goLLev.x + goRLev.x) / 2;
  const jawSpan = Math.max(1e-4, Math.abs(goRLev.x - goLLev.x));
  const chinOffset = Math.abs(pogLev.x - (jawMidX * 0.6 + noseLev.x * 0.4)) / jawSpan;
  const mouthTilt = Math.abs(mouthLLev.y - mouthRLev.y) / jawSpan;
  const chinBalancePct = Math.round(clamp(100 - (chinOffset * 230 + mouthTilt * 115), 10, 99));

  // Jawline & gonial angle score (no free 132°/0.45 placeholder when profile is missing!)
  // Piecewise bell-curve mapping: average ratios (~0.80, 124°, 0.55) => ~5.2 MTN, ideal => ~7.4–7.8
  const hasGonial = bio.gonialAngleProfileDeg !== null && Number.isFinite(bio.gonialAngleProfileDeg);
  const gonialAngleDeg: number | null = hasGonial ? round(bio.gonialAngleProfileDeg as number, 1) : null;
  const jawRatioNorm = clamp(1 - Math.abs(bio.jawToZygomaRatio - 0.85) / 0.26, 0, 1);
  const chinProjNorm = clamp(1 - Math.abs(bio.chinProjectionRatio - 0.64) / 0.50, 0, 1);
  const jawGeoRaw = hasGonial
    ? jawRatioNorm * 0.44 + clamp(1 - Math.abs((gonialAngleDeg as number) - 119) / 30, 0, 1) * 0.30 + chinProjNorm * 0.26
    : jawRatioNorm * 0.62 + chinProjNorm * 0.38;
  const jawlineCurve = jawGeoRaw <= 0.82
    ? 1.0 + (jawGeoRaw / 0.82) * 4.2
    : 5.2 + ((jawGeoRaw - 0.82) / 0.18) * 2.5;
  const jawlineScore = round(clamp(jawlineCurve, 1.0, 8.6), 1);

  // Symmetry score (typical ~90% aligns to ~5.2 MTN, severe asymmetry drops sharply into 1.x–3.x)
  const symNorm = clamp((bio.symmetryPct - 66) / 33.2, 0, 1);
  const symmetryScore = round(clamp(1.0 + Math.pow(symNorm, 1.45) * 6.8, 1.0, 7.8), 1);
  const asymmetryPenalty = bio.symmetryPct < 78 ? clamp((78 - bio.symmetryPct) * 0.02, 0, 0.35) : 0;

  // fWHR score (ideal ~1.95..2.05; average 1.90 => ~5.4; narrow faces <1.70 drop under 4.0)
  const fwhrNorm = clamp(1 - Math.abs(bio.fwhr - 1.98) / 0.48, 0, 1);
  const fwhrCurve = fwhrNorm <= 0.84
    ? 1.0 + (fwhrNorm / 0.84) * 4.2
    : 5.2 + ((fwhrNorm - 0.84) / 0.16) * 2.2;
  const fwhrScore = round(clamp(fwhrCurve, 1.0, 7.8), 1);

  // Orbital score: neutral 0° canthus + normal spacing sits ~5.1 (MTN), negative/squint drops sharply
  const canthalGeoNorm = canthalValid
    ? clamp((canthalTiltDeg + 4.5) / 9.0, 0, 1)
    : clamp(0.18 - (squintDetected ? 0.12 : 0.05), 0.02, 0.25);
  const spacingNorm = clamp(1 - Math.abs(eyeSpacingRatio - 1.02) / 0.34, 0, 1);
  const orbitalGeoScore = 1.0 + (canthalGeoNorm * 0.72 + spacingNorm * 0.28) * 6.6;
  const orbitalScore = round(
    bio.orbitalPixelScore !== undefined
      ? clamp(orbitalGeoScore * 0.45 + bio.orbitalPixelScore * 0.55, 1.0, 8.8)
      : clamp(orbitalGeoScore, 1.0, 8.5),
    1,
  );
  const orbitalIssuesRu = bio.orbitalIssuesRu || (canthalValid ? '' : canthalInvalidReason);

  // Freshness / de-bloat proxy: absence of bloat is neutral baseline (~5.2–6.2), NEVER inflates total to 7+
  const bloatNorm = clamp(1 - Math.max(0, bio.cheekWidthRatio - 0.69) / 0.24, 0, 1);
  const tensionSum =
    bio.blendshapesTension.browFurrow
    + eyeSquint * 1.4
    + bio.blendshapesTension.jawClench * 0.8;
  const calmNorm = clamp(1 - tensionSum / 1.8, 0, 1);
  const freshnessScore = Math.round(clamp((bloatNorm * 0.7 + calmNorm * 0.3) * 100, 5, 96));
  const debloatScore = round(clamp(1.0 + (freshnessScore / 100) * 5.2, 1.0, 6.2), 1);

  // Dermal score: null when pixel sampling is unavailable (never gifts a free 4.8!)
  const dermalScore: number | null = bio.dermalPixelScore !== undefined
    ? round(clamp(bio.dermalPixelScore, 1.0, 8.8), 1)
    : null;
  const dermalIssuesRu = bio.dermalIssuesRu || (dermalScore === null ? 'нет пиксель-оценки' : '');

  // Squint fraud penalty directly cuts total score if user tries to game canthal tilt
  const squintPenalty = squintDetected ? round(clamp((eyeSquint - 0.22) * 2.4 + 0.6, 0.6, 1.6), 2) : 0;

  // Strict Harmonic + Hard Bottleneck Cap directly on unified 1.0..10.0 scale
  const rawIndex = computeStrictCompositeScore(
    [
      { id: 'jawline', score: jawlineScore, weight: 0.22, core: true },
      { id: 'orbital', score: orbitalScore, weight: 0.20, core: true },
      { id: 'dermal', score: dermalScore, weight: 0.16, core: true },
      { id: 'symmetry', score: symmetryScore, weight: 0.14, core: true },
      { id: 'fwhr', score: fwhrScore, weight: 0.10, core: true },
      { id: 'thirds', score: thirdsScore, weight: 0.10, core: true },
      { id: 'debloat', score: debloatScore, weight: 0.08, core: false },
    ],
    {
      squintPenalty,
      asymmetryPenalty,
      midfacePenalty,
    },
  );

  return {
    symmetryPct: round(bio.symmetryPct, 1),
    fwhr: round(bio.fwhr, 2),
    canthalTiltDeg,
    canthalValid,
    canthalInvalidReason,
    canthalLabelRu,
    eyeSpacingRatio,
    eyeSpacingLabelRu,
    jawToZygomaRatio: round(bio.jawToZygomaRatio, 3),
    gonialAngleDeg,
    chinProjectionRatio: round(bio.chinProjectionRatio, 2),
    chinBalancePct,
    jawlineScore,
    orbitalScore,
    dermalScore,
    dermalIssuesRu,
    orbitalIssuesRu,
    thirdsUpperPct: upperPct,
    thirdsMiddlePct: middlePct,
    thirdsLowerPct: lowerPct,
    thirdsBalancePct,
    freshnessScore,
    lightingScore: bio.lightingScore,
    eyeSquint,
    faceScale: bio.faceScale,
    yawDeg: bio.pose.yawDeg,
    pitchDeg: bio.pose.pitchDeg,
    rollDeg: bio.pose.rollDeg,
    poseOk,
    poseHintRu,
    rawIndex,
  };
}

function buildDistribution(score: number): {
  distribution: HyprgromiaTierScore[];
  byId: Record<HyprgromiaTierId, number>;
} {
  // Gaussian affinity around each strict 1.0–10.0 tier center (sigma = 0.65)
  const sigma = 0.65;
  const rawWeights = HYPRGROMIA_TIERS.map((tier) => {
    const d = score - tier.centerIndex;
    return Math.exp(-(d * d) / (2 * sigma * sigma));
  });
  const total = rawWeights.reduce((acc, w) => acc + w, 0) || 1;

  const exact = rawWeights.map((w) => (w / total) * 100);
  const rounded = exact.map((x) => Math.floor(x));
  const remainder = 100 - rounded.reduce((a, b) => a + b, 0);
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
  const defects: string[] = [];
  const strengths: string[] = [];

  if (!m.canthalValid) {
    defects.push(m.canthalInvalidReason || 'кантус недействителен (прищур/наклон)');
  } else if (m.canthalTiltDeg <= -0.8) {
    defects.push(`негативный кантус (${m.canthalTiltDeg.toFixed(1)}°)`);
  } else if (m.canthalTiltDeg >= 2.5) {
    strengths.push('позитивный кантус');
  }

  if (m.dermalScore !== null && m.dermalScore < 3.5) {
    defects.push(`слабая кожа ${m.dermalScore.toFixed(1)}/10${m.dermalIssuesRu ? ` (${m.dermalIssuesRu})` : ''}`);
  } else if (m.dermalScore !== null && m.dermalScore >= 6.8) {
    strengths.push(`чистый тон кожи (${m.dermalScore.toFixed(1)})`);
  }

  if (m.orbitalScore < 3.5) {
    defects.push(`провал по орбитам ${m.orbitalScore.toFixed(1)}/10${m.orbitalIssuesRu ? ` (${m.orbitalIssuesRu})` : ''}`);
  } else if (m.orbitalScore >= 6.5) {
    strengths.push('сильная орбитальная зона');
  }

  if (m.jawlineScore < 4.0) {
    defects.push(`слабый контур челюсти (${m.jawlineScore.toFixed(1)}/10)`);
  } else if (m.jawlineScore >= 6.8) {
    strengths.push(`чёткая челюсть (${m.jawlineScore.toFixed(1)}/10)`);
  }

  if (m.symmetryPct < 78) defects.push(`выраженная асимметрия (${m.symmetryPct.toFixed(1)}%)`);
  else if (m.symmetryPct >= 91) strengths.push('высокая симметрия осей');

  if (m.thirdsMiddlePct > 39) defects.push(`удлинённая средняя треть (${m.thirdsMiddlePct}%)`);
  else if (m.thirdsBalancePct >= 86) strengths.push('сбалансированные трети');

  if (m.fwhr < 1.72) defects.push(`низкий fWHR (${m.fwhr.toFixed(2)})`);
  else if (m.fwhr >= 1.88 && m.fwhr <= 2.08) strengths.push(`сильный fWHR (${m.fwhr.toFixed(2)})`);

  const lines: string[] = [];
  if (defects.length > 0) {
    lines.push(`Лимитируют: ${defects.slice(0, 3).join('; ')}.`);
  } else if (strengths.length > 0) {
    lines.push(`${capitalize(strengths.slice(0, 3).join(', '))}.`);
  } else {
    lines.push('Средний профиль без явных костных акцентов.');
  }

  if (strengths.length > 0 && defects.length > 0) {
    lines.push(`Плюс: ${strengths[0]}.`);
  } else if (m.lightingScore < 48) {
    lines.push(`Свет ${m.lightingScore}% (<48%) — кадр не эталонный.`);
  }

  return lines.slice(0, 2);
}

function capitalize(str: string): string {
  if (!str) return '';
  return str[0].toUpperCase() + str.slice(1);
}

/**
 * Exponential Moving Average smoother (~1.2–1.5s settling window)
 * mapped strictly to the unified 1.0–10.0 tier boundaries (no gifts to LTN/MTN).
 */
export class HyprgromiaSmoother {
  private state: HyprgromiaRawMetrics | null = null;
  private smoothedIndex: number | null = null;
  private lastTsMs: number | null = null;

  reset(): void {
    this.state = null;
    this.smoothedIndex = null;
    this.lastTsMs = null;
  }

  update(raw: HyprgromiaRawMetrics, tsMs: number): HyprgromiaMatchResult {
    const dtSec = this.lastTsMs === null ? 0.033 : clamp((tsMs - this.lastTsMs) / 1000, 0.008, 0.25);
    this.lastTsMs = tsMs;

    const tauMetrics = 0.55;
    const alphaMetrics = this.state === null ? 1 : 1 - Math.exp(-dtSec / tauMetrics);
    const tauIndex = raw.poseOk ? 0.65 : 3.5;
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
        gonialAngleDeg:
          raw.gonialAngleDeg === null
            ? null
            : s.gonialAngleDeg === null
              ? raw.gonialAngleDeg
              : round(lerp(s.gonialAngleDeg, raw.gonialAngleDeg, alphaMetrics), 1),
        chinProjectionRatio: round(lerp(s.chinProjectionRatio, raw.chinProjectionRatio, alphaMetrics), 2),
        chinBalancePct: Math.round(lerp(s.chinBalancePct, raw.chinBalancePct, alphaMetrics)),
        jawlineScore: round(lerp(s.jawlineScore, raw.jawlineScore, alphaMetrics), 1),
        orbitalScore: round(lerp(s.orbitalScore, raw.orbitalScore, alphaMetrics), 1),
        dermalScore:
          raw.dermalScore === null
            ? null
            : s.dermalScore === null
              ? raw.dermalScore
              : round(lerp(s.dermalScore, raw.dermalScore, alphaMetrics), 1),
        thirdsUpperPct: Math.round(lerp(s.thirdsUpperPct, raw.thirdsUpperPct, alphaMetrics)),
        thirdsMiddlePct: Math.round(lerp(s.thirdsMiddlePct, raw.thirdsMiddlePct, alphaMetrics)),
        thirdsLowerPct: Math.round(lerp(s.thirdsLowerPct, raw.thirdsLowerPct, alphaMetrics)),
        thirdsBalancePct: Math.round(lerp(s.thirdsBalancePct, raw.thirdsBalancePct, alphaMetrics)),
        freshnessScore: Math.round(lerp(s.freshnessScore, raw.freshnessScore, alphaMetrics)),
      };
      this.state.thirdsLowerPct = Math.max(0, 100 - this.state.thirdsUpperPct - this.state.thirdsMiddlePct);
      this.state.canthalLabelRu = !this.state.canthalValid
        ? 'Недействителен'
        : this.state.canthalTiltDeg >= 2.5
          ? 'Позитивный'
          : this.state.canthalTiltDeg <= -0.8
            ? 'Негативный'
            : 'Нейтральный';
    }

    this.smoothedIndex =
      this.smoothedIndex === null
        ? raw.rawIndex
        : round(lerp(this.smoothedIndex, raw.rawIndex, alphaIndex), 1);

    return this.buildResult(this.state, clamp(this.smoothedIndex, 1.0, 10.0));
  }

  /** Instant evaluation for a static saved photo (no lag). */
  evaluateStatic(raw: HyprgromiaRawMetrics): HyprgromiaMatchResult {
    this.state = { ...raw };
    this.smoothedIndex = raw.rawIndex;
    this.lastTsMs = null;
    return this.buildResult(this.state, clamp(raw.rawIndex, 1.0, 10.0));
  }

  private buildResult(metrics: HyprgromiaRawMetrics, overallIndex: number): HyprgromiaMatchResult {
    const score = round(clamp(overallIndex, 1.0, 10.0), 1);
    const { distribution, byId } = buildDistribution(score);

    // Strictly enforce the unified 7-tier boundary (no rounding gifts up to LTN/MTN!)
    const strictTierId = deriveStrictTierId(score);
    const bestTier = HYPRGROMIA_TIERS.find((t) => t.id === strictTierId) ?? HYPRGROMIA_TIERS[0];
    const bestPct = byId[bestTier.id] ?? 0;

    const currentIdx = HYPRGROMIA_TIERS.findIndex((t) => t.id === bestTier.id);
    const nextTier = currentIdx < HYPRGROMIA_TIERS.length - 1 ? HYPRGROMIA_TIERS[currentIdx + 1] : null;
    let progressToNextPct = 100;
    let pointsToNext = 0;

    if (nextTier) {
      const span = Math.max(0.1, nextTier.minIndex - bestTier.minIndex);
      progressToNextPct = Math.round(clamp(((score - bestTier.minIndex) / span) * 100, 0, 99));
      pointsToNext = round(Math.max(0, nextTier.minIndex - score), 1);
    }

    return {
      metrics,
      overallIndex: score,
      bestTier,
      bestPct,
      nextTier,
      progressToNextPct,
      pointsToNext,
      distribution,
      byId,
      commentsRu: buildCommentsRu(metrics),
    };
  }
}
