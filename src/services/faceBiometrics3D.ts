/**
 * Real-time 3D Face Landmarker & Craniofacial Geometry Engine.
 * Lazy-loads @mediapipe/tasks-vision (WASM + .task model from CDN) strictly
 * on the client so Vite & Cloudflare Worker bundles stay compact.
 */

import type { FaceLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision';

export type ScanAngleMode = 'front' | 'left' | 'right';
export type DeficiencyZoneId =
  | 'orbital'
  | 'midface_edema'
  | 'jawline_ramus'
  | 'chin_projection'
  | 'neck_fhp'
  | 'skin_dermal'
  | 'asymmetry';

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface CompactLandmarkTuple extends Array<number> {
  0: number;
  1: number;
  2: number;
}

export interface FacePose3D {
  yawDeg: number; // + = turned right, - = turned left (mirrored-safe)
  pitchDeg: number; // + = chin up, - = chin down
  rollDeg: number; // + = tilted clockwise
}

export interface BlendshapesTension {
  jawClench: number; // 0..1
  browFurrow: number; // 0..1
  eyeSquint: number; // 0..1
  mouthPress: number; // 0..1
}

export interface FacialThirdsRatio {
  upperPct: number; // Tr-G (estimated; MediaPipe point 10 sits below hairline)
  middlePct: number; // G-Sn
  lowerPct: number; // Sn-Me
  /** Anatomical ratio lower/middle (ideal ~1.00–1.10; immune to point 10 hairline error) */
  lowerToMiddleRatio?: number;
  label: string; // e.g. "32% : 34% : 34%"
}

export interface FaceConnection {
  start: number;
  end: number;
}

export interface OfficialFaceConnectors {
  tesselation: FaceConnection[];
  leftEye: FaceConnection[];
  rightEye: FaceConnection[];
  leftIris: FaceConnection[];
  rightIris: FaceConnection[];
  leftEyebrow: FaceConnection[];
  rightEyebrow: FaceConnection[];
  faceOval: FaceConnection[];
  lips: FaceConnection[];
}

export interface ProjectionParams {
  videoW: number;
  videoH: number;
  viewW: number;
  viewH: number;
  isMirrored: boolean;
  fit?: 'cover' | 'contain';
}

export interface ProjectionTransform {
  scale: number;
  drawnW: number;
  drawnH: number;
  offsetX: number;
  offsetY: number;
  isMirrored: boolean;
}

/**
 * Single source of truth for projecting normalized MediaPipe coordinates [0..1]
 * onto a CSS-sized Canvas overlaid on a <video>/<img> using object-fit: cover | contain.
 */
export function computeProjectionTransform(params: ProjectionParams): ProjectionTransform {
  const { videoW, videoH, viewW, viewH, isMirrored, fit = 'cover' } = params;
  const safeVW = Math.max(1, videoW);
  const safeVH = Math.max(1, videoH);
  const scale = fit === 'contain'
    ? Math.min(viewW / safeVW, viewH / safeVH)
    : Math.max(viewW / safeVW, viewH / safeVH);
  const drawnW = safeVW * scale;
  const drawnH = safeVH * scale;
  const offsetX = (viewW - drawnW) / 2;
  const offsetY = (viewH - drawnH) / 2;
  return { scale, drawnW, drawnH, offsetX, offsetY, isMirrored };
}

export function projectLandmarkToCanvas(
  lm: Point3D,
  tx: ProjectionTransform,
): { x: number; y: number } {
  const nx = tx.isMirrored ? 1 - lm.x : lm.x;
  return {
    x: nx * tx.drawnW + tx.offsetX,
    y: lm.y * tx.drawnH + tx.offsetY,
  };
}

/**
 * Scalar One-Euro Filter (Casiez et al., 2012) for jitter-free, low-latency tracking.
 */
class OneEuroScalar {
  private xPrev: number | null = null;
  private dxPrev = 0;

  constructor(
    private minCutoff: number,
    private beta: number,
    private dCutoff: number,
  ) {}

  private alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  filter(x: number, dt: number): number {
    if (this.xPrev === null) {
      this.xPrev = x;
      this.dxPrev = 0;
      return x;
    }
    const safeDt = Math.max(1 / 240, Math.min(0.2, dt));
    const dx = (x - this.xPrev) / safeDt;
    const aD = this.alpha(this.dCutoff, safeDt);
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;
    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = this.alpha(cutoff, safeDt);
    const xHat = a * x + (1 - a) * this.xPrev;
    this.xPrev = xHat;
    this.dxPrev = dxHat;
    return xHat;
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
  }
}

/**
 * Adaptive One-Euro Filter across all 478 3D face landmarks.
 * Smooths subtle sensor jitter when stationary while staying locked during fast head turns.
 */
export class LandmarksOneEuroFilter {
  private filters: Array<[OneEuroScalar, OneEuroScalar, OneEuroScalar]> = [];
  private lastTsMs: number | null = null;

  constructor(
    private minCutoff = 1.65,
    private beta = 0.085,
    private dCutoff = 1.0,
  ) {}

  filter(raw: readonly Point3D[], tsMs: number): Point3D[] {
    if (this.lastTsMs !== null && tsMs - this.lastTsMs > 350) {
      this.reset();
    }
    const dt = this.lastTsMs === null ? 1 / 30 : Math.max(1 / 240, (tsMs - this.lastTsMs) / 1000);
    this.lastTsMs = tsMs;

    if (this.filters.length !== raw.length) {
      this.filters = raw.map(() => [
        new OneEuroScalar(this.minCutoff, this.beta, this.dCutoff),
        new OneEuroScalar(this.minCutoff, this.beta, this.dCutoff),
        new OneEuroScalar(this.minCutoff, this.beta * 0.5, this.dCutoff),
      ]);
    }

    const out = new Array<Point3D>(raw.length);
    for (let i = 0; i < raw.length; i += 1) {
      const f = this.filters[i];
      const p = raw[i];
      out[i] = {
        x: f[0].filter(p.x, dt),
        y: f[1].filter(p.y, dt),
        z: f[2].filter(p.z, dt),
      };
    }
    return out;
  }

  reset(): void {
    this.lastTsMs = null;
    for (const triplet of this.filters) {
      triplet[0].reset();
      triplet[1].reset();
      triplet[2].reset();
    }
  }
}

export interface PixelSkinAndOrbitalMetrics {
  dermalPixelScore: number; // 1.0..10.0
  orbitalPixelScore: number; // 1.0..10.0
  /** 0..1 confidence of pixel dermal estimate (drops on dark/noisy/compressed webcams) */
  dermalReliability: number;
  /** 0..1 confidence of pixel orbital estimate (drops under overhead shadows or dark frames) */
  orbitalReliability: number;
  skinRednessIndex: number; // 0..100 (higher = more redness/inflammation/uneven tone)
  skinTextureNoise: number; // 0..100 (higher = more blemishes/spots/grain/roughness)
  underEyeDropPct: number; // % luma drop under-eye vs mid-cheek (higher = darker bags/hollows)
  scleralShowPct: number; // proxy % vertical eye opening vs iris diameter
  dermalIssuesRu: string;
  orbitalIssuesRu: string;
}

export interface Biometrics3D {
  pose: FacePose3D;
  facialThirds: FacialThirdsRatio;
  /** True when upper third uses hairline offset estimate for MediaPipe point 10 */
  trichionEstimated?: boolean;
  fwhr: number;
  canthalTiltLeftDeg: number;
  canthalTiltRightDeg: number;
  canthalAsymmetryDeg: number;
  /** False when squinting (eyeSquint > 0.22), |pitch| > 6°, or |yaw| > 8° */
  canthalValid?: boolean;
  canthalInvalidReason?: string;
  squintDetected?: boolean;
  lensDistortionFlag?: boolean;
  /** Real source frame dimensions used for isotropic pixel conversion */
  frameWidth?: number;
  frameHeight?: number;
  aspectRatio?: number;
  /** Interpupillary distance / frameWidth */
  ipdRatio?: number;
  /** Interpupillary distance / bizygomatic width (flags close wide-angle selfie distortion > 0.56) */
  ipdToZyRatio?: number;
  jawToZygomaRatio: number; // Go-Go / Zy-Zy
  gonialAngleProfileDeg: number | null;
  chinProjectionRatio: number; // signed forward Sn->Pog relative to face height
  symmetryPct: number; // 0..100 (isotropic + roll/yaw-compensated)
  zDepthMidface: number; // distance-invariant relative Z relief (% of face height)
  cheekWidthRatio: number; // buccal width / Zy-Zy (tracks de-bloat deltas)
  blendshapesTension: BlendshapesTension;
  lightingScore: number; // 0..100
  brightnessRaw?: number; // 0..255 luma mean
  contrastScore: number; // 0..100
  faceScale: number; // bbox height ratio 0..1
  distanceWarning: string;
  /** Optional real canvas pixel metrics for skin & under-eye analysis */
  dermalPixelScore?: number;
  orbitalPixelScore?: number;
  dermalReliability?: number;
  orbitalReliability?: number;
  skinRednessIndex?: number;
  skinTextureNoise?: number;
  underEyeDropPct?: number;
  scleralShowPct?: number;
  dermalIssuesRu?: string;
  orbitalIssuesRu?: string;
  angle: ScanAngleMode;
  landmarksCount: number;
  capturedAt: string;
}

const MEDIAPIPE_VERSION = '1.5.0';
const WASM_CDN_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/** Key anthropometric MediaPipe FaceMesh (478-point) landmark indices */
export const LM = {
  TR: 10, // hairline / forehead top proxy
  G: 9, // glabella
  NASION: 168,
  NOSE_TIP: 1,
  SN: 2, // subnasale
  POG: 199, // pogonion (anterior chin)
  ME: 152, // menton (lowest chin edge)
  ZY_L: 234, // viewer left zygion / tragus proxy
  ZY_R: 454, // viewer right zygion / tragus proxy
  GO_L: 172, // left gonion
  GO_R: 397, // right gonion
  CHEEK_HIGH_L: 116,
  CHEEK_HIGH_R: 345,
  BUCCAL_L: 205, // cheek soft-tissue width (de-bloat marker)
  BUCCAL_R: 425,
  JAW_MID_L: 149,
  JAW_MID_R: 378,
  EX_L: 33, // left eye outer canthus (viewer left)
  EN_L: 133, // left eye inner canthus
  EN_R: 362, // right eye inner canthus
  EX_R: 263, // right eye outer canthus (viewer right)
  IRIS_L: 468, // viewer left iris center (present with 478 landmarks)
  IRIS_R: 473, // viewer right iris center
  BROW_L: 105,
  BROW_R: 334,
  BROW_INNER_L: 55,
  BROW_INNER_R: 285,
  EYE_TOP_L: 159,
  EYE_BOT_L: 145,
  EYE_TOP_R: 386,
  EYE_BOT_R: 374,
  LIP_TOP: 13,
  LIP_BOT: 14,
  MOUTH_L: 61,
  MOUTH_R: 291,
  UPPER_LIP_TOP: 0,
  TEMPLE_L: 127,
  TEMPLE_R: 356,
} as const;

/** Simplified anatomical contour chains for Cyber-HUD Canvas rendering & fallback overlays */
export const HUD_CONTOURS = {
  jawline: [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454],
  jawlineLowerLeft: [152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234],
  jawlineLowerRight: [152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454],
  noseBridge: [168, 6, 197, 195, 5, 4, 1, 2],
  noseBase: [98, 97, 2, 326, 327],
  leftEye: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7, 33],
  rightEye: [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382, 362],
  leftBrow: [70, 63, 105, 66, 107],
  rightBrow: [336, 296, 334, 293, 300],
  lipsOuter: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185, 61],
  midline: [10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 164, 0, 17, 18, 200, 199, 175, 152],
  cheekLeft: [116, 117, 118, 101, 205, 187, 172],
  cheekRight: [345, 346, 347, 330, 425, 411, 397],
  faceOval: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 10],
} as const;

