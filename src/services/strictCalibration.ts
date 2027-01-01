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

export interface WeightedMetricScore {
  id: string;
  score: number | null | undefined; // 1.0..10.0 (null = unmeasured, excluded from average!)
  weight: number;
  /** Core structural/visual zones trigger bottleneck cap if < 3.5 */
  core?: boolean;
}

export interface StrictCompositeOptions {
  /** Direct penalty for squinting / fraud attempts (0..2.0) */
  squintPenalty?: number;
  /** Extra penalty for severe facial asymmetry (0..1.5) */
  asymmetryPenalty?: number;
  /** Extra penalty for elongated midface > 39% (0..1.2) */
  midfacePenalty?: number;
}

const clamp = (val: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, val));

const round1 = (val: number): number => {
  if (!Number.isFinite(val)) return 1.0;
  return Math.round(val * 10) / 10;
};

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

/**
 * Always aligns tier label with the strict score scale so mismatched/legacy
 * labels (e.g. 5.2 labeled "LTN" or 3.5 labeled "MTN") cannot slip through.
 */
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
 * Strict Harmonic + Hard Bottleneck Cap composite score (1.0–10.0).
 * - Unmeasured (null/undefined/NaN) metrics are excluded rather than replaced with 5.0.
 * - Strong soft-tissue metrics (e.g. low bloat) cannot mask failing core zones.
 * - Hard cap: 1 core zone < 3.5 => max weakest + 1.1; 2+ core zones < 3.5 => max weakest + 0.6.
 */
export function computeStrictCompositeScore(
  items: readonly WeightedMetricScore[],
  options: StrictCompositeOptions = {},
): number {
  const valid = items.filter(
    (item): item is WeightedMetricScore & { score: number } =>
      typeof item.score === 'number' && Number.isFinite(item.score) && item.weight > 0,
  );
  if (valid.length === 0) return 1.0;

  const totalWeight = valid.reduce((acc, item) => acc + item.weight, 0) || 1;
  let logSum = 0;
  let invSum = 0;
  let coreMin = 10;
  let bottleneckDrag = 0;
  let weakCoreCount = 0;
  let hasCore = false;

  for (const item of valid) {
    const s = clamp(item.score, 1.0, 10.0);
    const w = item.weight / totalWeight;
    logSum += w * Math.log(s);
    invSum += w / s;

    if (item.core !== false) {
      hasCore = true;
      if (s < coreMin) coreMin = s;
      if (s < 3.5) {
        weakCoreCount += 1;
        bottleneckDrag += (3.5 - s) * 0.08;
      }
    }
  }

  const geometricMean = Math.exp(logSum);
  const harmonicMean = 1 / Math.max(1e-6, invSum);

  // Blend 45% geometric + 55% harmonic (harmonic naturally punishes weak links)
  let score = geometricMean * 0.45 + harmonicMean * 0.55;

  if (hasCore && coreMin < 3.0) {
    bottleneckDrag += (3.0 - coreMin) * 0.1;
  }
  if (weakCoreCount >= 2) {
    bottleneckDrag += (weakCoreCount - 1) * 0.06;
  }

  score -= Math.min(0.45, bottleneckDrag);

  // Hard Bottleneck Ceiling: no soft-tissue score can rescue failing core zones
  if (hasCore && weakCoreCount >= 2) {
    score = Math.min(score, coreMin + 0.6);
  } else if (hasCore && weakCoreCount === 1) {
    score = Math.min(score, coreMin + 1.1);
  }

  if (options.squintPenalty) score -= clamp(options.squintPenalty, 0, 1.6);
  if (options.asymmetryPenalty) score -= clamp(options.asymmetryPenalty, 0, 1.3);
  if (options.midfacePenalty) score -= clamp(options.midfacePenalty, 0, 1.2);

  return round1(clamp(score, 1.0, 10.0));
}

export interface ReconcileAiOptions {
  /** Number of distinct moderate/severe defects listed by the model */
  defectCount?: number;
}

/**
 * Consistency Guard reconciling an AI-returned overall score with its own
 * sub-metrics and listed defect count. Prevents flattering models from returning
 * 4.8–5.2 overall when 3+ defects exist or sub-metrics drop below 3.8.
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
    return { id: m.id, score: m.score, weight: meta.w, core: meta.core };
  });

  const strictComposite = computeStrictCompositeScore(weighted);
  const weakSubCount = weighted.filter(
    (m) => m.core !== false && typeof m.score === 'number' && m.score < 3.8,
  ).length;
  const defectCount = Math.max(0, options.defectCount ?? 0);

  // Tight cap: allow at most +0.15 nuance over strict bottleneck composite
  let capped = Math.min(clampedAi, round1(strictComposite + 0.15));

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
 * Eliminates fantasy jumps like 5.2 -> 6.4 or 3.2 -> 6.0.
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
 * Single front angle (1/3) is capped at 48% (never 68%+).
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
