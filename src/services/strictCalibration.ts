/**
 * Single source of truth for strict craniofacial calibration (1.0–10.0),
 * unified 7-tier classification, bottleneck/harmonic penalty scoring,
 * soft-maxing potential ceiling, and angle-based confidence caps.
 */

export type StrictTierId =
  | 'sub3'
  | 'sub5'
  | 'ltn'
  | 'mtn'
  | 'htn'
  | 'chad'
  | 'true_adam';

export type StrictTierLabel =
  | 'Sub 3'
  | 'Sub 5'
  | 'LTN'
  | 'MTN'
  | 'HTN'
  | 'Chad'
  | 'True Adam';

export interface StrictTierSpec {
  id: StrictTierId;
  label: StrictTierLabel;
  minScore: number;
  maxScore: number;
  centerScore: number;
}

export const STRICT_TIERS: readonly StrictTierSpec[] = [
  { id: 'sub3', label: 'Sub 3', minScore: 1.0, maxScore: 2.9, centerScore: 2.2 },
  { id: 'sub5', label: 'Sub 5', minScore: 3.0, maxScore: 3.9, centerScore: 3.5 },
  { id: 'ltn', label: 'LTN', minScore: 4.0, maxScore: 4.7, centerScore: 4.35 },
  { id: 'mtn', label: 'MTN', minScore: 4.8, maxScore: 5.4, centerScore: 5.1 },
  { id: 'htn', label: 'HTN', minScore: 5.5, maxScore: 6.4, centerScore: 5.95 },
  { id: 'chad', label: 'Chad', minScore: 6.5, maxScore: 7.9, centerScore: 7.1 },
  { id: 'true_adam', label: 'True Adam', minScore: 8.0, maxScore: 10.0, centerScore: 8.9 },
] as const;

export const BOTTLENECK_THRESHOLD = 3.6;

export interface WeightedMetricScore {
  id: string;
  score: number | null | undefined; // 1.0..10.0 (null = unmeasured, excluded from average!)
  weight: number;
  /** Core structural/visual zones trigger bottleneck cap if < BOTTLENECK_THRESHOLD (3.6) */
  core?: boolean;
  /** 0..1 measurement reliability. Unreliable (<0.55) metrics get reduced weight and cannot trigger bottleneck cap. */
  confidence?: number;
}

export interface StrictCompositeOptions {
  /** Extra penalty for severe facial asymmetry (0..0.35) */
  asymmetryPenalty?: number;
  /** Extra penalty for severe lower/midface imbalance (0..0.4) */
  midfacePenalty?: number;
}

export interface CalibratedAxisSummary {
  id: string;
  score: number | null;
  confidence: number; // 0..100 (%)
  status: 'good' | 'warning' | 'danger' | 'unreliable';
  note: string;
}

export interface Calibrated3DSummary {
  overallCalibratedScore: number;
  tier: StrictTierLabel;
  axes: CalibratedAxisSummary[];
  notes: string[];
}

export interface CalibratedBioInput {
  facialThirds: { upperPct: number; middlePct: number; lowerPct: number; lowerToMiddleRatio?: number };
  fwhr: number;
  symmetryPct: number;
  canthalTiltLeftDeg: number;
  canthalTiltRightDeg: number;
  canthalValid?: boolean;
  canthalInvalidReason?: string;
  squintDetected?: boolean;
  lensDistortionFlag?: boolean;
  jawToZygomaRatio: number;
  gonialAngleProfileDeg: number | null;
  chinProjectionRatio: number;
  cheekWidthRatio: number;
  lightingScore: number;
  blendshapesTension: { browFurrow: number; eyeSquint: number; jawClench: number };
  dermalPixelScore?: number;
  orbitalPixelScore?: number;
  dermalReliability?: number;
  orbitalReliability?: number;
  dermalIssuesRu?: string;
  orbitalIssuesRu?: string;
}

const clamp = (val: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, val));

const round1 = (val: number): number => {
  if (!Number.isFinite(val)) return 1.0;
  return Math.round(val * 10) / 10;
};