/** Anchor landmark indices + human labels for interactive deficiency map */
export const ZONE_ANCHORS: Record<
  DeficiencyZoneId,
  { indices: readonly number[]; label: string; color: string }
> = {
  orbital: {
    indices: [145, 374, 33, 133, 362, 263],
    label: 'Орбиты и глаза',
    color: '#38BDF8',
  },
  midface_edema: {
    indices: [205, 116, 425, 345],
    label: 'Отёк средней трети',
    color: '#F59E0B',
  },
  jawline_ramus: {
    indices: [172, 58, 397, 288],
    label: 'Угол челюсти (Go)',
    color: '#FB7185',
  },
  chin_projection: {
    indices: [152, 199],
    label: 'Проекция подбородка',
    color: '#C084FC',
  },
  neck_fhp: {
    indices: [152],
    label: 'Шея и осанка (FHP)',
    color: '#34D399',
  },
  skin_dermal: {
    indices: [151, 101, 330],
    label: 'Кожа и текстура',
    color: '#FACC15',
  },
  asymmetry: {
    indices: [234, 454, 168],
    label: 'Симметрия осей',
    color: '#F97316',
  },
};

const round = (val: number, digits = 2): number => {
  if (!Number.isFinite(val)) return 0;
  const mult = 10 ** digits;
  return Math.round(val * mult) / mult;
};

const clamp = (val: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, val));

/**
 * Convert normalized MediaPipe landmark [0..1] into isotropic pixel space.
 * MediaPipe scales x and z roughly by frameWidth and y by frameHeight.
 */
export function toIsotropicPt(p: Point3D, frameWidth: number, frameHeight: number): Point3D {
  const safeW = Number.isFinite(frameWidth) && frameWidth > 0 ? frameWidth : 1;
  const safeH = Number.isFinite(frameHeight) && frameHeight > 0 ? frameHeight : 1;
  return {
    x: p.x * safeW,
    y: p.y * safeH,
    z: p.z * safeW,
  };
}

/**
 * Compute aspect-preserving sample canvas size fitting within maxDim (no square squash).
 */
export function fitSampleDimensions(
  srcW: number,
  srcH: number,
  maxDim = 256,
): { width: number; height: number } {
  const w = Math.max(1, srcW);
  const h = Math.max(1, srcH);
  const scale = maxDim / Math.max(w, h);
  return {
    width: Math.max(32, Math.round(w * scale)),
    height: Math.max(32, Math.round(h * scale)),
  };
}

const dist2 = (a: Point3D, b: Point3D): number => Math.hypot(a.x - b.x, a.y - b.y);
const dist3 = (a: Point3D, b: Point3D): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * Angle at vertex b formed by isotropic 3D vectors (a - b) and (c - b).
 * Returns null if either vector is degenerate (never fabricates a fake 120° angle).
 */
