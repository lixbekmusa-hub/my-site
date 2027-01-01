import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  FlipHorizontal2,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import {
  HUD_CONTOURS,
  LM,
  LandmarksOneEuroFilter,
  computeBiometrics3D,
  computeFrameLighting,
  computePixelSkinAndOrbitalMetrics,
  computeProjectionTransform,
  createVideoFaceLandmarker,
  detectStaticFace3D,
  expandLandmarks,
  fitSampleDimensions,
  projectLandmarkToCanvas,
  type Biometrics3D,
  type FaceConnection,
  type OfficialFaceConnectors,
  type PixelSkinAndOrbitalMetrics,
  type Point3D,
  type ProjectionTransform,
} from '../../services/faceBiometrics3D';
import {
  HYPRGROMIA_TIERS,
  HyprgromiaSmoother,
  computeHyprgromiaMetrics,
  getTierCssCropStyle,
  sliceHyprgromiaChart,
  type HyprgromiaCropMap,
  type HyprgromiaMatchResult,
  type HyprgromiaTierId,
  type HyprgromiaTierMeta,
} from '../../services/hyprgromiaEngine';
import type { FacePhotoRecord } from './healthPhotoDb';

export type HyprgromiaLayerMode = 'all' | 'mesh' | 'proportions' | 'tier';
type HyprgromiaSourceMode = 'camera' | 'photo';

interface HyprgromiaModalProps {
  open: boolean;
  onClose: () => void;
  latestFrontPhoto: FacePhotoRecord | null;
}

interface SnapshotData {
  dataUrl: string;
  result: HyprgromiaMatchResult;
  capturedAtLabel: string;
  sourceLabel: string;
}

const LAYER_OPTIONS: ReadonlyArray<{ id: HyprgromiaLayerMode; label: string }> = [
  { id: 'all', label: 'Всё' },
  { id: 'mesh', label: 'Каркас' },
  { id: 'proportions', label: 'Пропорции' },
  { id: 'tier', label: 'Только типаж' },
];

const STATIC_FALLBACK_CONNECTORS: OfficialFaceConnectors = {
  tesselation: [],
  leftEye: [],
  rightEye: [],
  leftIris: [],
  rightIris: [],
  leftEyebrow: [],
  rightEyebrow: [],
  faceOval: [],
  lips: [],
};

function drawHudTag(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  align: 'left' | 'right' | 'center' = 'left',
  viewW = 1280,
  viewH = 720,
) {
  ctx.save();
  ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  const metrics = ctx.measureText(text);
  const padX = 6;
  const boxW = metrics.width + padX * 2;
  const boxH = 18;
  let left = align === 'right' ? x - boxW : align === 'center' ? x - boxW / 2 : x;
  let top = y - boxH / 2;
  left = Math.max(8, Math.min(viewW - boxW - 8, left));
  top = Math.max(8, Math.min(viewH - boxH - 8, top));

  ctx.fillStyle = 'rgba(7, 11, 15, 0.82)';
  ctx.strokeStyle = color.replace(/rgba?\(([^,]+,[^,]+,[^,]+)(?:,[^)]+)?\)/, 'rgba($1, 0.45)');
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(left, top, boxW, boxH, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + padX, top + boxH / 2 + 0.5);
  ctx.restore();
}