/** Smooth monotonic piecewise-linear interpolation over real anthropometric anchor pairs [metricValue, score]. */
export function interpAnchors(
  x: number,
  anchors: ReadonlyArray<readonly [number, number]>,
): number {
  if (anchors.length === 0) return 5.0;
  if (!Number.isFinite(x)) return anchors[0][1];
  const ascending = anchors[0][0] <= anchors[anchors.length - 1][0];
  if (ascending) {
    if (x <= anchors[0][0]) return anchors[0][1];
    if (x >= anchors[anchors.length - 1][0]) return anchors[anchors.length - 1][1];
    for (let i = 0; i < anchors.length - 1; i += 1) {
      const [x0, y0] = anchors[i];
      const [x1, y1] = anchors[i + 1];
      if (x >= x0 && x <= x1) {
        const t = (x - x0) / Math.max(1e-6, x1 - x0);
        return y0 + t * (y1 - y0);
      }
    }
  } else {
    if (x >= anchors[0][0]) return anchors[0][1];
    if (x <= anchors[anchors.length - 1][0]) return anchors[anchors.length - 1][1];
    for (let i = 0; i < anchors.length - 1; i += 1) {
      const [x0, y0] = anchors[i];
      const [x1, y1] = anchors[i + 1];
      if (x <= x0 && x >= x1) {
        const t = (x0 - x) / Math.max(1e-6, x0 - x1);
        return y0 + t * (y1 - y0);
      }
    }
  }
  return anchors[0][1];
}

/** Unified strict 7-tier classifier on the 1.0–10.0 scale. */
export function deriveStrictTier(score: number): StrictTierLabel {
  const s = clamp(Number.isFinite(score) ? score : 1.0, 1.0, 10.0);
  if (s < 3.0) return 'Sub 3';
  if (s < 4.0) return 'Sub 5';
  if (s < 4.8) return 'LTN';
  if (s < 5.5) return 'MTN';
  if (s < 6.5) return 'HTN';
  if (s < 8.0) return 'Chad';
  return 'True Adam';
}

export function deriveStrictTierId(score: number): StrictTierId {
  const label = deriveStrictTier(score);
  return STRICT_TIERS.find((t) => t.label === label)?.id ?? 'sub3';
}

export function resolveStrictTierLabel(score: number): StrictTierLabel {
  return deriveStrictTier(score);
}

/** Strict visual status thresholds for individual metrics (1.0–10.0). */
export function strictStatusForScore(score: number): 'good' | 'warning' | 'danger' {
  if (score >= 6.5) return 'good';
  if (score >= 4.8) return 'warning';
  return 'danger';
}

/**
 * Confidence-weighted Harmonic + Hard Bottleneck Cap composite score (1.0–10.0).
 * - Unmeasured (null/undefined/NaN) or near-zero confidence metrics are excluded.
 * - Low-confidence (<0.55) metrics get reduced weight and CANNOT trigger Bottleneck Cap.
 * - Hard cap: 1 reliable core < 3.6 => max weakest + 1.1; 2+ reliable cores < 3.6 => max weakest + 0.6.
 */