function angleDegAtVertex(a: Point3D, b: Point3D, c: Point3D): number | null {
  const ux = a.x - b.x;
  const uy = a.y - b.y;
  const uz = a.z - b.z;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const vz = c.z - b.z;
  const magU = Math.hypot(ux, uy, uz);
  const magV = Math.hypot(vx, vy, vz);
  if (!Number.isFinite(magU) || !Number.isFinite(magV) || magU < 1e-6 || magV < 1e-6) return null;
  const cos = clamp((ux * vx + uy * vy + uz * vz) / (magU * magV), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Compute eye-horizontal roll angle in screen Y-down space (clockwise = +deg)
 * directly from isotropic iris centers (468, 473) with inner-canthus (133, 362) fallback.
 */
function computeScreenRollRad(isoLandmarks: readonly Point3D[]): number {
  const hasIris =
    isoLandmarks.length > LM.IRIS_R
    && isoLandmarks[LM.IRIS_L] !== undefined
    && isoLandmarks[LM.IRIS_R] !== undefined;
  const leftAnchor = hasIris ? isoLandmarks[LM.IRIS_L] : isoLandmarks[LM.EN_L];
  const rightAnchor = hasIris ? isoLandmarks[LM.IRIS_R] : isoLandmarks[LM.EN_R];
  const dx = rightAnchor.x - leftAnchor.x;
  const dy = rightAnchor.y - leftAnchor.y;
  if (Math.hypot(dx, dy) < 1e-5) return 0;
  return Math.atan2(dy, dx);
}

/**
 * Extract yaw, pitch, roll in degrees from MediaPipe 4x4 column-major transform matrix.
 * MediaPipe's matrix is right-handed Y-up; rollDeg is converted to match Y-down screen
 * clockwise-positive convention (consistent with the landmark fallback).
 */
export function computePoseFromMatrix(
  matrixData: ArrayLike<number> | undefined,
  landmarks: readonly Point3D[],
  frameWidth = 1,
  frameHeight = 1,
): FacePose3D {
  if (matrixData && matrixData.length >= 16) {
    // MediaPipe outputs column-major 4x4 matrix in right-handed Y-up coordinates
    const r00 = matrixData[0];
    const r10 = matrixData[1];
    const r20 = matrixData[2];
    const r21 = matrixData[6];
    const r22 = matrixData[10];

    const sy = Math.hypot(r00, r10);
    let pitchRad: number;
    let yawRad: number;
    let rollRad: number;

    if (sy > 1e-6) {
      pitchRad = Math.atan2(r21, r22);
      yawRad = Math.atan2(-r20, sy);
      // Negate Y-up Z-rotation so clockwise tilt on screen (Y-down) is positive (+deg)
      rollRad = Math.atan2(-r10, r00);
    } else {
      pitchRad = Math.atan2(-matrixData[9], matrixData[5]);
      yawRad = Math.atan2(-r20, sy);
      rollRad = 0;
    }

    return {
      yawDeg: round((yawRad * 180) / Math.PI, 1),
      pitchDeg: round((pitchRad * 180) / Math.PI, 1),
      rollDeg: round((rollRad * 180) / Math.PI, 1),
    };
  }

  // Isotropic fallback estimate from landmarks
  const iso = landmarks.map((p) => toIsotropicPt(p, frameWidth, frameHeight));
  const rollRad = computeScreenRollRad(iso);
  const cosR = Math.cos(-rollRad);
  const sinR = Math.sin(-rollRad);
  const origin = iso[LM.NASION];
  const rot = (p: Point3D) => {
    const dx = p.x - origin.x;
    const dy = p.y - origin.y;
    return { x: dx * cosR - dy * sinR, y: dx * sinR + dy * cosR };
  };

  const left = rot(iso[LM.ZY_L]);
  const right = rot(iso[LM.ZY_R]);
  const nose = rot(iso[LM.NOSE_TIP]);
  const top = rot(iso[LM.TR]);
  const chin = rot(iso[LM.ME]);

  const faceW = Math.max(1e-4, Math.abs(right.x - left.x));
  const midX = (left.x + right.x) / 2;
  const yawDeg = clamp(((nose.x - midX) / faceW) * 140, -90, 90);
  const faceH = Math.max(1e-4, Math.abs(chin.y - top.y));
  const midY = (top.y + chin.y) / 2;
  const pitchDeg = clamp(((midY - nose.y) / faceH) * 90, -60, 60);
  const rollDeg = (rollRad * 180) / Math.PI;

  return {
    yawDeg: round(yawDeg, 1),
    pitchDeg: round(pitchDeg, 1),
    rollDeg: round(rollDeg, 1),
  };
}

/**
 * Computes lighting & contrast scores (0..100) from a small sample canvas.
 */
export function computeFrameLighting(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): { lightingScore: number; brightnessRaw: number; contrastScore: number } {
  try {
    const sw = Math.min(64, Math.max(16, Math.round(width / 10)));
    const sh = Math.min(64, Math.max(16, Math.round(height / 10)));
    const data = ctx.getImageData(0, 0, sw, sh).data;
    let sum = 0;
    let sumSq = 0;
    const count = sw * sh;
    for (let i = 0; i < data.length; i += 4) {
      const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += luma;
      sumSq += luma * luma;
    }
    const mean = sum / count; // 0..255
    const variance = Math.max(0, sumSq / count - mean * mean);
    const stdDev = Math.sqrt(variance);

    // Ideal mean brightness around 115..165
    const brightnessPenalty = mean < 115 ? (115 - mean) * 0.9 : mean > 175 ? (mean - 175) * 0.85 : 0;
    const lightingScore = Math.round(clamp(100 - brightnessPenalty, 0, 100));
    const contrastScore = Math.round(clamp((stdDev / 64) * 100, 0, 100));
    return { lightingScore, brightnessRaw: Math.round(mean), contrastScore };
  } catch {
    return { lightingScore: 70, brightnessRaw: 128, contrastScore: 50 };
  }
}

interface WhiteBalanceGains {
  kR: number;
  kG: number;
  kB: number;
  meanLuma: number;
}

/**
 * Damped Gray-World white-balance estimator over non-clipped midtones (25..235 luma).
 * Neutralizes warm tungsten/yellow lamps & cool LED casts without erasing localized redness.
 */
export function computeWhiteBalanceGains(
  data: Uint8ClampedArray,
  strength = 0.8,
): WhiteBalanceGains {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let lSum = 0;
  let count = 0;
  // Stride by 4 pixels for speed on 256px frames
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    if (luma >= 25 && luma <= 235) {
      rSum += r;
      gSum += g;
      bSum += b;
      lSum += luma;
      count += 1;
    }
  }
  if (count < 24) {
    return { kR: 1, kG: 1, kB: 1, meanLuma: 128 };
  }
  const rMean = Math.max(8, rSum / count);
  const gMean = Math.max(8, gSum / count);
  const bMean = Math.max(8, bSum / count);
  const gray = (rMean + gMean + bMean) / 3;
  const kR = clamp(1 + (gray / rMean - 1) * strength, 0.65, 1.55);
  const kG = clamp(1 + (gray / gMean - 1) * strength, 0.65, 1.55);
  const kB = clamp(1 + (gray / bMean - 1) * strength, 0.65, 1.55);
  return { kR, kG, kB, meanLuma: lSum / count };
}

interface PatchStats {
  lumaMean: number;
  lumaStdNorm: number;
  highFreqNoiseNorm: number;
  redExcess: number;
  spotPct: number;
  valid: boolean;
}

function samplePatchStats(
  data: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  wb: WhiteBalanceGains,
): PatchStats {
  const x0 = Math.max(1, Math.floor(cx - rx));
  const x1 = Math.min(imgW - 2, Math.ceil(cx + rx));
  const y0 = Math.max(1, Math.floor(cy - ry));
  const y1 = Math.min(imgH - 2, Math.ceil(cy + ry));
  if (x1 <= x0 + 2 || y1 <= y0 + 2) {
    return { lumaMean: 128, lumaStdNorm: 0, highFreqNoiseNorm: 0, redExcess: 0, spotPct: 0, valid: false };
  }

  let count = 0;
  let lumaSum = 0;
  let lumaSqSum = 0;
  let redExcessSum = 0;
  let hfSum = 0;

  const lumaAt = (x: number, y: number) => {
    const idx = (y * imgW + x) * 4;
    return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  };

  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const idx = (y * imgW + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      lumaSum += luma;
      lumaSqSum += luma * luma;

      // White-balanced RGB prevents warm tungsten/yellow lamps from inflating redness
      const rb = clamp(r * wb.kR, 0, 255);
      const gb = clamp(g * wb.kG, 0, 255);
      const bb = clamp(b * wb.kB, 0, 255);
      redExcessSum += Math.max(0, rb - (gb * 0.58 + bb * 0.42));

      // 4-neighbor local Laplacian proxy catches pores, texture grain, acne spots
      const lap = Math.abs(
        luma * 4 - lumaAt(x - 1, y) - lumaAt(x + 1, y) - lumaAt(x, y - 1) - lumaAt(x, y + 1),
      );
      hfSum += lap;
      count += 1;
    }
  }

  const lumaMean = lumaSum / Math.max(1, count);
  const variance = Math.max(0, lumaSqSum / Math.max(1, count) - lumaMean * lumaMean);
  const lumaStd = Math.sqrt(variance);
  // Normalize texture & contrast to reference midtone luminance (128) so dim/bright rooms stay comparable
  const lumaScale = clamp(128 / Math.max(40, lumaMean), 0.55, 2.2);
  const lumaStdNorm = lumaStd * lumaScale;
  const highFreqNoiseNorm = (hfSum / Math.max(1, count)) * lumaScale;
  const redExcess = redExcessSum / Math.max(1, count);

  let spotCount = 0;
  const spotThreshold = Math.max(16 / lumaScale, lumaStd * 1.45);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const idx = (y * imgW + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const luma = 0.299 * r + 0.587 * g + 0.114 * data[idx + 2];
      const rb = clamp(r * wb.kR, 0, 255);
      const gb = clamp(g * wb.kG, 0, 255);
      if (Math.abs(luma - lumaMean) > spotThreshold || rb - gb > Math.max(24, redExcess * 1.65 + 8)) {
        spotCount += 1;
      }
    }
  }

  return {
    lumaMean,
    lumaStdNorm,
    highFreqNoiseNorm,
    redExcess,
    spotPct: (spotCount / Math.max(1, count)) * 100,
    valid: count >= 12,
  };
}