function strokeConnections(
  ctx: CanvasRenderingContext2D,
  screenPts: ReadonlyArray<{ x: number; y: number }>,
  connections: readonly FaceConnection[],
  strokeStyle: string,
  lineWidth: number,
) {
  if (connections.length === 0) return;
  ctx.beginPath();
  for (let i = 0; i < connections.length; i += 1) {
    const conn = connections[i];
    const a = screenPts[conn.start];
    const b = screenPts[conn.end];
    if (!a || !b) continue;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function strokeDepthTesselation(
  ctx: CanvasRenderingContext2D,
  pts: readonly Point3D[],
  screenPts: ReadonlyArray<{ x: number; y: number }>,
  connections: readonly FaceConnection[],
  poseOk: boolean,
) {
  if (connections.length === 0) return;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < Math.min(pts.length, 468); i += 1) {
    const z = pts[i].z;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const spanZ = Math.max(0.01, maxZ - minZ);

  const farPath = new Path2D();
  const midPath = new Path2D();
  const nearPath = new Path2D();

  for (let i = 0; i < connections.length; i += 1) {
    const c = connections[i];
    const a = screenPts[c.start];
    const b = screenPts[c.end];
    const pa = pts[c.start];
    const pb = pts[c.end];
    if (!a || !b || !pa || !pb) continue;
    const normDepth = 1 - ((pa.z + pb.z) * 0.5 - minZ) / spanZ;
    const target = normDepth > 0.62 ? nearPath : normDepth > 0.34 ? midPath : farPath;
    target.moveTo(a.x, a.y);
    target.lineTo(b.x, b.y);
  }

  ctx.lineWidth = 0.7;
  ctx.strokeStyle = poseOk ? 'rgba(20, 184, 166, 0.11)' : 'rgba(245, 158, 11, 0.08)';
  ctx.stroke(farPath);
  ctx.strokeStyle = poseOk ? 'rgba(45, 212, 191, 0.18)' : 'rgba(251, 191, 36, 0.14)';
  ctx.stroke(midPath);
  ctx.strokeStyle = poseOk ? 'rgba(110, 231, 183, 0.28)' : 'rgba(254, 240, 138, 0.22)';
  ctx.stroke(nearPath);
}

function strokeChain(
  ctx: CanvasRenderingContext2D,
  screenPts: ReadonlyArray<{ x: number; y: number }>,
  indices: readonly number[],
  strokeStyle: string,
  lineWidth: number,
  close = false,
) {
  if (indices.length < 2) return;
  ctx.beginPath();
  for (let i = 0; i < indices.length; i += 1) {
    const p = screenPts[indices[i]];
    if (!p) continue;
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  if (close) ctx.closePath();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function drawHyprgromiaOverlay(params: {
  ctx: CanvasRenderingContext2D;
  pts: readonly Point3D[];
  screenPts: ReadonlyArray<{ x: number; y: number }>;
  connectors: OfficialFaceConnectors;
  match: HyprgromiaMatchResult;
  layer: HyprgromiaLayerMode;
  viewW: number;
  viewH: number;
}) {
  const { ctx, pts, screenPts, connectors, match, layer, viewW, viewH } = params;
  const m = match.metrics;
  const primary = m.poseOk ? 'rgba(52, 211, 153, 0.92)' : 'rgba(251, 191, 36, 0.88)';
  const cyan = 'rgba(56, 189, 248, 0.9)';
  const softOval = m.poseOk ? 'rgba(45, 212, 191, 0.5)' : 'rgba(251, 191, 36, 0.42)';

  const showMesh = layer === 'all' || layer === 'mesh';
  const showProps = layer === 'all' || layer === 'proportions';

  // Minimal frame for "Только типаж"
  if (layer === 'tier') {
    strokeChain(ctx, screenPts, HUD_CONTOURS.faceOval, 'rgba(52, 211, 153, 0.35)', 1.25, true);
    strokeChain(ctx, screenPts, HUD_CONTOURS.jawlineLowerLeft, 'rgba(52, 211, 153, 0.55)', 1.6);
    strokeChain(ctx, screenPts, HUD_CONTOURS.jawlineLowerRight, 'rgba(52, 211, 153, 0.55)', 1.6);
    return;
  }

  // 1. Full 3D contour wireframe
  if (showMesh) {
    strokeDepthTesselation(ctx, pts, screenPts, connectors.tesselation, m.poseOk);
    if (connectors.faceOval.length > 0) {
      strokeConnections(ctx, screenPts, connectors.faceOval, softOval, 1.45);
    } else {
      strokeChain(ctx, screenPts, HUD_CONTOURS.faceOval, softOval, 1.45, true);
    }
    strokeChain(ctx, screenPts, HUD_CONTOURS.cheekLeft, 'rgba(45, 212, 191, 0.6)', 1.35);
    strokeChain(ctx, screenPts, HUD_CONTOURS.cheekRight, 'rgba(45, 212, 191, 0.6)', 1.35);
    if (connectors.leftEyebrow.length > 0) {
      strokeConnections(ctx, screenPts, connectors.leftEyebrow, 'rgba(110, 231, 183, 0.6)', 1.4);
      strokeConnections(ctx, screenPts, connectors.rightEyebrow, 'rgba(110, 231, 183, 0.6)', 1.4);
    } else {
      strokeChain(ctx, screenPts, HUD_CONTOURS.leftBrow, 'rgba(110, 231, 183, 0.6)', 1.4);
      strokeChain(ctx, screenPts, HUD_CONTOURS.rightBrow, 'rgba(110, 231, 183, 0.6)', 1.4);
    }
    if (connectors.leftEye.length > 0) {
      strokeConnections(ctx, screenPts, connectors.leftEye, cyan, 1.4);
      strokeConnections(ctx, screenPts, connectors.rightEye, cyan, 1.4);
      strokeConnections(ctx, screenPts, connectors.leftIris, 'rgba(125, 211, 252, 0.9)', 1.15);
      strokeConnections(ctx, screenPts, connectors.rightIris, 'rgba(125, 211, 252, 0.9)', 1.15);
    } else {
      strokeChain(ctx, screenPts, HUD_CONTOURS.leftEye, cyan, 1.4);
      strokeChain(ctx, screenPts, HUD_CONTOURS.rightEye, cyan, 1.4);
    }
    if (connectors.lips.length > 0) {
      strokeConnections(ctx, screenPts, connectors.lips, 'rgba(251, 113, 133, 0.55)', 1.2);
    } else {
      strokeChain(ctx, screenPts, HUD_CONTOURS.lipsOuter, 'rgba(251, 113, 133, 0.55)', 1.2, true);
    }
    strokeChain(ctx, screenPts, HUD_CONTOURS.noseBridge, 'rgba(254, 240, 138, 0.62)', 1.2);
    strokeChain(ctx, screenPts, HUD_CONTOURS.noseBase, 'rgba(254, 240, 138, 0.45)', 1.1);
  }

  // Highlighted jawline always visible in Mesh or Proportions
  strokeChain(ctx, screenPts, HUD_CONTOURS.jawlineLowerLeft, primary, 2.3);
  strokeChain(ctx, screenPts, HUD_CONTOURS.jawlineLowerRight, primary, 2.3);

  if (!showProps) return;

  const tr = screenPts[LM.TR];
  const g = screenPts[LM.NASION];
  const sn = screenPts[LM.SN];
  const me = screenPts[LM.ME];
  const pog = screenPts[LM.POG];
  const zyL = screenPts[LM.ZY_L];
  const zyR = screenPts[LM.ZY_R];
  const goL = screenPts[LM.GO_L];
  const goR = screenPts[LM.GO_R];
  const exL = screenPts[LM.EX_L];
  const enL = screenPts[LM.EN_L];
  const enR = screenPts[LM.EN_R];
  const exR = screenPts[LM.EX_R];
  const browInnerL = screenPts[LM.BROW_INNER_L] ?? screenPts[LM.BROW_L];
  const browInnerR = screenPts[LM.BROW_INNER_R] ?? screenPts[LM.BROW_R];
  const gCenter = screenPts[LM.G];
  const browMid = {
    x: (browInnerL.x + browInnerR.x + gCenter.x) / 3,
    y: (browInnerL.y + browInnerR.y + gCenter.y) / 3,
  };
  const upperLip = screenPts[LM.UPPER_LIP_TOP];

  const faceLeftX = Math.min(zyL.x, zyR.x);
  const faceRightX = Math.max(zyL.x, zyR.x);
  const faceSpanW = Math.max(40, faceRightX - faceLeftX);
  const outerPad = Math.max(18, faceSpanW * 0.14);

  // 2. Central symmetry axis + label strictly above hairline
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(254, 240, 138, 0.6)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(tr.x, tr.y - 16);
  ctx.lineTo(me.x, me.y + 10);
  ctx.stroke();
  ctx.restore();
  drawHudTag(ctx, `Симметрия: ${m.symmetryPct.toFixed(1)}%`, tr.x, tr.y - 26, '#FDE047', 'center', viewW, viewH);

  // 3. Facial thirds horizontal markers + Russian readout positioned cleanly to the RIGHT of the face
  const lineRightX = Math.min(viewW - 14, faceRightX + outerPad);
  const lineLeftX = Math.max(14, faceLeftX - outerPad * 0.55);
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.48)';
  ctx.lineWidth = 1;
  for (const pt of [tr, g, sn, me]) {
    ctx.beginPath();
    ctx.moveTo(lineLeftX, pt.y);
    ctx.lineTo(lineRightX, pt.y);
    ctx.stroke();
  }
  ctx.restore();

  // Right-side vertical bracket showing thirds %
  const bracketX = lineRightX + 4;
  if (bracketX < viewW - 115) {
    drawHudTag(ctx, `Верх: ${m.thirdsUpperPct}%`, bracketX, (tr.y + g.y) / 2, '#6EE7B7', 'left', viewW, viewH);
    drawHudTag(ctx, `Ср.: ${m.thirdsMiddlePct}%`, bracketX, (g.y + sn.y) / 2, '#6EE7B7', 'left', viewW, viewH);
    drawHudTag(ctx, `Низ: ${m.thirdsLowerPct}%`, bracketX, (sn.y + me.y) / 2, '#6EE7B7', 'left', viewW, viewH);
    drawHudTag(
      ctx,
      `Трети: ${m.thirdsUpperPct}% / ${m.thirdsMiddlePct}% / ${m.thirdsLowerPct}%`,
      bracketX,
      me.y + 18,
      '#34D399',
      'left',
      viewW,
      viewH,
    );
  } else {
    drawHudTag(
      ctx,
      `Трети: ${m.thirdsUpperPct}% / ${m.thirdsMiddlePct}% / ${m.thirdsLowerPct}%`,
      faceRightX,
      me.y + 20,
      '#34D399',
      'right',
      viewW,
      viewH,
    );
  }

  // 4. fWHR bounding box (Zy–Zy width × Brow–UpperLip height)
  const boxTop = Math.min(browMid.y, zyL.y, zyR.y) - 6;
  const boxBottom = upperLip.y;
  ctx.save();
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(faceLeftX, boxTop, faceSpanW, Math.max(12, boxBottom - boxTop));
  ctx.restore();
  drawHudTag(
    ctx,
    `fWHR: ${m.fwhr.toFixed(2)}`,
    faceLeftX - outerPad * 0.55,
    (boxTop + boxBottom) / 2,
    '#FBBF24',
    'right',
    viewW,
    viewH,
  );

  // 5. Eye tilt (Canthal) & intercanthal eye spacing vectors
  ctx.save();
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(exL.x, exL.y);
  ctx.lineTo(enL.x, enL.y);
  ctx.moveTo(enR.x, enR.y);
  ctx.lineTo(exR.x, exR.y);
  ctx.stroke();

  // Intercanthal segment
  ctx.setLineDash([2, 2]);
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(enL.x, enL.y);
  ctx.lineTo(enR.x, enR.y);
  ctx.stroke();
  ctx.restore();

  const eyeRowY = (Math.min(exL.y, exR.y) + Math.min(enL.y, enR.y)) / 2;
  const sign = m.canthalTiltDeg > 0 ? '+' : '';
  drawHudTag(
    ctx,
    m.canthalValid
      ? `Наклон глаз: ${sign}${m.canthalTiltDeg.toFixed(1)}° · ${m.canthalLabelRu}`
      : 'Кантус недействителен: прищур/наклон',
    faceLeftX - outerPad * 0.55,
    eyeRowY - 26,
    m.canthalValid ? '#38BDF8' : '#FBBF24',
    'right',
    viewW,
    viewH,
  );
  drawHudTag(
    ctx,
    `Посадка глаз: ${m.eyeSpacingRatio.toFixed(2)}× · ${m.eyeSpacingLabelRu}`,
    faceLeftX - outerPad * 0.55,
    eyeRowY + 26,
    '#7DD3FC',
    'right',
    viewW,
    viewH,
  );

  // 6. Jawline, Gonion width & chin geometry callouts (strictly outside chin/jaw)
  const jawLeftPt = goL.x < goR.x ? goL : goR;
  const jawRightPt = goL.x < goR.x ? goR : goL;
  ctx.save();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.78)';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(jawLeftPt.x, jawLeftPt.y);
  ctx.lineTo(jawRightPt.x, jawRightPt.y);
  ctx.stroke();
  ctx.restore();

  for (const pt of [zyL, zyR, goL, goR, pog, me]) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = primary;
    ctx.fill();
  }

  drawHudTag(
    ctx,
    `Угол челюсти: ${m.gonialAngleDeg !== null ? `${m.gonialAngleDeg.toFixed(0)}°` : '—'}`,
    jawLeftPt.x - 16,
    jawLeftPt.y + 8,
    '#34D399',
    'right',
    viewW,
    viewH,
  );
  drawHudTag(
    ctx,
    `Ширина челюсти: ${(m.jawToZygomaRatio * 100).toFixed(0)}% от скул`,
    jawLeftPt.x - 16,
    jawLeftPt.y + 30,
    '#6EE7B7',
    'right',
    viewW,
    viewH,
  );
  drawHudTag(
    ctx,
    `Баланс подбородка: ${m.chinBalancePct}%`,
    me.x,
    me.y + 30,
    '#34D399',
    'center',
    viewW,
    viewH,
  );
}

function ArchetypeThumb({
  tier,
  crops,
  className = '',
}: {
  tier: HyprgromiaTierMeta;
  crops: HyprgromiaCropMap | null;
  className?: string;
}) {
  const src = crops?.[tier.id];
  if (src) {
    return (
      <img
        src={src}
        alt={`${tier.code} — ${tier.labelRu}`}
        referrerPolicy="no-referrer"
        className={`object-cover bg-[#0b1015] ${className}`}
      />
    );
  }
  return (
    <div
      role="img"
      aria-label={`${tier.code} — ${tier.labelRu}`}
      style={getTierCssCropStyle(tier)}
      className={`bg-[#0b1015] ${className}`}
    />
  );
}

export function HyprgromiaModal({
  open,
  onClose,
  latestFrontPhoto,
}: HyprgromiaModalProps) {
  const [sourceMode, setSourceMode] = useState<HyprgromiaSourceMode>('camera');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [layer, setLayer] = useState<HyprgromiaLayerMode>('all');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [crops, setCrops] = useState<HyprgromiaCropMap | null>(null);
  const [matchResult, setMatchResult] = useState<HyprgromiaMatchResult | null>(null);
  const [pinnedTierId, setPinnedTierId] = useState<HyprgromiaTierId | null>(null);
  const [snapshot, setSnapshot] = useState<SnapshotData | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [customPhotoBlob, setCustomPhotoBlob] = useState<Blob | null>(null);
  const [photoStatus, setPhotoStatus] = useState<'idle' | 'analyzing' | 'ready' | 'empty' | 'error'>('idle');
  const [photoError, setPhotoError] = useState('');

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const photoImgRef = useRef<HTMLImageElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const connectorsRef = useRef<OfficialFaceConnectors | null>(null);
  const rafRef = useRef<number | null>(null);
  const vfcRef = useRef<number | null>(null);
  const lastDetectTsRef = useRef(0);
  const lastUiPushTsRef = useRef(0);
  const lightingCacheRef = useRef({ lightingScore: 72, brightnessRaw: 128, contrastScore: 52, ts: 0 });
  const pixelCacheRef = useRef<{ metrics: PixelSkinAndOrbitalMetrics | null; ts: number }>({ metrics: null, ts: 0 });
  const viewportSizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 1, h: 1, dpr: 1 });
  const landmarkFilterRef = useRef<LandmarksOneEuroFilter>(new LandmarksOneEuroFilter(1.6, 0.08, 1.0));
  const smootherRef = useRef<HyprgromiaSmoother>(new HyprgromiaSmoother());
  const layerRef = useRef<HyprgromiaLayerMode>(layer);
  const facingRef = useRef(facingMode);
  const latestMatchRef = useRef<HyprgromiaMatchResult | null>(null);
  const staticDataRef = useRef<{ pts: Point3D[]; match: HyprgromiaMatchResult } | null>(null);

  useEffect(() => {
    layerRef.current = layer;
    facingRef.current = facingMode;
  }, [layer, facingMode]);

  // Pre-slice the single 3×3 chart into 7 clean portraits
  useEffect(() => {
    if (!open) return;
    let active = true;
    void sliceHyprgromiaChart().then((map) => {
      if (active && map) setCrops(map);
    });
    return () => {
      active = false;
    };
  }, [open]);

  // Manage Escape key close
  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (snapshot) setSnapshot(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, snapshot]);

  // Stop webcam + RAF + MediaPipe immediately
  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const vid = videoRef.current;
    if (vfcRef.current !== null && vid?.cancelVideoFrameCallback) {
      vid.cancelVideoFrameCallback(vfcRef.current);
      vfcRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (vid) {
      vid.srcObject = null;
    }
    if (landmarkerRef.current) {
      landmarkerRef.current.close();
      landmarkerRef.current = null;
    }
    connectorsRef.current = null;
    landmarkFilterRef.current.reset();
  }, []);

  // Reset state when modal opens/closes
  useEffect(() => {
    if (!open) {
      stopCamera();
      setSnapshot(null);
      setPinnedTierId(null);
      setCustomPhotoBlob(null);
      staticDataRef.current = null;
      latestMatchRef.current = null;
      setMatchResult(null);
      smootherRef.current.reset();
      return;
    }
    setSourceMode('camera');
    setSnapshot(null);
    setErrorMsg('');
    setPhotoError('');
    smootherRef.current.reset();
  }, [open, stopCamera]);

  // Sync canvas buffer size to viewport container * DPR
  useEffect(() => {
    if (!open) return;
    const container = viewportRef.current;
    const canvas = overlayRef.current;
    if (!container || !canvas) return;

    const sync = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      viewportSizeRef.current = { w, h, dpr };
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(container);
    window.addEventListener('orientationchange', sync);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', sync);
    };
  }, [open, sourceMode]);

  // Live camera + MediaPipe 478-point loop
  useEffect(() => {
    if (!open || sourceMode !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;
    setStatus('loading');
    setErrorMsg('');
    lastDetectTsRef.current = 0;
    lastUiPushTsRef.current = 0;
    smootherRef.current.reset();

    const init = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Камера недоступна в этом браузере. Проверьте последнее фото «Фас».');
      }

      const [stream, loaded] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        }),
        createVideoFaceLandmarker(),
      ]);

      if (cancelled) {
        for (const t of stream.getTracks()) t.stop();
        loaded.landmarker.close();
        return;
      }

      streamRef.current = stream;
      landmarkerRef.current = loaded.landmarker;
      connectorsRef.current = loaded.connectors;

      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      if (cancelled) return;
      setStatus('ready');

      const sampleCanvas = sampleCanvasRef.current ?? document.createElement('canvas');
      sampleCanvas.width = 256;
      sampleCanvas.height = 256;
      sampleCanvasRef.current = sampleCanvas;

      const loopFrame = (nowMs: number) => {
        if (cancelled) return;
        const vid = videoRef.current;
        const canvas = overlayRef.current;
        const lm = landmarkerRef.current;
        const connectors = connectorsRef.current;

        if (vid && canvas && lm && connectors && vid.readyState >= 2 && vid.videoWidth > 0 && vid.videoHeight > 0) {
          const ctx = canvas.getContext('2d');
          const { w: viewW, h: viewH, dpr } = viewportSizeRef.current;
          if (ctx && viewW > 1 && viewH > 1) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, viewW, viewH);

            const detectTs = Math.max(lastDetectTsRef.current + 0.1, nowMs || performance.now());
            lastDetectTsRef.current = detectTs;

            const sampleSize = fitSampleDimensions(vid.videoWidth, vid.videoHeight, 256);
            if (sampleCanvas.width !== sampleSize.width || sampleCanvas.height !== sampleSize.height) {
              sampleCanvas.width = sampleSize.width;
              sampleCanvas.height = sampleSize.height;
            }
            const needSample = detectTs - lightingCacheRef.current.ts > 600;
            const sctx = needSample ? sampleCanvas.getContext('2d', { willReadFrequently: true }) : null;
            if (sctx) {
              sctx.drawImage(vid, 0, 0, sampleSize.width, sampleSize.height);
              lightingCacheRef.current = { ...computeFrameLighting(sctx, sampleSize.width, sampleSize.height), ts: detectTs };
            }

            const result = lm.detectForVideo(vid, detectTs);
            const rawFace = result.faceLandmarks?.[0];

            if (rawFace && rawFace.length >= 468) {
              const smoothed = landmarkFilterRef.current.filter(rawFace, detectTs);
              if (sctx) {
                pixelCacheRef.current = {
                  metrics: computePixelSkinAndOrbitalMetrics(
                    sctx,
                    sampleSize.width,
                    sampleSize.height,
                    smoothed,
                    vid.videoWidth,
                    vid.videoHeight,
                  ),
                  ts: detectTs,
                };
              }
              const isMirrored = facingRef.current === 'user';
              const tx: ProjectionTransform = computeProjectionTransform({
                videoW: vid.videoWidth,
                videoH: vid.videoHeight,
                viewW,
                viewH,
                isMirrored,
                fit: 'cover',
              });
              const screenPts = smoothed.map((pt) => projectLandmarkToCanvas(pt, tx));

              const matrix = result.facialTransformationMatrixes?.[0]?.data;
              const cats = result.faceBlendshapes?.[0]?.categories;
              const bio = computeBiometrics3D(
                smoothed,
                matrix,
                cats,
                lightingCacheRef.current.lightingScore,
                lightingCacheRef.current.contrastScore,
                'front',
                lightingCacheRef.current.brightnessRaw,
                pixelCacheRef.current.metrics,
                vid.videoWidth,
                vid.videoHeight,
              );
              if (isMirrored) {
                bio.pose.yawDeg = -bio.pose.yawDeg;
                bio.pose.rollDeg = -bio.pose.rollDeg;
              }

              const rawMetrics = computeHyprgromiaMetrics(smoothed, bio, vid.videoWidth, vid.videoHeight);
              const match = smootherRef.current.update(rawMetrics, detectTs);
              latestMatchRef.current = match;

              drawHyprgromiaOverlay({
                ctx,
                pts: smoothed,
                screenPts,
                connectors,
                match,
                layer: layerRef.current,
                viewW,
                viewH,
              });

              // Throttle React state updates to ~10 Hz so numbers read smoothly without lag
              if (detectTs - lastUiPushTsRef.current >= 100) {
                lastUiPushTsRef.current = detectTs;
                setMatchResult(match);
              }
            } else {
              // Soft guide ellipse when no face is in view
              ctx.save();
              ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
              ctx.lineWidth = 1.5;
              ctx.setLineDash([7, 6]);
              ctx.beginPath();
              ctx.ellipse(viewW / 2, viewH / 2 + 12, Math.min(viewW, viewH) * 0.24, Math.min(viewW, viewH) * 0.32, 0, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }
          }
        }

        if (vid?.requestVideoFrameCallback) {
          vfcRef.current = vid.requestVideoFrameCallback((t) => loopFrame(t));
        } else {
          rafRef.current = requestAnimationFrame(loopFrame);
        }
      };

      if (video.requestVideoFrameCallback) {
        vfcRef.current = video.requestVideoFrameCallback((t) => loopFrame(t));
      } else {
        rafRef.current = requestAnimationFrame(loopFrame);
      }
    };

    init().catch((err: unknown) => {
      if (cancelled) return;
      const msg = err instanceof Error ? err.message : 'Не удалось запустить веб-камеру.';
      setErrorMsg(msg);
      setStatus('error');
    });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, sourceMode, facingMode, stopCamera]);

  // Draw static overlay over saved/uploaded front photo
  const redrawStaticOverlay = useCallback(() => {
    const img = photoImgRef.current;
    const canvas = overlayRef.current;
    const data = staticDataRef.current;
    if (!img || !canvas || !data || img.naturalWidth === 0 || img.naturalHeight === 0) return;
    const { w: viewW, h: viewH, dpr } = viewportSizeRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx || viewW <= 1 || viewH <= 1) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);

    const tx = computeProjectionTransform({
      videoW: img.naturalWidth,
      videoH: img.naturalHeight,
      viewW,
      viewH,
      isMirrored: false,
      fit: 'contain',
    });
    const screenPts = data.pts.map((pt) => projectLandmarkToCanvas(pt, tx));
    drawHyprgromiaOverlay({
      ctx,
      pts: data.pts,
      screenPts,
      connectors: STATIC_FALLBACK_CONNECTORS,
      match: data.match,
      layer,
      viewW,
      viewH,
    });
  }, [layer]);

  // Analyze saved/custom front photo when switching to photo mode
  const activePhotoBlob = customPhotoBlob ?? latestFrontPhoto?.blob ?? null;

  useEffect(() => {
    if (!open || sourceMode !== 'photo') return;
    if (!activePhotoBlob) {
      setPhotoStatus('empty');
      setPhotoUrl('');
      staticDataRef.current = null;
      return;
    }

    const url = URL.createObjectURL(activePhotoBlob);
    setPhotoUrl(url);
    let cancelled = false;
    setPhotoStatus('analyzing');
    setPhotoError('');

    const run = async () => {
      try {
        let pts: Point3D[] | null = null;
        let bio: Biometrics3D | null = null;

        if (!customPhotoBlob && latestFrontPhoto?.landmarks && latestFrontPhoto.landmarks.length >= 468 && latestFrontPhoto.biometrics3D) {
          pts = expandLandmarks(latestFrontPhoto.landmarks);
          bio = latestFrontPhoto.biometrics3D;
        } else {
          const detected = await detectStaticFace3D(activePhotoBlob, 'front');
          if (!detected) {
            throw new Error('Лицо не распознано на снимке. Попробуйте более чёткое фото «Фас».');
          }
          pts = expandLandmarks(detected.landmarks);
          bio = detected.biometrics3D;
        }

        if (cancelled) return;
        const raw = computeHyprgromiaMetrics(pts, bio, bio.frameWidth, bio.frameHeight);
        const match = smootherRef.current.evaluateStatic(raw);
        staticDataRef.current = { pts, match };
        latestMatchRef.current = match;
        setMatchResult(match);
        setPhotoStatus('ready');
        window.setTimeout(redrawStaticOverlay, 60);
      } catch (err: unknown) {
        if (cancelled) return;
        setPhotoError(err instanceof Error ? err.message : 'Ошибка анализа фото.');
        setPhotoStatus('error');
      }
    };

    void run();

    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [open, sourceMode, activePhotoBlob, customPhotoBlob, latestFrontPhoto, redrawStaticOverlay]);

  useEffect(() => {
    if (sourceMode === 'photo' && photoStatus === 'ready') {
      redrawStaticOverlay();
    }
  }, [sourceMode, photoStatus, layer, redrawStaticOverlay]);

  const handleCaptureSnapshot = useCallback(() => {
    const activeMatch = latestMatchRef.current ?? matchResult;
    const overlay = overlayRef.current;
    if (!activeMatch || !overlay) return;

    const { w: viewW, h: viewH } = viewportSizeRef.current;
    const out = document.createElement('canvas');
    out.width = Math.max(640, Math.round(viewW));
    out.height = Math.max(420, Math.round(viewH));
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#070b0f';
    ctx.fillRect(0, 0, out.width, out.height);

    if (sourceMode === 'camera' && videoRef.current && videoRef.current.videoWidth > 0) {
      const vid = videoRef.current;
      const isMirrored = facingRef.current === 'user';
      const tx = computeProjectionTransform({
        videoW: vid.videoWidth,
        videoH: vid.videoHeight,
        viewW: out.width,
        viewH: out.height,
        isMirrored,
        fit: 'cover',
      });
      ctx.save();
      if (isMirrored) {
        ctx.translate(out.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(vid, isMirrored ? out.width - tx.offsetX - tx.drawnW : tx.offsetX, tx.offsetY, tx.drawnW, tx.drawnH);
      ctx.restore();
    } else if (sourceMode === 'photo' && photoImgRef.current && photoImgRef.current.naturalWidth > 0) {
      const img = photoImgRef.current;
      const tx = computeProjectionTransform({
        videoW: img.naturalWidth,
        videoH: img.naturalHeight,
        viewW: out.width,
        viewH: out.height,
        isMirrored: false,
        fit: 'contain',
      });
      ctx.drawImage(img, tx.offsetX, tx.offsetY, tx.drawnW, tx.drawnH);
    }

    // Draw the crisp HUD overlay canvas right on top
    ctx.drawImage(overlay, 0, 0, out.width, out.height);

    // Subtle top stamp on saved snapshot
    const label = `${activeMatch.bestTier.code} · ${activeMatch.bestTier.labelRu} (${activeMatch.bestPct}%) · Балл ${activeMatch.overallIndex.toFixed(1)}/10`;
    ctx.save();
    ctx.font = 'bold 14px ui-monospace, SFMono-Regular, Menlo, monospace';
    const bannerW = Math.min(out.width - 28, ctx.measureText(label).width + 28);
    ctx.fillStyle = 'rgba(7, 11, 15, 0.78)';
    ctx.fillRect(14, 14, bannerW, 34);
    ctx.strokeStyle = activeMatch.bestTier.accentHex;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(14, 14, bannerW, 34);
    ctx.fillStyle = activeMatch.bestTier.accentHex;
    ctx.fillText(label, 28, 36);
    ctx.restore();

    setSnapshot({
      dataUrl: out.toDataURL('image/png'),
      result: activeMatch,
      capturedAtLabel: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      sourceLabel: sourceMode === 'camera' ? 'Веб-камера (478 точек)' : customPhotoBlob ? 'Загруженное фото' : 'Последнее фото «Фас»',
    });
  }, [matchResult, sourceMode, customPhotoBlob]);

  const inspectedTier = useMemo(
    () => (pinnedTierId ? HYPRGROMIA_TIERS.find((t) => t.id === pinnedTierId) ?? null : null),
    [pinnedTierId],
  );

  if (!open) return null;

  const displayTier = inspectedTier ?? matchResult?.bestTier ?? HYPRGROMIA_TIERS[3];
  const displayPct = matchResult ? (inspectedTier ? matchResult.byId[inspectedTier.id] : matchResult.bestPct) : 0;
  const m = matchResult?.metrics ?? null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/88 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Hyprgromia — AR-анализатор типажа по 478 точкам"
    >
      <div className="relative w-full max-w-6xl max-h-[96vh] flex flex-col rounded-2xl border border-emerald-500/35 bg-[#070B0F] text-slate-100 overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.8)]">
        {/* Top Control & HUD Banner */}
        <div className="flex flex-col lg:flex-row lg:items-center gap-3 px-3.5 py-2.5 border-b border-emerald-500/20 bg-[#0B1117]">
          {/* Left: Matched archetype mini-card */}
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div
              className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden border shrink-0 bg-[#0b1015]"
              style={{ borderColor: displayTier.accentHex }}
            >
              <ArchetypeThumb tier={displayTier} crops={crops} className="w-full h-full" />
              <div className="absolute bottom-0 inset-x-0 bg-black/75 text-center font-mono text-[9px] font-bold tracking-wide text-white py-0.5 tabular-nums">
                {displayTier.code}
              </div>
            </div>

            {/* Center: Headline, progress to next rank & witty Russian commentary */}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-white">
                  {matchResult ? (
                    <>
                      {inspectedTier ? 'ВЫБРАНО: ' : 'СОВПАДЕНИЕ: '}
                      <span style={{ color: displayTier.accentHex }}>{displayTier.code}</span>
                      <span className="text-slate-300 font-semibold"> · {displayTier.labelRu}</span>
                      <span className="ml-1.5 font-mono text-sm tabular-nums" style={{ color: displayTier.accentHex }}>
                        ({displayPct}%)
                      </span>
                    </>
                  ) : (
                    <span>
                      Hyprgromia <span className="text-slate-400 font-medium">· Наведите лицо в кадр</span>
                    </span>
                  )}
                </h2>
                {matchResult && (
                  <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                    Балл {matchResult.overallIndex.toFixed(1)}/10
                  </span>
                )}
              </div>

              {/* Progress bar to next archetype */}
              <div className="flex items-center gap-2.5">
                <div className="h-1.5 flex-1 max-w-xs rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${matchResult ? matchResult.progressToNextPct : 0}%`,
                      backgroundColor: displayTier.accentHex,
                    }}
                  />
                </div>
                <span className="font-mono text-[10.5px] text-slate-300 whitespace-nowrap tabular-nums">
                  {matchResult?.nextTier
                    ? `До ${matchResult.nextTier.code}: +${matchResult.pointsToNext.toFixed(1)}`
                    : matchResult
                      ? 'Вершина шкалы'
                      : 'Ожидание 478 точек…'}
                </span>
              </div>

              {/* Russian commentary */}
              <p className="text-[11.5px] text-slate-300/95 leading-snug line-clamp-2">
                {inspectedTier
                  ? `${inspectedTier.summaryRu} (жми карточку ещё раз, чтобы вернуть авто-матч)`
                  : matchResult
                    ? matchResult.commentsRu.join(' ')
                    : 'Режим работает локально в браузере по 3D-геометрии MediaPipe (478 точек) без отправки фото на сервер.'}
              </p>
            </div>
          </div>

          {/* Right: Layer switcher + snapshot + source switch + close */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg border border-white/10 bg-black/40" role="tablist" aria-label="Слои 3D-сетки">
              {LAYER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={layer === opt.id}
                  onClick={() => setLayer(opt.id)}
                  className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    layer === opt.id
                      ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'
                      : 'text-slate-300 hover:text-white border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleCaptureSnapshot}
              disabled={!matchResult}
              className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Camera size={13} aria-hidden="true" />
              Снять стоп-кадр
            </button>

            <button
              type="button"
              onClick={() => setSourceMode((prev) => (prev === 'camera' ? 'photo' : 'camera'))}
              title={sourceMode === 'camera' ? 'Проверить сохранённое фото «Фас»' : 'Вернуться к камере'}
              className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-sky-400/40 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ImageIcon size={13} aria-hidden="true" />
              {sourceMode === 'camera' ? 'Фото «Фас»' : 'Камера'}
            </button>

            {sourceMode === 'camera' && (
              <button
                type="button"
                onClick={() => setFacingMode((p) => (p === 'user' ? 'environment' : 'user'))}
                title="Переключить камеру"
                aria-label="Переключить камеру"
                className="p-1.5 rounded-lg border border-white/15 text-slate-200 hover:bg-white/10 shrink-0 cursor-pointer"
              >
                <FlipHorizontal2 size={15} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              title="Закрыть Hyprgromia"
              aria-label="Закрыть Hyprgromia"
              className="p-1.5 rounded-lg border border-rose-500/40 text-rose-200 hover:bg-rose-500/20 shrink-0 cursor-pointer"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Main AR Viewport */}
        <div
          ref={viewportRef}
          className="relative w-full h-[46vh] min-h-[300px] sm:h-[52vh] bg-[#05080b] overflow-hidden select-none"
        >
          {sourceMode === 'camera' ? (
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`absolute inset-0 w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
            />
          ) : (
            photoUrl && (
              <img
                ref={photoImgRef}
                src={photoUrl}
                alt="Проверяемое фото лица (Фас)"
                onLoad={redrawStaticOverlay}
                className="absolute inset-0 w-full h-full object-contain bg-[#05080b]"
              />
            )
          )}

          <canvas
            ref={overlayRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          {/* Subtle corner fun badge */}
          <div className="pointer-events-none absolute top-2.5 left-3 font-mono text-[10px] tracking-wide text-emerald-200/90 bg-black/55 backdrop-blur-sm px-2.5 py-1 rounded-md border border-emerald-400/25">
            Фан-режим · геометрический матч по 478 точкам
          </div>

          {/* Live distribution top-right pill strip on viewport */}
          {matchResult && (
            <div className="pointer-events-none hidden sm:flex absolute top-2.5 right-3 items-center gap-2 font-mono text-[10.5px] bg-black/60 backdrop-blur-sm px-2.5 py-1 rounded-md border border-white/10 tabular-nums">
              {matchResult.distribution.slice(0, 3).map((item, idx) => (
                <span key={item.tier.id} className="inline-flex items-center gap-1">
                  {idx > 0 && <span className="text-slate-600">·</span>}
                  <span style={{ color: item.tier.accentHex }} className="font-semibold">
                    {item.tier.code} {item.pct}%
                  </span>
                </span>
              ))}
            </div>
          )}

          {/* Pose guidance overlay */}
          {matchResult && !matchResult.metrics.poseOk && matchResult.metrics.poseHintRu && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[92%] px-3.5 py-1.5 rounded-lg bg-amber-950/85 border border-amber-400/60 text-amber-200 text-xs font-semibold text-center shadow-lg">
              {matchResult.metrics.poseHintRu}
            </div>
          )}

          {/* Loading / Error states */}
          {sourceMode === 'camera' && status === 'loading' && (
            <div className="absolute inset-0 bg-[#05080b]/85 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <Loader2 size={28} className="animate-spin text-emerald-400" aria-hidden="true" />
              <div className="text-sm font-semibold text-slate-100">Загрузка 3D-сетки MediaPipe (478 точек)…</div>
              <div className="text-xs text-slate-400">Разрешите доступ к камере или нажмите «Фото «Фас»».</div>
            </div>
          )}

          {sourceMode === 'camera' && status === 'error' && (
            <div className="absolute inset-0 bg-[#05080b]/95 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <ShieldAlert size={32} className="text-amber-400" aria-hidden="true" />
              <div className="text-sm font-semibold text-white max-w-md">{errorMsg}</div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('photo');
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-500/20 border border-emerald-400 text-emerald-200 hover:bg-emerald-500/30 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <ImageIcon size={14} aria-hidden="true" />
                  Проверить последнее фото «Фас»
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-white/20 text-slate-200 hover:bg-white/10 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Upload size={14} aria-hidden="true" />
                  Выбрать фото с диска
                </button>
              </div>
            </div>
          )}

          {sourceMode === 'photo' && photoStatus === 'analyzing' && (
            <div className="absolute inset-0 bg-[#05080b]/80 flex flex-col items-center justify-center gap-2 text-center p-4">
              <Loader2 size={24} className="animate-spin text-emerald-400" aria-hidden="true" />
              <div className="text-xs font-semibold text-emerald-200">Разметка 478 точек на фото…</div>
            </div>
          )}

          {sourceMode === 'photo' && (photoStatus === 'empty' || photoStatus === 'error') && (
            <div className="absolute inset-0 bg-[#05080b]/92 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <ImageIcon size={30} className="text-slate-400" aria-hidden="true" />
              <div className="text-sm text-slate-200 max-w-md">
                {photoStatus === 'empty'
                  ? 'Сохранённого фото «Фас» пока нет. Загрузите снимок или переключитесь на камеру.'
                  : photoError}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-500/20 border border-emerald-400 text-emerald-200 hover:bg-emerald-500/30 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Upload size={14} aria-hidden="true" />
                  Загрузить фото «Фас»
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('camera')}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-white/20 text-slate-200 hover:bg-white/10 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  Открыть камеру
                </button>
              </div>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-label="Загрузить фото для Hyprgromia"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) {
                setCustomPhotoBlob(file);
                setSourceMode('photo');
              }
            }}
          />
        </div>

        {/* Live Russian Metrics Strip (EMA-smoothed) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 px-3.5 py-2.5 border-t border-white/10 bg-[#090E14]">
          {[
            {
              label: 'Симметрия',
              value: m ? `${m.symmetryPct.toFixed(1)}%` : '—',
              hint: m ? (m.symmetryPct >= 90 ? 'Ровная ось' : 'Норма') : 'Ожидание',
              tone: m && m.symmetryPct >= 90 ? 'text-emerald-300' : 'text-slate-100',
            },
            {
              label: 'fWHR',
              value: m ? m.fwhr.toFixed(2) : '—',
              hint: m ? (m.fwhr >= 1.85 ? 'Широкий каркас' : 'Классика') : 'Индекс ширины',
              tone: m && m.fwhr >= 1.82 && m.fwhr <= 2.1 ? 'text-amber-300' : 'text-slate-100',
            },
            {
              label: 'Наклон глаз',
              value: m ? (m.canthalValid ? `${m.canthalTiltDeg > 0 ? '+' : ''}${m.canthalTiltDeg.toFixed(1)}°` : 'Пауза') : '—',
              hint: m
                ? (!m.canthalValid
                  ? 'Выпрямите голову / не щурьтесь'
                  : m.orbitalScore !== null
                    ? `Орбиты ${m.orbitalScore.toFixed(1)}/10`
                    : 'Угол кантуса')
                : 'Угол кантуса',
              tone: m && !m.canthalValid
                ? 'text-amber-300'
                : m && m.orbitalScore !== null && m.orbitalScore < 3.6
                  ? 'text-rose-300'
                  : m && m.canthalTiltDeg >= 2.5
                    ? 'text-sky-300'
                    : 'text-slate-100',
            },
            {
              label: 'Линия челюсти',
              value: m ? `${m.jawlineScore.toFixed(1)} / 10` : '—',
              hint: m ? (m.gonialAngleDeg !== null ? `Угол ~${m.gonialAngleDeg.toFixed(0)}°` : 'Без профиля') : 'Контур Go–Me',
              tone: m && m.jawlineScore < 3.6 ? 'text-rose-400' : m && m.jawlineScore >= 6.5 ? 'text-emerald-300' : 'text-slate-100',
            },
            {
              label: 'Трети лица',
              value: m ? `${m.thirdsUpperPct}/${m.thirdsMiddlePct}/${m.thirdsLowerPct}%` : '—',
              hint: m
                ? (m.lowerToMiddleRatio < 0.82
                  ? `Длинная ср. (${m.lowerToMiddleRatio.toFixed(2)})`
                  : m.lowerToMiddleRatio > 1.24
                    ? `Длинная нижн. (${m.lowerToMiddleRatio.toFixed(2)})`
                    : `Низ/ср ${m.lowerToMiddleRatio.toFixed(2)} · ${m.thirdsBalancePct}%`)
                : 'Норма низ/ср ~1.0–1.1',
              tone: m && (m.lowerToMiddleRatio < 0.82 || m.lowerToMiddleRatio > 1.24)
                ? 'text-rose-400'
                : m && m.thirdsBalancePct >= 86
                  ? 'text-emerald-300'
                  : 'text-slate-100',
            },
            {
              label: 'Кожа / тонус',
              value: m ? (m.dermalScore !== null ? `${m.dermalScore.toFixed(1)} / 10` : '—') : '—',
              hint: m ? (m.dermalIssuesRu || `Тонус ${m.freshnessScore}%`) : 'Пиксель-анализ',
              tone: m && m.dermalScore !== null
                ? (m.dermalScore < 3.6 ? 'text-rose-400' : m.dermalScore >= 6.5 ? 'text-emerald-300' : 'text-amber-200')
                : 'text-slate-400',
            },
          ].map((metric) => (
            <div
              key={metric.label}
              className="rounded-lg border border-white/10 bg-[#0D141C] px-2.5 py-1.5 flex flex-col justify-between"
            >
              <span className="text-[10px] font-medium text-slate-400 truncate">{metric.label}</span>
              <span className={`font-mono text-sm sm:text-[15px] font-bold tabular-nums ${metric.tone}`}>
                {metric.value}
              </span>
              <span className="text-[9.5px] text-slate-400/90 truncate">{metric.hint}</span>
            </div>
          ))}
        </div>

        {/* Bottom 7-Archetype Interactive Portrait Strip */}
        <div className="px-3.5 py-2.5 border-t border-emerald-500/20 bg-[#070B0F] overflow-x-auto">
          <div className="grid grid-cols-7 gap-2 min-w-[630px]">
            {HYPRGROMIA_TIERS.map((tier) => {
              const pct = matchResult?.byId[tier.id] ?? 0;
              const isWinner = matchResult?.bestTier.id === tier.id;
              const isPinned = pinnedTierId === tier.id;
              return (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setPinnedTierId((prev) => (prev === tier.id ? null : tier.id))}
                  className={`group relative rounded-xl overflow-hidden border text-left transition-all cursor-pointer ${
                    isPinned
                      ? 'bg-sky-500/15 ring-1 ring-sky-400/80'
                      : isWinner
                        ? 'bg-emerald-500/12 shadow-[0_0_18px_rgba(52,211,153,0.28)]'
                        : 'border-white/10 bg-[#0C1219] hover:border-white/30'
                  }`}
                  style={{
                    borderColor: isPinned ? '#38BDF8' : isWinner ? tier.accentHex : undefined,
                  }}
                >
                  <div className="aspect-square w-full overflow-hidden bg-[#0b1015]">
                    <ArchetypeThumb
                      tier={tier}
                      crops={crops}
                      className={`w-full h-full transition-transform duration-200 ${isWinner || isPinned ? 'scale-[1.03]' : 'opacity-80 group-hover:opacity-100'}`}
                    />
                  </div>
                  <div className="px-1.5 py-1 flex flex-col gap-0.5 bg-[#0A0F15]">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="font-mono text-[10px] font-bold truncate"
                        style={{ color: isWinner || isPinned ? tier.accentHex : '#E2E8F0' }}
                      >
                        {tier.code}
                      </span>
                      <span className="font-mono text-[9.5px] font-semibold tabular-nums text-slate-300">
                        {matchResult ? `${pct}%` : '—'}
                      </span>
                    </div>
                    <span className="text-[9px] text-slate-400 truncate">{tier.shortLabelRu}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Snapshot Freeze-Frame Drawer */}
        {snapshot && (
          <div
            className="absolute inset-0 z-20 bg-[#05080b]/96 backdrop-blur-md flex flex-col p-4 gap-3 overflow-y-auto"
            role="dialog"
            aria-label="Разбор стоп-кадра Hyprgromia"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Стоп-кадр · <span style={{ color: snapshot.result.bestTier.accentHex }}>{snapshot.result.bestTier.code}</span>{' '}
                  ({snapshot.result.bestTier.labelRu})
                </h3>
                <p className="font-mono text-[11px] text-slate-400">
                  {snapshot.sourceLabel} · {snapshot.capturedAtLabel} · Балл {snapshot.result.overallIndex.toFixed(1)}/10
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={snapshot.dataUrl}
                  download={`hyprgromia-${snapshot.result.bestTier.id}.png`}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-500/20 border border-emerald-400 text-emerald-200 hover:bg-emerald-500/30 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download size={14} aria-hidden="true" />
                  Скачать PNG
                </a>
                <button
                  type="button"
                  onClick={() => setSnapshot(null)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-white/20 text-slate-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
                >
                  Вернуться в эфир
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 flex-1 min-h-0">
              <div className="lg:col-span-2 rounded-xl overflow-hidden border border-emerald-500/30 bg-black flex items-center justify-center">
                <img
                  src={snapshot.dataUrl}
                  alt="Стоп-кадр Hyprgromia с 3D-сеткой"
                  className="max-h-[58vh] w-full object-contain"
                />
              </div>

              <div className="space-y-3 rounded-xl border border-white/10 bg-[#0B1117] p-4 flex flex-col">
                <div className="flex items-center gap-3">
                  <div
                    className="w-16 h-16 rounded-xl overflow-hidden border shrink-0"
                    style={{ borderColor: snapshot.result.bestTier.accentHex }}
                  >
                    <ArchetypeThumb tier={snapshot.result.bestTier} crops={crops} className="w-full h-full" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-mono text-xs text-slate-400">Топ совпадение</div>
                    <div className="font-display text-lg font-bold" style={{ color: snapshot.result.bestTier.accentHex }}>
                      {snapshot.result.bestTier.code} · {snapshot.result.bestPct}%
                    </div>
                    <div className="text-xs text-slate-300">{snapshot.result.bestTier.labelRu}</div>
                  </div>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">{snapshot.result.commentsRu.join(' ')}</p>

                <div className="space-y-1.5 pt-2 border-t border-white/10">
                  <div className="text-[11px] font-semibold text-slate-400">Распределение по 7 типажам</div>
                  {snapshot.result.distribution.slice(0, 4).map((entry) => (
                    <div key={entry.tier.id} className="flex items-center gap-2 font-mono text-xs tabular-nums">
                      <span className="w-20 truncate text-slate-200">{entry.tier.code}</span>
                      <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${entry.pct}%`, backgroundColor: entry.tier.accentHex }}
                        />
                      </div>
                      <span className="w-9 text-right text-slate-300">{entry.pct}%</span>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10 font-mono text-[11px] tabular-nums">
                  <div>
                    <span className="text-slate-400 block">Симметрия</span>
                    <strong className="text-slate-100">{snapshot.result.metrics.symmetryPct.toFixed(1)}%</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">fWHR</span>
                    <strong className="text-slate-100">{snapshot.result.metrics.fwhr.toFixed(2)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Наклон глаз</span>
                    <strong className={snapshot.result.metrics.canthalValid ? 'text-slate-100' : 'text-amber-300'}>
                      {snapshot.result.metrics.canthalValid
                        ? `${snapshot.result.metrics.canthalTiltDeg > 0 ? '+' : ''}${snapshot.result.metrics.canthalTiltDeg.toFixed(1)}°`
                        : 'Недействителен'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Кожа (px)</span>
                    <strong className={snapshot.result.metrics.dermalScore !== null && snapshot.result.metrics.dermalScore < 3.5 ? 'text-rose-400' : 'text-slate-100'}>
                      {snapshot.result.metrics.dermalScore !== null ? `${snapshot.result.metrics.dermalScore.toFixed(1)} / 10` : 'н/д'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Линия челюсти</span>
                    <strong className="text-slate-100">{snapshot.result.metrics.jawlineScore.toFixed(1)} / 10</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