export function computeStrictCompositeScore(
  items: readonly WeightedMetricScore[],
  options: StrictCompositeOptions = {},
): number {
  const valid = items
    .map((item) => ({
      ...item,
      conf: item.confidence === undefined ? 1.0 : clamp(item.confidence, 0, 1),
    }))
    .filter(
      (item): item is WeightedMetricScore & { score: number; conf: number } =>
        typeof item.score === 'number'
        && Number.isFinite(item.score)
        && item.weight > 0
        && item.conf > 0.05,
    );
  if (valid.length === 0) return 5.0;

  const totalWeight = valid.reduce((acc, item) => acc + item.weight * item.conf, 0) || 1;
  let logSum = 0;
  let invSum = 0;
  let coreMin = 10;
  let bottleneckDrag = 0;
  let weakCoreCount = 0;
  let hasReliableCore = false;

  for (const item of valid) {
    const s = clamp(item.score, 1.0, 10.0);
    const w = (item.weight * item.conf) / totalWeight;
    logSum += w * Math.log(s);
    invSum += w / s;

    if (item.core !== false && item.conf >= 0.55) {
      hasReliableCore = true;
      if (s < coreMin) coreMin = s;
      if (s < BOTTLENECK_THRESHOLD) {
        weakCoreCount += 1;
        bottleneckDrag += (BOTTLENECK_THRESHOLD - s) * 0.06;
      }
    }
  }

  const geometricMean = Math.exp(logSum);
  const harmonicMean = 1 / Math.max(1e-6, invSum);

  // Blend 50% geometric + 50% harmonic (balanced: punishes real weak links without crushing MTN)
  let score = geometricMean * 0.50 + harmonicMean * 0.50;

  if (hasReliableCore && coreMin < 3.0) {
    bottleneckDrag += (3.0 - coreMin) * 0.08;
  }
  if (weakCoreCount >= 2) {
    bottleneckDrag += (weakCoreCount - 1) * 0.05;
  }

  score -= Math.min(0.35, bottleneckDrag);

  // Hard Bottleneck Ceiling: applies ONLY to reliable failing core zones (< 3.6)
  if (hasReliableCore && weakCoreCount >= 2) {
    score = Math.min(score, coreMin + 0.6);
  } else if (hasReliableCore && weakCoreCount === 1) {
    score = Math.min(score, coreMin + 1.1);
  }

  if (options.asymmetryPenalty) score -= clamp(options.asymmetryPenalty, 0, 0.35);
  if (options.midfacePenalty) score -= clamp(options.midfacePenalty, 0, 0.35);

  return round1(clamp(score, 1.0, 10.0));
}

export interface ReconcileAiOptions {
  /** Number of distinct moderate/severe defects listed by the model */
  defectCount?: number;
}

/**
 * Consistency Guard reconciling an AI-returned overall score with its own
 * sub-metrics and listed defect count.
 */
export function reconcileAiOverallScore(
  aiOverall: number,
  metrics: ReadonlyArray<{ id: string; score: number }>,
  options: ReconcileAiOptions = {},
): number {
  const clampedAi = clamp(Number.isFinite(aiOverall) ? aiOverall : 1.0, 1.0, 10.0);
  if (metrics.length === 0) return round1(clampedAi);

  const WEIGHTS: Record<string, { w: number; core: boolean }> = {
    orbital_vector: { w: 0.22, core: true },
    eyes: { w: 0.22, core: true },
    jawline_ramus: { w: 0.24, core: true },
    jawline: { w: 0.24, core: true },
    midface: { w: 0.18, core: true },
    dermal_matrix: { w: 0.18, core: true },
    skin: { w: 0.18, core: true },
    debloat: { w: 0.10, core: false },
    neck_cervical: { w: 0.08, core: false },
    posture: { w: 0.08, core: false },
  };

  const weighted: WeightedMetricScore[] = metrics.map((m) => {
    const meta = WEIGHTS[m.id] ?? { w: 0.12, core: true };
    return { id: m.id, score: m.score, weight: meta.w, core: meta.core, confidence: 1.0 };
  });

  const strictComposite = computeStrictCompositeScore(weighted);
  const weakSubCount = weighted.filter(
    (m) => m.core !== false && typeof m.score === 'number' && m.score < 3.8,
  ).length;
  const defectCount = Math.max(0, options.defectCount ?? 0);

  // Allow up to +0.2 nuance over harmonic+bottleneck composite
  let capped = Math.min(clampedAi, round1(strictComposite + 0.2));

  // Hard contradiction guard: >=3 real defects or >=2 weak core zones cannot score > 4.3
  if ((defectCount >= 3 || weakSubCount >= 2) && capped > 4.3) {
    capped = Math.min(strictComposite, 4.3);
  }
  if (weakSubCount >= 2 && defectCount >= 4) {
    capped = Math.min(capped, strictComposite);
  }

  return round1(clamp(capped, 1.0, 10.0));
}

/**
 * Enforces honest soft-maxing potential ceiling:
 * max +0.8 normally; up to +1.0 ONLY when heavy bloat (debloat < 4.0) is present.
 */