/**
 * Pure RGBA buffer analyzer (usable in browser canvas AND Node unit tests).
 * Applies damped gray-world white balance, luminance-normalized texture noise,
 * and low-exposure shadow gating for under-eye circles.
 */
export function analyzeSkinAndOrbitalBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  landmarks: readonly Point3D[],
  frameWidth = width,
  frameHeight = height,
): PixelSkinAndOrbitalMetrics | null {
  if (width < 32 || height < 32 || landmarks.length < 468) return null;
  const wb = computeWhiteBalanceGains(data, 0.8);

  const pt = (idx: number) => ({
    x: clamp(landmarks[idx].x, 0.01, 0.99) * width,
    y: clamp(landmarks[idx].y, 0.01, 0.99) * height,
  });
  // Isotropic points for aspect-invariant eye aspect ratios
  const isoPt = (idx: number) => ({
    x: clamp(landmarks[idx].x, 0.01, 0.99) * Math.max(1, frameWidth),
    y: clamp(landmarks[idx].y, 0.01, 0.99) * Math.max(1, frameHeight),
  });

  const tr = pt(LM.TR);
  const g = pt(LM.G);
  const zyL = pt(LM.ZY_L);
  const zyR = pt(LM.ZY_R);
  const cheekL = pt(LM.CHEEK_HIGH_L);
  const cheekR = pt(LM.CHEEK_HIGH_R);
  const bucL = pt(LM.BUCCAL_L);
  const bucR = pt(LM.BUCCAL_R);
  const eyeBotL = pt(LM.EYE_BOT_L);
  const eyeBotR = pt(LM.EYE_BOT_R);
  const exL = pt(LM.EX_L);
  const enL = pt(LM.EN_L);
  const enR = pt(LM.EN_R);
  const exR = pt(LM.EX_R);

  const faceW = Math.max(12, Math.abs(zyR.x - zyL.x));
  const rx = clamp(faceW * 0.07, 2.5, 16);
  const ry = clamp(faceW * 0.055 * (height / Math.max(1, width)) * (Math.max(1, frameWidth) / Math.max(1, frameHeight)), 2.5, 14);

  // 1. Forehead & left/right cheek skin patches
  const forehead = samplePatchStats(data, width, height, (tr.x + g.x) * 0.5, tr.y * 0.48 + g.y * 0.52, rx * 1.15, ry * 0.9, wb);
  const midCheekL = samplePatchStats(data, width, height, (cheekL.x + bucL.x) * 0.5, (cheekL.y + bucL.y) * 0.5, rx, ry, wb);
  const midCheekR = samplePatchStats(data, width, height, (cheekR.x + bucR.x) * 0.5, (cheekR.y + bucR.y) * 0.5, rx, ry, wb);

  const skinPatches = [forehead, midCheekL, midCheekR].filter((p) => p.valid);
  if (skinPatches.length === 0) return null;

  const avgRed = skinPatches.reduce((a, p) => a + p.redExcess, 0) / skinPatches.length;
  const avgNoise = skinPatches.reduce((a, p) => a + p.highFreqNoiseNorm, 0) / skinPatches.length;
  const avgSpotPct = skinPatches.reduce((a, p) => a + p.spotPct, 0) / skinPatches.length;
  const avgLumaStd = skinPatches.reduce((a, p) => a + p.lumaStdNorm, 0) / skinPatches.length;

  // Cross-patch tone unevenness normalized by mean luma
  const meanLumaAll = Math.max(20, skinPatches.reduce((a, p) => a + p.lumaMean, 0) / skinPatches.length);
  const toneSpreadNorm =
    (skinPatches.reduce((a, p) => a + Math.abs(p.lumaMean - meanLumaAll), 0) / skinPatches.length)
    * clamp(128 / meanLumaAll, 0.55, 2.2);

  // Relative baseline noise floor (smoothest skin patch suppresses ISO grain & JPEG ringing)
  const noiseFloor = Math.min(...skinPatches.map((p) => p.highFreqNoiseNorm));
  const excessNoise = Math.max(0, avgNoise - Math.min(noiseFloor * 0.65, 9));

  // Normalize harshness indices (0..100, higher = worse skin quality)
  // Relative comparisons keep normal smartphone skin from being crushed by JPEG noise
  const skinRednessIndex = round(clamp(((avgRed - 11) / 38) * 100, 0, 100), 1);
  const skinTextureNoise = round(
    clamp(((excessNoise - 4.0) / 30) * 52 + (Math.max(0, avgSpotPct - 4) / 26) * 32 + (Math.max(0, avgLumaStd - 8) / 32) * 16, 0, 100),
    1,
  );
  const unevennessPenalty = clamp((toneSpreadNorm - 6) / 22, 0, 1) * 1.1;

  // Sensor reliability: drops cleanly on dark rooms or high ISO noise floors instead of faking a 2.0 score
  const exposureRel = wb.meanLuma >= 95
    ? 1.0
    : clamp((wb.meanLuma - 32) / 63, 0.25, 0.95);
  const grainRel = noiseFloor <= 10
    ? 1.0
    : clamp(1 - (noiseFloor - 10) / 26, 0.3, 0.95);
  const dermalReliability = round(clamp(exposureRel * 0.65 + grainRel * 0.35, 0.25, 1.0), 2);

  // Calibrated DERMAL score (1.0..8.8): clean normal smartphone skin ~5.2–6.4, mild texture ~4.3–4.9, acne/spots <3.5
  const rawDermal =
    7.8
    - (skinTextureNoise / 100) * 4.9
    - (skinRednessIndex / 100) * 2.8
    - unevennessPenalty * 1.0;
  const dermalPixelScore = round(clamp(rawDermal, 1.0, 8.8), 1);

  const dermalIssues: string[] = [];
  if (dermalReliability < 0.55) dermalIssues.push('слабый свет/шум (точность снижена)');
  if (skinTextureNoise >= 56) dermalIssues.push('неровная текстура/высыпания');
  else if (skinTextureNoise >= 36 && dermalReliability >= 0.5) dermalIssues.push('умеренные поры/текстура');
  if (skinRednessIndex >= 52) dermalIssues.push('выраженная краснота');
  else if (skinRednessIndex >= 34 && dermalReliability >= 0.5) dermalIssues.push('пятна/покраснение');
  if (unevennessPenalty >= 0.55) dermalIssues.push('неоднородный тон');
  const dermalIssuesRu = dermalIssues.length > 0 ? dermalIssues.join(', ') : 'ровный тон';

  // 2. Under-eye vs mid-cheek luminance drop (compensated for overhead ceiling light & dim rooms)
  const eyeSpanPxL = Math.max(4, Math.hypot(enL.x - exL.x, enL.y - exL.y));
  const eyeSpanPxR = Math.max(4, Math.hypot(exR.x - enR.x, exR.y - enR.y));
  const underL = samplePatchStats(data, width, height, eyeBotL.x, eyeBotL.y + eyeSpanPxL * 0.28, eyeSpanPxL * 0.34, eyeSpanPxL * 0.16, wb);
  const underR = samplePatchStats(data, width, height, eyeBotR.x, eyeBotR.y + eyeSpanPxR * 0.28, eyeSpanPxR * 0.34, eyeSpanPxR * 0.16, wb);

  const validCheeks = [midCheekL, midCheekR].filter((p) => p.valid);
  const cheekBaseLuma = Math.max(
    18,
    validCheeks.length > 0
      ? validCheeks.reduce((a, p) => a + p.lumaMean, 0) / validCheeks.length
      : wb.meanLuma,
  );
  const validUnder = [underL, underR].filter((p) => p.valid);
  const underLuma = validUnder.length > 0
    ? validUnder.reduce((a, p) => a + p.lumaMean, 0) / validUnder.length
    : cheekBaseLuma;

  const rawDropPct = clamp(((cheekBaseLuma - underLuma) / cheekBaseLuma) * 100, 0, 65);
  // Detect harsh overhead lamp when forehead is significantly brighter than mid-cheek
  const overheadGradient = forehead.valid
    ? clamp((forehead.lumaMean - cheekBaseLuma) / Math.max(30, forehead.lumaMean), 0, 0.45)
    : 0;
  const overheadBiasPct = overheadGradient > 0.1 ? (overheadGradient - 0.1) * 32 : 0;
  const adjustedDropPct = Math.max(0, rawDropPct - overheadBiasPct);

  const shadowReliability = cheekBaseLuma < 60 || wb.meanLuma < 75
    ? clamp((Math.min(cheekBaseLuma, wb.meanLuma) - 24) / 51, 0.3, 0.92)
    : 1.0;
  const overheadRel = overheadGradient > 0.2 ? clamp(1 - (overheadGradient - 0.2) * 1.8, 0.45, 0.9) : 1.0;
  const orbitalReliability = round(clamp(shadowReliability * overheadRel, 0.25, 1.0), 2);
  const underEyeDropPct = round(adjustedDropPct, 1);

  // Scleral show / eye openness proxy in isotropic coordinates
  const iExL = isoPt(LM.EX_L);
  const iEnL = isoPt(LM.EN_L);
  const iEnR = isoPt(LM.EN_R);
  const iExR = isoPt(LM.EX_R);
  const iTopL = isoPt(LM.EYE_TOP_L);
  const iBotL = isoPt(LM.EYE_BOT_L);
  const iTopR = isoPt(LM.EYE_TOP_R);
  const iBotR = isoPt(LM.EYE_BOT_R);

  const eyeSpanIsoL = Math.max(1e-3, Math.hypot(iEnL.x - iExL.x, iEnL.y - iExL.y));
  const eyeSpanIsoR = Math.max(1e-3, Math.hypot(iExR.x - iEnR.x, iExR.y - iEnR.y));
  const eyeHIsoL = Math.hypot(iTopL.x - iBotL.x, iTopL.y - iBotL.y);
  const eyeHIsoR = Math.hypot(iTopR.x - iBotR.x, iTopR.y - iBotR.y);
  const openRatio = ((eyeHIsoL / eyeSpanIsoL) + (eyeHIsoR / eyeSpanIsoR)) * 0.5;
  const scleralShowPct = round(clamp(((openRatio - 0.32) / 0.19) * 100, 0, 100), 1);

  // Calibrated ORBITAL pixel score: neutral slight shadow (~8-12%) lands around ~5.2–5.8
  const orbitalDropPenalty = clamp((underEyeDropPct - 6) / 28, 0, 1.5) * 3.8;
  const scleralPenalty = clamp((scleralShowPct - 18) / 76, 0, 1.2) * 2.2;
  const orbitalPixelScore = round(clamp(7.6 - orbitalDropPenalty - scleralPenalty, 1.0, 8.8), 1);

  const orbitalIssues: string[] = [];
  if (orbitalReliability < 0.55) orbitalIssues.push('тень от света (точность снижена)');
  if (underEyeDropPct >= 24) orbitalIssues.push(`тёмные круги/провалы (-${underEyeDropPct}%)`);
  else if (underEyeDropPct >= 14 && orbitalReliability >= 0.5) orbitalIssues.push(`умеренная тень под глазами (-${underEyeDropPct}%)`);
  if (scleralShowPct >= 48) orbitalIssues.push('открытая склера');
  const orbitalIssuesRu = orbitalIssues.length > 0 ? orbitalIssues.join(', ') : 'плотный контур век';

  return {
    dermalPixelScore,
    orbitalPixelScore,
    dermalReliability,
    orbitalReliability,
    skinRednessIndex,
    skinTextureNoise,
    underEyeDropPct,
    scleralShowPct,
    dermalIssuesRu,
    orbitalIssuesRu,
  };
}

/**
 * Real canvas pixel sampling for DERMAL (forehead/cheeks redness, tone unevenness, texture/spots)
 * and ORBITAL (under-eye tear-trough luminance drop vs mid-cheek + scleral show proxy).
 */
export function computePixelSkinAndOrbitalMetrics(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  landmarks: readonly Point3D[],
  frameWidth = width,
  frameHeight = height,
): PixelSkinAndOrbitalMetrics | null {
  try {
    if (width < 32 || height < 32 || landmarks.length < 468) return null;
    const img = ctx.getImageData(0, 0, width, height);
    return analyzeSkinAndOrbitalBuffer(img.data, width, height, landmarks, frameWidth, frameHeight);
  } catch {
    return null;
  }
}

function extractBlendshapesTension(
  categories: Array<{ categoryName: string; score: number }> | undefined,
): BlendshapesTension {
  if (!categories || categories.length === 0) {
    return { jawClench: 0, browFurrow: 0, eyeSquint: 0, mouthPress: 0 };
  }
  const map = new Map<string, number>();
  for (const cat of categories) {
    map.set(cat.categoryName, cat.score);
  }
  const avg = (a: string, b: string) => round(((map.get(a) ?? 0) + (map.get(b) ?? 0)) / 2, 2);
  return {
    jawClench: round(Math.max(map.get('jawForward') ?? 0, (map.get('mouthShrugLower') ?? 0) * 0.85, (map.get('mouthPucker') ?? 0) * 0.4), 2),
    browFurrow: avg('browDownLeft', 'browDownRight'),
    eyeSquint: avg('eyeSquintLeft', 'eyeSquintRight'),
    mouthPress: avg('mouthPressLeft', 'mouthPressRight'),
  };
}