export function enforceStrictPotential(
  overallScore: number,
  rawPotential: number | undefined,
  debloatScore?: number,
): number {
  const base = clamp(Number.isFinite(overallScore) ? overallScore : 1.0, 1.0, 10.0);
  const heavyBloat = debloatScore !== undefined && Number.isFinite(debloatScore) && debloatScore < 4.0;
  const maxDelta = heavyBloat ? 1.0 : 0.8;
  const defaultDelta = heavyBloat ? 0.8 : 0.5;

  const candidate =
    typeof rawPotential === 'number' && Number.isFinite(rawPotential)
      ? rawPotential
      : base + defaultDelta;

  return round1(clamp(candidate, base, Math.min(10.0, base + maxDelta)));
}

/**
 * Caps CONF % strictly based on how many angles are actually uploaded
 * and penalizes wide-angle lens distortion (-15%).
 */
export function capStrictConfidence(
  rawConfidence: number | undefined,
  anglesCount: number,
  isCompare = false,
  lensDistortion = false,
): number {
  const base =
    typeof rawConfidence === 'number' && Number.isFinite(rawConfidence)
      ? Math.round(rawConfidence)
      : isCompare
        ? anglesCount <= 2
          ? 42
          : 65
        : anglesCount <= 1
          ? 42
          : anglesCount === 2
            ? 68
            : 88;

  const penalty = lensDistortion ? 15 : 0;
  const adjusted = base - penalty;

  if (isCompare) {
    if (anglesCount <= 2) return clamp(adjusted, 15, Math.max(15, 48 - penalty));
    if (anglesCount <= 4) return clamp(adjusted, 15, Math.max(15, 72 - penalty));
    return clamp(adjusted, 15, Math.max(15, 95 - penalty));
  }

  if (anglesCount <= 1) return clamp(adjusted, 15, Math.max(15, 48 - penalty));
  if (anglesCount === 2) return clamp(adjusted, 15, Math.max(15, 72 - penalty));
  return clamp(adjusted, 15, Math.max(15, 95 - penalty));
}

export interface CalibratedAxisBreakdown {
  jawlineScore: number;
  jawlineConf: number;
  orbitalScore: number | null;
  orbitalConf: number;
  dermalScore: number | null;
  dermalConf: number;
  symmetryScore: number;
  symmetryConf: number;
  fwhrScore: number;
  fwhrConf: number;
  thirdsScore: number;
  thirdsConf: number;
  thirdsBalancePct: number;
  lowerToMiddleRatio: number;
  debloatScore: number;
  debloatConf: number;
  freshnessScore: number;
  overallScore: number;
}

/**
 * Shared balanced anthropometric scoring used by BOTH Hyprgromia and Cyber-Oracle
 * so 3D math and AI visual judgment speak the exact same scale.
 */