/**
 * Pure craniofacial geometry calculation (<1ms per frame).
 * Converts normalized MediaPipe coordinates [0..1] to isotropic pixel space
 * (x * frameWidth, y * frameHeight, z * frameWidth) BEFORE every distance & angle.
 */
export function computeBiometrics3D(
  landmarks: readonly Point3D[],
  matrixData: ArrayLike<number> | undefined,
  blendshapeCategories: Array<{ categoryName: string; score: number }> | undefined,
  lightingScore: number,
  contrastScore: number,
  angle: ScanAngleMode,
  brightnessRaw = 128,
  pixelMetrics?: PixelSkinAndOrbitalMetrics | null,
  frameWidth = 1,
  frameHeight = 1,
): Biometrics3D {
  const safeW = Number.isFinite(frameWidth) && frameWidth > 0 ? frameWidth : 1;
  const safeH = Number.isFinite(frameHeight) && frameHeight > 0 ? frameHeight : 1;
  const aspectRatio = round(safeW / safeH, 3);

  // Convert all landmarks into isotropic pixel coordinates FIRST (fixes 16:9 / 4:3 / 3:4 distortion!)
  const iso = landmarks.map((p) => toIsotropicPt(p, safeW, safeH));

  const tr = iso[LM.TR];
  const g = iso[LM.G];
  const sn = iso[LM.SN];
  const me = iso[LM.ME];
  const pog = iso[LM.POG];
  const zyL = iso[LM.ZY_L];
  const zyR = iso[LM.ZY_R];
  const goL = iso[LM.GO_L];
  const goR = iso[LM.GO_R];
  const bucL = iso[LM.BUCCAL_L];
  const bucR = iso[LM.BUCCAL_R];
  const exL = iso[LM.EX_L];
  const enL = iso[LM.EN_L];
  const enR = iso[LM.EN_R];
  const exR = iso[LM.EX_R];

  // Lower brow / glabella ridge anchor (55, 285, 9) for standard anthropometric fWHR
  const browInnerL = iso[LM.BROW_INNER_L] ?? iso[LM.BROW_L];
  const browInnerR = iso[LM.BROW_INNER_R] ?? iso[LM.BROW_R];
  const browRidgeMid: Point3D = {
    x: (browInnerL.x + browInnerR.x + g.x) / 3,
    y: (browInnerL.y + browInnerR.y + g.y) / 3,
    z: (browInnerL.z + browInnerR.z + g.z) / 3,
  };
  const upperLip = iso[LM.UPPER_LIP_TOP];

  const pose = computePoseFromMatrix(matrixData, landmarks, safeW, safeH);
  const tension = extractBlendshapesTension(blendshapeCategories);

  // True isotropic roll axis directly from iris centers (468/473) with inner-canthi fallback.
  // Immune to Y-up vs Y-down matrix sign ambiguity!
  const rollScreenRad = computeScreenRollRad(iso);
  const cosR = Math.cos(-rollScreenRad);
  const sinR = Math.sin(-rollScreenRad);
  const origin = iso[LM.NASION];

  // Rotate any isotropic point into head-leveled 2D frame (+Y down, eyes strictly horizontal)
  const levelPt = (p: Point3D) => {
    const dx = p.x - origin.x;
    const dy = p.y - origin.y;
    return {
      x: dx * cosR - dy * sinR,
      y: dx * sinR + dy * cosR,
      z: p.z - origin.z,
    };
  };

  // Face bounding box height ratio (still normalized [0..1] along Y)
  let minY = 1;
  let maxY = 0;
  for (let i = 0; i < Math.min(landmarks.length, 468); i += 1) {
    const y = landmarks[i].y;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const faceScale = round(Math.max(0.05, maxY - minY), 3);

  // Interpupillary distance optical checks (catches wide-angle close-ups even on cropped frames)
  const hasIris = iso.length > LM.IRIS_R && iso[LM.IRIS_L] !== undefined && iso[LM.IRIS_R] !== undefined;
  const irisL = hasIris
    ? iso[LM.IRIS_L]
    : { x: (exL.x + enL.x) * 0.5, y: (exL.y + enL.y) * 0.5, z: (exL.z + enL.z) * 0.5 };
  const irisR = hasIris
    ? iso[LM.IRIS_R]
    : { x: (exR.x + enR.x) * 0.5, y: (exR.y + enR.y) * 0.5, z: (exR.z + enR.z) * 0.5 };
  const ipdPx = dist2(irisL, irisR);
  const ipdRatio = round(clamp(ipdPx / safeW, 0, 1), 3);

  const zyLLev = levelPt(zyL);
  const zyRLev = levelPt(zyR);
  const zyWidthLev = Math.max(1e-4, Math.abs(zyRLev.x - zyLLev.x));
  const ipdToZyRatio = round(clamp(ipdPx / zyWidthLev, 0, 1.5), 3);

  const lensDistortionFlag =
    faceScale > 0.62
    || ipdRatio > 0.28
    || (Math.abs(pose.yawDeg) <= 15 && ipdToZyRatio > 0.56);

  let distanceWarning = '';
  if (lensDistortionFlag) {
    const reason = faceScale > 0.62
      ? `масштаб ${faceScale.toFixed(2)} > 0.62`
      : ipdRatio > 0.28
        ? `IPD/ширина кадра ${ipdRatio.toFixed(2)} > 0.28`
        : `перспектива IPD/Zy ${ipdToZyRatio.toFixed(2)} > 0.56`;
    distanceWarning = `Вы слишком близко (широкоугольное искажение линзы: ${reason}). Отодвиньтесь на 60–90 см — fWHR и нос искажены.`;
  } else if (faceScale < 0.28) {
    distanceWarning = 'Лицо далеко от камеры — подойдите ближе для точного захвата 3D-точек.';
  } else if (lightingScore < 48) {
    distanceWarning = 'Слабое освещение (<48%): повернитесь к источнику света для честной оценки кожи и глаз.';
  }

  // Facial Thirds along roll-leveled isotropic head axis
  // MediaPipe LM.TR (10) sits ~12–15% below true anatomical trichion (hairline),
  // so we apply a documented 1.15x upper-third estimate and flag trichionEstimated: true.
  const trLev = levelPt(tr);
  const gLev = levelPt(g);
  const snLev = levelPt(sn);
  const meLev = levelPt(me);
  const upperRaw = Math.max(1e-4, Math.abs(gLev.y - trLev.y));
  const TRICHION_CORRECTION = 1.15;
  const upper = upperRaw * TRICHION_CORRECTION;
  const middle = Math.max(1e-4, Math.abs(snLev.y - gLev.y));
  const lower = Math.max(1e-4, Math.abs(meLev.y - snLev.y));
  const totalH = Math.max(1e-4, upper + middle + lower);
  const upperPct = Math.round((upper / totalH) * 100);
  const middlePct = Math.round((middle / totalH) * 100);
  const lowerPct = Math.max(0, 100 - upperPct - middlePct);
  const lowerToMiddleRatio = round(clamp(lower / middle, 0.5, 1.8), 2);

  // Trig pose-corrected fWHR in roll-leveled isotropic space:
  // bizygomatic horizontal span / cos(yaw) divided by brow-ridge->upper-lip vertical span / cos(pitch)
  const cosYaw = Math.max(0.85, Math.cos((clamp(pose.yawDeg, -30, 30) * Math.PI) / 180));
  const cosPitch = Math.max(0.85, Math.cos((clamp(pose.pitchDeg, -30, 30) * Math.PI) / 180));
  const browLev = levelPt(browRidgeMid);
  const upperLipLev = levelPt(upperLip);
  const zyWidthProjected = zyWidthLev / cosYaw;
  const upperFaceHProjected = Math.max(1e-4, Math.abs(upperLipLev.y - browLev.y)) / cosPitch;
  const fwhr = round(clamp(zyWidthProjected / upperFaceHProjected, 1.0, 2.7), 2);

  // Canthal tilt directly in roll-leveled isotropic coordinates (zero matrix roll sign bugs!)
  const exLLev = levelPt(exL);
  const enLLev = levelPt(enL);
  const enRLev = levelPt(enR);
  const exRLev = levelPt(exR);
  const tiltLDeg = (Math.atan2(enLLev.y - exLLev.y, enLLev.x - exLLev.x) * 180) / Math.PI;
  const tiltRDeg = (Math.atan2(enRLev.y - exRLev.y, exRLev.x - enRLev.x) * 180) / Math.PI;
  const canthalTiltLeftDeg = round(clamp(tiltLDeg, -25, 25), 1);
  const canthalTiltRightDeg = round(clamp(tiltRDeg, -25, 25), 1);
  const canthalAsymmetryDeg = round(Math.abs(canthalTiltLeftDeg - canthalTiltRightDeg), 1);

  const squintDetected = tension.eyeSquint > 0.22;
  const pitchInvalid = Math.abs(pose.pitchDeg) > 6;
  const yawInvalid = Math.abs(pose.yawDeg) > 8;
  const canthalValid = !squintDetected && !pitchInvalid && !yawInvalid;
  const canthalInvalidReason = canthalValid
    ? ''
    : squintDetected
      ? `Кантус недействителен: прищур (${Math.round(tension.eyeSquint * 100)}%)`
      : `Кантус недействителен: наклон/поворот (pitch ${pose.pitchDeg}°, yaw ${pose.yawDeg}°)`;

  // Jaw to zygoma ratio (Go-Go / Zy-Zy) & cheek width ratio (de-bloat tracker) in isotropic 3D
  // Bounded wide-angle selfie perspective compensation: close lenses foreshorten the lower jaw slightly more
  const zyWidth3D = Math.max(1e-4, dist3(zyL, zyR));
  const goWidth = dist3(goL, goR);
  const ipdExcess = Math.max(0, ipdToZyRatio - 0.46);
  const scaleExcess = Math.max(0, faceScale - 0.46);
  const jawPerspectiveGain = clamp(1 + Math.max(ipdExcess * 0.22, scaleExcess * 0.16), 1.0, 1.06);
  const jawToZygomaRatio = round(clamp((goWidth / zyWidth3D) * jawPerspectiveGain, 0.55, 1.15), 3);
  const cheekWidth = dist3(bucL, bucR);
  const cheekWidthRatio = round(clamp(cheekWidth / zyWidth3D, 0.45, 0.98), 3);

  // Profile / semi-profile Gonial angle in true isotropic 3D (NO occluded side bug!)
  // When nose turns left (yaw < 0), viewer's RIGHT side (zyR/goR) faces the camera.
  // When nose turns right (yaw > 0), viewer's LEFT side (zyL/goL) faces the camera.
  let gonialAngleProfileDeg: number | null = null;
  if (angle === 'left' || pose.yawDeg <= -18) {
    const ang = angleDegAtVertex(zyR, goR, me);
    gonialAngleProfileDeg = ang !== null ? round(clamp(ang, 95, 155), 1) : null;
  } else if (angle === 'right' || pose.yawDeg >= 18) {
    const ang = angleDegAtVertex(zyL, goL, me);
    gonialAngleProfileDeg = ang !== null ? round(clamp(ang, 95, 155), 1) : null;
  } else {
    const leftAng = angleDegAtVertex(zyL, goL, me);
    const rightAng = angleDegAtVertex(zyR, goR, me);
    if (leftAng !== null && rightAng !== null) {
      gonialAngleProfileDeg = round(clamp((leftAng + rightAng) / 2, 95, 155), 1);
    } else if (leftAng !== null) {
      gonialAngleProfileDeg = round(clamp(leftAng, 95, 155), 1);
    } else if (rightAng !== null) {
      gonialAngleProfileDeg = round(clamp(rightAng, 95, 155), 1);
    }
  }

  // Distance-invariant face height in isotropic space
  const faceHeight = Math.max(1e-4, dist2(tr, me));

  // Signed pitch-compensated Chin projection ratio (MediaPipe negative Z = closer to camera!)
  // Removing pitch rotation around X stops tilting chin up/down from faking forward projection,
  // and keeping the sign ensures recessed chins score LOW instead of matching strong chins via Math.abs.
  const pitchRad = (clamp(pose.pitchDeg, -35, 35) * Math.PI) / 180;
  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);
  const dyPogSn = pog.y - sn.y;
  const dzPogSn = pog.z - sn.z;
  // Un-pitch around X in Y-down/Z-away space: z' = z*cosP + y*sinP (approx small-angle)
  const unpitchedDzPogSn = dzPogSn * cosP + dyPogSn * sinP;
  // Forward projection is positive when pog.z is closer to camera (more negative) than sn.z
  const forwardChinPx = sn.z - (sn.z + unpitchedDzPogSn);
  const chinProjRaw = Math.max(0, forwardChinPx) / faceHeight;
  const chinProjectionRatio = round(clamp(chinProjRaw * 4.5, 0.0, 1.5), 2);

  // Distance-invariant Midface Z relief (cheekbones relative to subnasale, as % of face height)
  const cheekZAvg = (iso[LM.CHEEK_HIGH_L].z + iso[LM.CHEEK_HIGH_R].z) * 0.5;
  const zDepthMidface = round((Math.max(0, cheekZAvg - sn.z) / faceHeight) * 100, 2);

  // Symmetry % in isotropic, roll-leveled, 3D inverse-yaw sagittal plane (floor lowered to 10%)
  // In Y-down/Z-away coords, turning nose right (+yaw) maps x' = x*cos - z*sin, z' = x*sin + z*cos.
  // Inverse is x = x'*cos(+yaw) + z'*sin(+yaw).
  const yawRad = (clamp(pose.yawDeg, -35, 35) * Math.PI) / 180;
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  const toSagittal = (p: Point3D) => {
    const lv = levelPt(p);
    const xUnyawed = lv.x * cosY + lv.z * sinY;
    return { x: xUnyawed, y: lv.y };
  };
  const pairs: Array<[number, number]> = [
    [LM.EX_L, LM.EX_R],
    [LM.EN_L, LM.EN_R],
    [LM.BROW_L, LM.BROW_R],
    [LM.CHEEK_HIGH_L, LM.CHEEK_HIGH_R],
    [LM.GO_L, LM.GO_R],
    [LM.MOUTH_L, LM.MOUTH_R],
  ];
  const xWeight = Math.abs(pose.yawDeg) > 10 ? 0.25 : 0.8;
  let diffSum = 0;
  for (const [li, ri] of pairs) {
    const pl = toSagittal(iso[li]);
    const pr = toSagittal(iso[ri]);
    const yDiff = Math.abs(pl.y - pr.y);
    const xDiff = Math.abs(Math.abs(pl.x) - Math.abs(pr.x)) * xWeight;
    diffSum += (yDiff + xDiff) / faceHeight;
  }
  const avgDiff = diffSum / pairs.length;
  const symmetryPct = round(clamp(100 - avgDiff * 290, 10, 99.5), 1);

  return {
    pose,
    facialThirds: {
      upperPct,
      middlePct,
      lowerPct,
      lowerToMiddleRatio,
      label: `${upperPct}% : ${middlePct}% : ${lowerPct}%`,
    },
    trichionEstimated: true,
    fwhr,
    canthalTiltLeftDeg,
    canthalTiltRightDeg,
    canthalAsymmetryDeg,
    canthalValid,
    canthalInvalidReason,
    squintDetected,
    lensDistortionFlag,
    frameWidth: Math.round(safeW),
    frameHeight: Math.round(safeH),
    aspectRatio,
    ipdRatio,
    ipdToZyRatio,
    jawToZygomaRatio,
    gonialAngleProfileDeg,
    chinProjectionRatio,
    symmetryPct,
    zDepthMidface,
    cheekWidthRatio,
    blendshapesTension: tension,
    lightingScore,
    brightnessRaw,
    contrastScore,
    faceScale,
    distanceWarning,
    ...(pixelMetrics ? pixelMetrics : {}),
    angle,
    landmarksCount: landmarks.length,
    capturedAt: new Date().toISOString(),
  };
}

/** Round landmarks to 4 decimals so IndexedDB snapshots stay compact (~10 KB). */
export function compactLandmarks(landmarks: readonly NormalizedLandmark[]): Array<[number, number, number]> {
  return landmarks.map((lm) => [
    Math.round(lm.x * 10000) / 10000,
    Math.round(lm.y * 10000) / 10000,
    Math.round(lm.z * 10000) / 10000,
  ]);
}

export function expandLandmarks(compact: ReadonlyArray<readonly [number, number, number]>): Point3D[] {
  return compact.map(([x, y, z]) => ({ x, y, z }));
}

async function createFaceLandmarker(
  runningMode: 'VIDEO' | 'IMAGE',
): Promise<{ landmarker: FaceLandmarker; connectors: OfficialFaceConnectors }> {
  const vision = await import('@mediapipe/tasks-vision');
  const filesetResolver = await vision.FilesetResolver.forVisionTasks(WASM_CDN_URL);

  const connectors: OfficialFaceConnectors = {
    tesselation: vision.FaceLandmarker.FACE_LANDMARKS_TESSELATION,
    leftEye: vision.FaceLandmarker.FACE_LANDMARKS_LEFT_EYE,
    rightEye: vision.FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE,
    leftIris: vision.FaceLandmarker.FACE_LANDMARKS_LEFT_IRIS,
    rightIris: vision.FaceLandmarker.FACE_LANDMARKS_RIGHT_IRIS,
    leftEyebrow: vision.FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW,
    rightEyebrow: vision.FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW,
    faceOval: vision.FaceLandmarker.FACE_LANDMARKS_FACE_OVAL,
    lips: vision.FaceLandmarker.FACE_LANDMARKS_LIPS,
  };

  let landmarker: FaceLandmarker;
  try {
    landmarker = await vision.FaceLandmarker.createFromOptions(filesetResolver, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode,
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.45,
      minFacePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    });
  } catch {
    // Graceful CPU fallback when WebGL delegate isn't available
    landmarker = await vision.FaceLandmarker.createFromOptions(filesetResolver, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL_URL,
        delegate: 'CPU',
      },
      runningMode,
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.45,
      minFacePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    });
  }

  return { landmarker, connectors };
}