export function computeCalibratedAxes(
  bio: CalibratedBioInput,
  eyeSpacingRatio = 1.0,
): CalibratedAxisBreakdown {
  const canthalTiltDeg = (bio.canthalTiltLeftDeg + bio.canthalTiltRightDeg) / 2;
  const canthalValid = bio.canthalValid !== false && !bio.squintDetected;

  // 1. Facial Thirds: anchored on lower/middle ratio (immune to MediaPipe point 10 hairline error!)
  const mid = Math.max(1, bio.facialThirds.middlePct);
  const low = Math.max(1, bio.facialThirds.lowerPct);
  const lowerToMiddleRatio =
    typeof bio.facialThirds.lowerToMiddleRatio === 'number' && Number.isFinite(bio.facialThirds.lowerToMiddleRatio)
      ? bio.facialThirds.lowerToMiddleRatio
      : Math.round((low / mid) * 100) / 100;

  const lmScore = interpAnchors(lowerToMiddleRatio, [
    [0.68, 2.1],
    [0.76, 3.0],
    [0.85, 4.0],
    [0.93, 4.8],
    [1.00, 5.4],
    [1.06, 6.2],
    [1.14, 5.3],
    [1.22, 4.4],
    [1.32, 3.3],
    [1.44, 2.2],
  ]);

  // Upper third (estimated point 10) gets only soft 12% sanity blend and never drops thirdsScore by >0.4
  const upperIdealDiff = Math.abs(bio.facialThirds.upperPct - 31);
  const upperSoftScore = clamp(6.0 - Math.max(0, upperIdealDiff - 4) * 0.22, 3.2, 6.0);
  const thirdsScore = round1(clamp(Math.max(lmScore - 0.4, lmScore * 0.88 + upperSoftScore * 0.12), 1.0, 7.6));
  const thirdsBalancePct = Math.round(clamp(interpAnchors(lowerToMiddleRatio, [
    [0.66, 30],
    [0.80, 62],
    [0.92, 84],
    [1.03, 96],
    [1.15, 82],
    [1.30, 56],
    [1.45, 30],
  ]), 15, 98));
  const thirdsConf = bio.lensDistortionFlag ? 0.68 : 0.90;

  // 2. Jawline / Gonial / Chin (smooth curves centered on real MediaPipe 478 population norms)
  const jawNormScore = interpAnchors(bio.jawToZygomaRatio, [
    [0.61, 1.8],
    [0.66, 2.5],
    [0.71, 3.5],
    [0.75, 4.4],
    [0.79, 5.2],
    [0.84, 6.4],
    [0.89, 7.3],
    [0.94, 7.6],
    [1.03, 6.2],
  ]);
  const chinScore = interpAnchors(bio.chinProjectionRatio, [
    [0.18, 1.8],
    [0.28, 2.6],
    [0.38, 3.6],
    [0.46, 4.5],
    [0.52, 5.2],
    [0.60, 6.2],
    [0.68, 7.2],
    [0.78, 7.5],
  ]);
  const hasGonial = bio.gonialAngleProfileDeg !== null && Number.isFinite(bio.gonialAngleProfileDeg);
  const gonialScore = hasGonial
    ? (bio.gonialAngleProfileDeg as number) <= 120
      ? interpAnchors(bio.gonialAngleProfileDeg as number, [[98, 3.8], [108, 5.6], [116, 7.1], [120, 7.0]])
      : interpAnchors(bio.gonialAngleProfileDeg as number, [[120, 7.0], [123, 6.0], [127, 5.1], [132, 4.2], [138, 3.2], [146, 2.0], [154, 1.4]])
    : null;

  const jawlineScore = round1(
    clamp(
      gonialScore !== null
        ? jawNormScore * 0.44 + gonialScore * 0.30 + chinScore * 0.26
        : jawNormScore * 0.62 + chinScore * 0.38,
      1.0,
      8.5,
    ),
  );
  const jawlineConf = bio.lensDistortionFlag ? 0.62 : hasGonial ? 0.88 : 0.72;

  // 3. Symmetry (realistic webcam tolerance: 87–92% stays MTN 4.8–5.6)
  const symmetryScore = round1(
    clamp(
      interpAnchors(bio.symmetryPct, [
        [68, 1.6],
        [75, 2.5],
        [80, 3.5],
        [85, 4.4],
        [89, 5.2],
        [93, 6.0],
        [96, 6.9],
        [99, 7.7],
      ]),
      1.0,
      8.0,
    ),
  );
  const symmetryConf = bio.lensDistortionFlag ? 0.68 : 0.90;

  // 4. fWHR (realistic average 1.84–1.92 sits MTN 5.0–5.7; strong 1.96–2.10 hits 6.2–7.2)
  const fwhrRaw = bio.fwhr <= 2.12
    ? interpAnchors(bio.fwhr, [[1.52, 1.8], [1.62, 2.7], [1.70, 3.5], [1.77, 4.3], [1.85, 5.1], [1.94, 6.0], [2.03, 6.9], [2.12, 7.3]])
    : interpAnchors(bio.fwhr, [[2.12, 7.3], [2.22, 6.1], [2.35, 4.8], [2.50, 3.4]]);
  const fwhrScore = round1(clamp(fwhrRaw, 1.0, 7.8));
  const fwhrConf = bio.lensDistortionFlag ? 0.60 : 0.88;

  // 5. Orbital (FREEZES canthus cleanly when head tilted or squinting — NEVER crashes score to 2.0!)
  const pixelOrb = typeof bio.orbitalPixelScore === 'number' && Number.isFinite(bio.orbitalPixelScore)
    ? clamp(bio.orbitalPixelScore, 1.0, 8.8)
    : null;
  const pixelOrbRel = pixelOrb !== null
    ? clamp(bio.orbitalReliability ?? (bio.lightingScore >= 55 ? 0.85 : 0.45), 0.25, 1.0)
    : 0;

  let orbitalScore: number | null = null;
  let orbitalConf = 0;

  if (canthalValid) {
    const canthalScore = interpAnchors(canthalTiltDeg, [
      [-5.0, 1.8],
      [-3.2, 2.6],
      [-1.5, 3.6],
      [-0.4, 4.5],
      [0.4, 5.1],
      [1.8, 6.0],
      [3.2, 6.9],
      [4.8, 7.5],
      [6.5, 7.2],
    ]);
    const spacingScore = interpAnchors(eyeSpacingRatio, [
      [0.74, 2.6],
      [0.84, 3.9],
      [0.93, 4.9],
      [1.00, 5.5],
      [1.06, 5.6],
      [1.14, 4.8],
      [1.24, 3.7],
      [1.36, 2.5],
    ]);
    const geoOrb = canthalScore * 0.72 + spacingScore * 0.28;
    if (pixelOrb !== null && pixelOrbRel >= 0.35) {
      const pxShare = clamp(0.45 * pixelOrbRel, 0.18, 0.48);
      orbitalScore = round1(clamp(geoOrb * (1 - pxShare) + pixelOrb * pxShare, 1.0, 8.5));
      orbitalConf = clamp(0.70 + 0.25 * pixelOrbRel, 0.68, 0.95);
    } else {
      orbitalScore = round1(clamp(geoOrb, 1.0, 8.2));
      orbitalConf = 0.75;
    }
  } else {
    // Canthus locked due to squint/tilt: rely softly on pixel under-eye ONLY if light is good, else exclude cleanly
    if (pixelOrb !== null && pixelOrbRel >= 0.55) {
      orbitalScore = round1(pixelOrb);
      orbitalConf = round1(pixelOrbRel * 0.50); // capped <= 0.50 so locked pose cannot trigger Bottleneck Cap
    } else {
      orbitalScore = null;
      orbitalConf = 0;
    }
  }

  // 6. Dermal (confidence-weighted by lighting/noise floor — dark webcams never fake a 2.0 bottleneck!)
  const dermalScore = typeof bio.dermalPixelScore === 'number' && Number.isFinite(bio.dermalPixelScore)
    ? round1(clamp(bio.dermalPixelScore, 1.0, 8.8))
    : null;
  const dermalConf = dermalScore !== null
    ? clamp(bio.dermalReliability ?? (bio.lightingScore >= 55 ? 0.85 : 0.42), 0.25, 1.0)
    : 0;

  // 7. De-bloat / freshness (neutral baseline ~5.0–6.0, capped so lack of bloat never hides weak bones)
  const bloatScore = interpAnchors(bio.cheekWidthRatio, [
    [0.92, 2.2],
    [0.84, 3.4],
    [0.78, 4.4],
    [0.73, 5.2],
    [0.68, 5.9],
    [0.63, 6.4],
  ]);
  const tensionSum =
    bio.blendshapesTension.browFurrow
    + bio.blendshapesTension.eyeSquint * 0.6
    + bio.blendshapesTension.jawClench * 0.7;
  const calmFactor = clamp(1 - tensionSum / 2.2, 0.2, 1.0);
  const freshnessScore = Math.round(clamp(((bloatScore - 1.5) / 5.0) * 75 + calmFactor * 25, 10, 96));
  const debloatScore = round1(clamp(bloatScore * 0.85 + (1.5 + calmFactor * 4.5) * 0.15, 1.0, 6.4));
  const debloatConf = 0.78;

  const overallScore = computeStrictCompositeScore([
    { id: 'jawline', score: jawlineScore, weight: 0.23, core: true, confidence: jawlineConf },
    { id: 'orbital', score: orbitalScore, weight: 0.20, core: true, confidence: orbitalConf },
    { id: 'dermal', score: dermalScore, weight: 0.16, core: true, confidence: dermalConf },
    { id: 'symmetry', score: symmetryScore, weight: 0.14, core: true, confidence: symmetryConf },
    { id: 'fwhr', score: fwhrScore, weight: 0.10, core: true, confidence: fwhrConf },
    { id: 'thirds', score: thirdsScore, weight: 0.10, core: true, confidence: thirdsConf },
    { id: 'debloat', score: debloatScore, weight: 0.07, core: false, confidence: debloatConf },
  ]);

  return {
    jawlineScore,
    jawlineConf,
    orbitalScore,
    orbitalConf,
    dermalScore,
    dermalConf,
    symmetryScore,
    symmetryConf,
    fwhrScore,
    fwhrConf,
    thirdsScore,
    thirdsConf,
    thirdsBalancePct,
    lowerToMiddleRatio,
    debloatScore,
    debloatConf,
    freshnessScore,
    overallScore,
  };
}