export async function createVideoFaceLandmarker(): Promise<{
  landmarker: FaceLandmarker;
  connectors: OfficialFaceConnectors;
}> {
  return createFaceLandmarker('VIDEO');
}

/**
 * Fallback 3D detection on an uploaded static image blob (runs IMAGE mode and cleans up immediately).
 */
export async function detectStaticFace3D(
  blob: Blob,
  angle: ScanAngleMode,
): Promise<{ biometrics3D: Biometrics3D; landmarks: Array<[number, number, number]> } | null> {
  const objectUrl = URL.createObjectURL(blob);
  let landmarker: FaceLandmarker | null = null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = objectUrl;
    });

    const srcW = Math.max(1, img.naturalWidth || img.width);
    const srcH = Math.max(1, img.naturalHeight || img.height);
    const sampleSize = fitSampleDimensions(srcW, srcH, 256);

    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = sampleSize.width;
    sampleCanvas.height = sampleSize.height;
    const sctx = sampleCanvas.getContext('2d');
    let lightingScore = 70;
    let brightnessRaw = 128;
    let contrastScore = 50;
    if (sctx) {
      sctx.drawImage(img, 0, 0, sampleSize.width, sampleSize.height);
      const light = computeFrameLighting(sctx, sampleSize.width, sampleSize.height);
      lightingScore = light.lightingScore;
      brightnessRaw = light.brightnessRaw;
      contrastScore = light.contrastScore;
    }

    const loaded = await createFaceLandmarker('IMAGE');
    landmarker = loaded.landmarker;
    const result = landmarker.detect(img);
    const face = result.faceLandmarks?.[0];
    if (!face || face.length < 468) return null;

    const pixelMetrics = sctx
      ? computePixelSkinAndOrbitalMetrics(sctx, sampleSize.width, sampleSize.height, face, srcW, srcH)
      : null;

    const matrix = result.facialTransformationMatrixes?.[0]?.data;
    const categories = result.faceBlendshapes?.[0]?.categories;
    const biometrics3D = computeBiometrics3D(
      face,
      matrix,
      categories,
      lightingScore,
      contrastScore,
      angle,
      brightnessRaw,
      pixelMetrics,
      srcW,
      srcH,
    );
    return {
      biometrics3D,
      landmarks: compactLandmarks(face),
    };
  } catch {
    return null;
  } finally {
    landmarker?.close();
    URL.revokeObjectURL(objectUrl);
  }
}

/** Format compact summary of 3D metrics for prompt / markdown export */
export function formatBiometrics3DSummary(b: Biometrics3D): string {
  const canthalText = b.canthalValid === false
    ? `Кантус НЕДЕЙСТВИТЕЛЕН (${b.canthalInvalidReason || 'прищур/наклон'})`
    : `Кантус L ${b.canthalTiltLeftDeg > 0 ? '+' : ''}${b.canthalTiltLeftDeg}° / R ${b.canthalTiltRightDeg > 0 ? '+' : ''}${b.canthalTiltRightDeg}° (Δ${b.canthalAsymmetryDeg}°)`;
  const parts = [
    `Yaw ${b.pose.yawDeg}° / Pitch ${b.pose.pitchDeg}° / Roll ${b.pose.rollDeg}°`,
    `Трети ${b.facialThirds.label}`,
    `FWHR ${b.fwhr}${b.lensDistortionFlag ? ' (искаж. >0.62)' : ''}`,
    canthalText,
    `Go/Zy ${b.jawToZygomaRatio}`,
    `Щёки/Zy ${b.cheekWidthRatio}`,
    `Симметрия ${b.symmetryPct}%`,
    `Свет ${b.lightingScore}%`,
  ];
  if (b.dermalPixelScore !== undefined) {
    parts.push(`Кожа(px) ${b.dermalPixelScore}/10 (${b.dermalIssuesRu || '—'})`);
  }
  if (b.orbitalPixelScore !== undefined) {
    parts.push(`Орбиты(px) ${b.orbitalPixelScore}/10 (${b.orbitalIssuesRu || '—'})`);
  }
  if (b.gonialAngleProfileDeg !== null) {
    parts.push(`Гониальный угол ~${b.gonialAngleProfileDeg}°`);
  }
  return parts.join(' · ');
}