/**
 * Produces a compact calibrated 3D summary to pass to Cyber-Oracle (gemini-helium)
 * so AI visual judgment stays aligned with Hyprgromia while respecting per-axis confidence.
 */
export function buildCalibrated3DSummary(
  bio: CalibratedBioInput,
  eyeSpacingRatio = 1.0,
): Calibrated3DSummary {
  const c = computeCalibratedAxes(bio, eyeSpacingRatio);
  const toAxis = (
    id: string,
    score: number | null,
    conf: number,
    note: string,
  ): CalibratedAxisSummary => ({
    id,
    score,
    confidence: Math.round(clamp(conf, 0, 1) * 100),
    status: score === null || conf < 0.45 ? 'unreliable' : strictStatusForScore(score),
    note,
  });

  const notes: string[] = [];
  if (bio.canthalValid === false || bio.squintDetected) {
    notes.push('Кантус заблокирован (наклон/прищур) — доверять фото.');
  }
  if (c.dermalScore !== null && c.dermalConf < 0.55) {
    notes.push('Слабый свет/шум — низкое доверие к пиксельному датчику кожи.');
  }
  if (bio.lensDistortionFlag) {
    notes.push('Близкая широкоугольная линза — снижена точность геометрии.');
  }

  return {
    overallCalibratedScore: c.overallScore,
    tier: deriveStrictTier(c.overallScore),
    axes: [
      toAxis('jawline_ramus', c.jawlineScore, c.jawlineConf, `Go/Zy=${bio.jawToZygomaRatio.toFixed(2)}${bio.gonialAngleProfileDeg !== null ? `, Go=${bio.gonialAngleProfileDeg.toFixed(0)}°` : ', без профиля'}`),
      toAxis('orbital_vector', c.orbitalScore, c.orbitalConf, bio.canthalValid === false || bio.squintDetected ? 'кантус недействителен' : `canthus=${((bio.canthalTiltLeftDeg + bio.canthalTiltRightDeg) / 2).toFixed(1)}°`),
      toAxis('dermal_matrix', c.dermalScore, c.dermalConf, bio.dermalIssuesRu || (c.dermalScore === null ? 'нет оценки пикселей' : 'пиксель-анализ')),
      toAxis('midface_thirds', c.thirdsScore, c.thirdsConf, `нижняя/средняя=${c.lowerToMiddleRatio.toFixed(2)} (точка 10 исключена)`),
      toAxis('symmetry', c.symmetryScore, c.symmetryConf, `${bio.symmetryPct.toFixed(1)}%`),
      toAxis('fwhr', c.fwhrScore, c.fwhrConf, `${bio.fwhr.toFixed(2)}`),
      toAxis('debloat', c.debloatScore, c.debloatConf, `свежесть ${c.freshnessScore}%`),
    ],
    notes,
  };
}

