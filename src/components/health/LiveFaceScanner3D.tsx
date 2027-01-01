import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  FlipHorizontal2,
  Grid3x3,
  Loader2,
  Play,
  RotateCcw,
  ScanFace,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import {
  HUD_CONTOURS,
  LM,
  LandmarksOneEuroFilter,
  compactLandmarks,
  computeBiometrics3D,
  computeFrameLighting,
  computePixelSkinAndOrbitalMetrics,
  computeProjectionTransform,
  createVideoFaceLandmarker,
  fitSampleDimensions,
  projectLandmarkToCanvas,
  type Biometrics3D,
  type FaceConnection,
  type OfficialFaceConnectors,
  type PixelSkinAndOrbitalMetrics,
  type Point3D,
  type ProjectionTransform,
  type ScanAngleMode,
} from '../../services/faceBiometrics3D';

export type ScannerMode = 'quick' | 'full3d' | 'trainer';

export interface Captured3DFrame {
  angle: ScanAngleMode;
  blob: Blob;
  mimeType: string;
  biometrics3D: Biometrics3D;
  landmarks: Array<[number, number, number]>;
}

interface LiveFaceScanner3DProps {
  open: boolean;
  initialMode?: ScannerMode;
  onClose: () => void;
  onCapturedFrames: (frames: Captured3DFrame[]) => Promise<void>;
  onFallbackUpload?: () => void;
}

const SEQUENCE_FOR_MODE: Record<ScannerMode, ScanAngleMode[]> = {
  quick: ['front'],
  full3d: ['front', 'left', 'right'],
  trainer: ['front'],
};

const ANGLE_TITLE: Record<ScanAngleMode, string> = {
  front: 'Фас',
  left: 'Профиль слева',
  right: 'Профиль справа',
};

const HOLD_TO_CAPTURE_MS = 800;

function checkTargetPose(angle: ScanAngleMode, b: Biometrics3D): { ok: boolean; hint: string; severe?: boolean } {
  if (b.lensDistortionFlag || b.faceScale > 0.62) {
    return {
      ok: false,
      severe: true,
      hint: b.distanceWarning || `Отодвиньтесь (масштаб ${b.faceScale.toFixed(2)} > 0.62 — искажение линзы)`,
    };
  }
  if (b.faceScale < 0.28) {
    return { ok: false, hint: `Подойдите ближе (масштаб ${b.faceScale.toFixed(2)} < 0.28)` };
  }
  if (b.lightingScore < 48) {
    return { ok: false, severe: true, hint: `Слабый свет (${b.lightingScore}% < 48%) — повернитесь к свету` };
  }
  if (b.blendshapesTension.eyeSquint > 0.22) {
    return { ok: false, severe: true, hint: `Прищур (${Math.round(b.blendshapesTension.eyeSquint * 100)}%) — кантус заблокирован` };
  }
  if (angle === 'front') {
    if (Math.abs(b.pose.yawDeg) > 8) return { ok: false, severe: Math.abs(b.pose.yawDeg) > 12, hint: `Поверните голову прямо (yaw ${b.pose.yawDeg}°)` };
    if (Math.abs(b.pose.pitchDeg) > 6) return { ok: false, severe: Math.abs(b.pose.pitchDeg) > 10, hint: `Выровняйте подбородок (pitch ${b.pose.pitchDeg}°)` };
    if (Math.abs(b.pose.rollDeg) > 6) return { ok: false, severe: true, hint: `Наклон головы (roll ${b.pose.rollDeg}°)` };
    return { ok: true, hint: 'Эталонный кадр! Держите позицию…' };
  }
  if (angle === 'left') {
    if (b.pose.yawDeg > -28) return { ok: false, hint: `Поверните голову влево (сейчас ${b.pose.yawDeg}°, нужно -35…-60°)` };
    if (b.pose.yawDeg < -78) return { ok: false, hint: `Слишком сильный поворот (${b.pose.yawDeg}°)` };
    return { ok: true, hint: 'Профиль слева зафиксирован…' };
  }
  if (b.pose.yawDeg < 28) return { ok: false, hint: `Поверните голову вправо (сейчас ${b.pose.yawDeg}°, нужно 35…60°)` };
  if (b.pose.yawDeg > 78) return { ok: false, hint: `Слишком сильный поворот (${b.pose.yawDeg}°)` };
  return { ok: true, hint: 'Профиль справа зафиксирован…' };
}

function checkStrictTrainerPose(b: Biometrics3D): { ok: boolean; hint: string; severe?: boolean } {
  if (b.lightingScore < 48) {
    return { ok: false, severe: true, hint: `Слабый свет: ${b.lightingScore}% (<48%)` };
  }
  if (b.blendshapesTension.eyeSquint > 0.22) {
    return { ok: false, severe: true, hint: `Прищур ${Math.round(b.blendshapesTension.eyeSquint * 100)}% — расслабьте веки` };
  }
  if (b.blendshapesTension.jawClench > 0.28) {
    return { ok: false, severe: true, hint: `Зажим челюсти ${Math.round(b.blendshapesTension.jawClench * 100)}% — разомкните зубы` };
  }
  if (Math.abs(b.pose.pitchDeg) > 6) {
    return {
      ok: false,
      severe: true,
      hint: b.pose.pitchDeg > 0
        ? `FHP / задрали подбородок: pitch +${b.pose.pitchDeg}° (>6°)`
        : `Опустили голову: pitch ${b.pose.pitchDeg}° (<-6°)`,
    };
  }
  if (Math.abs(b.pose.yawDeg) > 8) {
    return { ok: false, severe: true, hint: `Поворот головы: yaw ${b.pose.yawDeg}° (>8°)` };
  }
  if (Math.abs(b.pose.rollDeg) > 6) {
    return { ok: false, severe: true, hint: `Завал шеи: roll ${b.pose.rollDeg}° (>6°)` };
  }
  return { ok: true, hint: 'Ось шеи в допуске — удерживайте 5 сек' };
}

function strokeConnections(
  ctx: CanvasRenderingContext2D,
  screenPts: ReadonlyArray<{ x: number; y: number }>,
  connections: readonly FaceConnection[],
  strokeStyle: string,
  lineWidth: number,
) {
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

/**
 * Depth-tinted 3D tessellation (closer nose/cheekbones glow brighter,
 * receding contours remain soft and unobtrusive).
 */
function strokeDepthTesselation(
  ctx: CanvasRenderingContext2D,
  pts: readonly Point3D[],
  screenPts: ReadonlyArray<{ x: number; y: number }>,
  connections: readonly FaceConnection[],
  poseOk: boolean,
) {
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < Math.min(pts.length, 468); i += 1) {
    const z = pts[i].z;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const spanZ = Math.max(0.01, maxZ - minZ);

  // Batch into 3 depth buckets for fast, crisp GPU rendering
  ctx.lineWidth = 0.65;
  const nearPath = new Path2D();
  const midPath = new Path2D();
  const farPath = new Path2D();

  for (let i = 0; i < connections.length; i += 1) {
    const c = connections[i];
    const a = screenPts[c.start];
    const b = screenPts[c.end];
    const pa = pts[c.start];
    const pb = pts[c.end];
    if (!a || !b || !pa || !pb) continue;
    // MediaPipe z is negative closer to camera
    const avgZ = (pa.z + pb.z) * 0.5;
    const normDepth = 1 - (avgZ - minZ) / spanZ; // 1 = closest, 0 = farthest
    const target = normDepth > 0.62 ? nearPath : normDepth > 0.34 ? midPath : farPath;
    target.moveTo(a.x, a.y);
    target.lineTo(b.x, b.y);
  }

  ctx.strokeStyle = poseOk ? 'rgba(52, 211, 153, 0.08)' : 'rgba(245, 158, 11, 0.07)';
  ctx.stroke(farPath);
  ctx.strokeStyle = poseOk ? 'rgba(52, 211, 153, 0.13)' : 'rgba(254, 240, 138, 0.12)';
  ctx.stroke(midPath);
  ctx.strokeStyle = poseOk ? 'rgba(110, 231, 183, 0.19)' : 'rgba(254, 240, 138, 0.18)';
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

/**
 * Draws lymph drainage flow arrows STRICTLY anchored along the real jaw contour
 * (Menton/Pog -> jaw edge -> Gonion -> subtle tangent downward toward ear base).
 * No floating "collar" guesses disconnected from anatomy.
 */
function drawAnchoredLymphFlow(
  ctx: CanvasRenderingContext2D,
  screenPts: ReadonlyArray<{ x: number; y: number }>,
  phase: number,
) {
  const leftChain = [LM.ME, 148, 149, 150, 136, LM.GO_L, 58, 132, LM.ZY_L];
  const rightChain = [LM.ME, 377, 378, 379, 365, LM.GO_R, 288, 361, LM.ZY_R];

  const drawPath = (indices: readonly number[]) => {
    const pts = indices.map((id) => screenPts[id]).filter(Boolean);
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.72)';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -phase * 42;
    ctx.stroke();

    // Luminous drainage pulse traveling along exact jawline points
    const t = phase % 1;
    const fIdx = t * (pts.length - 1);
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(pts.length - 1, i0 + 1);
    const frac = fIdx - i0;
    const ax = pts[i0].x + (pts[i1].x - pts[i0].x) * frac;
    const ay = pts[i0].y + (pts[i1].y - pts[i0].y) * frac;
    ctx.beginPath();
    ctx.setLineDash([]);
    ctx.arc(ax, ay, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#34D399';
    ctx.shadowColor = '#34D399';
    ctx.shadowBlur = 10;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Short directional arrow at ear/gonion descending just along cheek edge (derived from face scale)
    const gon = pts[Math.min(5, pts.length - 1)];
    const zyg = pts[pts.length - 1];
    const dropLen = Math.hypot(zyg.x - gon.x, zyg.y - gon.y) * 0.65;
    ctx.beginPath();
    ctx.moveTo(gon.x, gon.y + 4);
    ctx.lineTo(gon.x, gon.y + 4 + dropLen);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.68)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.lineDashOffset = -phase * 30;
    ctx.stroke();
    ctx.setLineDash([]);
    // Arrowhead
    ctx.beginPath();
    ctx.moveTo(gon.x, gon.y + 8 + dropLen);
    ctx.lineTo(gon.x - 4.5, gon.y + dropLen);
    ctx.lineTo(gon.x + 4.5, gon.y + dropLen);
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.fill();
  };

  ctx.save();
  drawPath(leftChain);
  drawPath(rightChain);
  ctx.restore();
}

function drawTinyCrosshair(
  ctx: CanvasRenderingContext2D,
  pt: { x: number; y: number },
  color: string,
  radius: number,
  label?: string,
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(pt.x - radius - 2, pt.y);
  ctx.lineTo(pt.x + radius + 2, pt.y);
  ctx.moveTo(pt.x, pt.y - radius - 2);
  ctx.lineTo(pt.x, pt.y + radius + 2);
  ctx.stroke();
  if (label) {
    ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(18, 14, 10, 0.8)';
    const w = ctx.measureText(label).width + 6;
    ctx.fillRect(pt.x + radius + 4, pt.y - 7, w, 13);
    ctx.fillStyle = color;
    ctx.fillText(label, pt.x + radius + 7, pt.y + 3);
  }
  ctx.restore();
}

export function LiveFaceScanner3D({
  open,
  initialMode = 'quick',
  onClose,
  onCapturedFrames,
  onFallbackUpload,
}: LiveFaceScanner3DProps) {
  const [mode, setMode] = useState<ScannerMode>(initialMode);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [showTesselation, setShowTesselation] = useState(true);
  const [showLandmarkIds, setShowLandmarkIds] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'saving'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [stepIdx, setStepIdx] = useState(0);
  const [captured, setCaptured] = useState<Captured3DFrame[]>([]);
  const [liveMetrics, setLiveMetrics] = useState<Biometrics3D | null>(null);
  const [poseHint, setPoseHint] = useState('Наведите лицо в центр рамки');
  const [poseOk, setPoseOk] = useState(false);
  const [holdPct, setHoldPct] = useState(0);
  const [flashActive, setFlashActive] = useState(false);
  const [alignInfo, setAlignInfo] = useState('');

  // AR Trainer state (Chin Tucks timer)
  const [trainerRunning, setTrainerRunning] = useState(false);
  const [trainerSec, setTrainerSec] = useState(0);
  const [trainerReps, setTrainerReps] = useState(0);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const connectorsRef = useRef<OfficialFaceConnectors | null>(null);
  const filterRef = useRef<LandmarksOneEuroFilter>(new LandmarksOneEuroFilter(1.65, 0.085, 1.0));
  const viewportSizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 1, h: 1, dpr: 1 });

  const rafRef = useRef<number | null>(null);
  const vfcRef = useRef<number | null>(null);
  const lastDetectTsRef = useRef(0);
  const lastFrameDataRef = useRef<{ landmarks: readonly Point3D[]; biometrics: Biometrics3D } | null>(null);
  const greenSinceRef = useRef<number | null>(null);
  const capturingLockRef = useRef(false);
  const lastHudUpdateRef = useRef(0);
  const lightingCacheRef = useRef({ lightingScore: 72, brightnessRaw: 128, contrastScore: 52, ts: 0 });
  const pixelCacheRef = useRef<{ metrics: PixelSkinAndOrbitalMetrics | null; ts: number }>({ metrics: null, ts: 0 });
  const loggedAlignOnceRef = useRef(false);

  const showTesselationRef = useRef(showTesselation);
  const showLandmarkIdsRef = useRef(showLandmarkIds);
  const modeRef = useRef(mode);
  const angleRef = useRef<ScanAngleMode>('front');
  const facingRef = useRef(facingMode);

  const sequence = SEQUENCE_FOR_MODE[mode];
  const currentAngle = sequence[Math.min(stepIdx, sequence.length - 1)] ?? 'front';

  useEffect(() => {
    showTesselationRef.current = showTesselation;
    showLandmarkIdsRef.current = showLandmarkIds;
    modeRef.current = mode;
    angleRef.current = currentAngle;
    facingRef.current = facingMode;
  }, [showTesselation, showLandmarkIds, mode, currentAngle, facingMode]);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setStepIdx(0);
      setCaptured([]);
      setErrorMsg('');
      greenSinceRef.current = null;
      setHoldPct(0);
      capturingLockRef.current = false;
      loggedAlignOnceRef.current = false;
      filterRef.current.reset();
    }
  }, [open, initialMode]);

  // Pixel-exact ResizeObserver keeping canvas backing buffer synchronized with CSS rect * DPR
  useEffect(() => {
    if (!open) return;
    const container = viewportRef.current;
    const canvas = overlayRef.current;
    if (!container || !canvas) return;

    const syncSize = () => {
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
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(container);
    window.addEventListener('orientationchange', syncSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', syncSize);
    };
  }, [open]);

  const stopEverything = useCallback(() => {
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
    filterRef.current.reset();
  }, []);

  const captureCurrentFrame = useCallback(async () => {
    if (capturingLockRef.current) return;
    const video = videoRef.current;
    const latest = lastFrameDataRef.current;
    if (!video || !latest || video.videoWidth === 0 || video.videoHeight === 0) return;

    capturingLockRef.current = true;
    greenSinceRef.current = null;
    setHoldPct(0);
    setFlashActive(true);
    window.setTimeout(() => setFlashActive(false), 180);

    try {
      const capCanvas = document.createElement('canvas');
      capCanvas.width = video.videoWidth;
      capCanvas.height = video.videoHeight;
      const cctx = capCanvas.getContext('2d');
      if (!cctx) return;

      if (facingMode === 'user') {
        cctx.translate(capCanvas.width, 0);
        cctx.scale(-1, 1);
      }
      cctx.drawImage(video, 0, 0, capCanvas.width, capCanvas.height);

      const blob = await new Promise<Blob | null>((resolve) =>
        capCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92),
      );
      if (!blob) return;

      // Saved JPEG is already mirrored for user camera, so mirror landmark X coordinates once to match exactly
      const normalizedLandmarks: Array<[number, number, number]> = compactLandmarks(
        latest.landmarks.map((lm) => ({
          x: facingMode === 'user' ? 1 - lm.x : lm.x,
          y: lm.y,
          z: lm.z,
          visibility: 1,
        })),
      );

      const frame: Captured3DFrame = {
        angle: currentAngle,
        blob,
        mimeType: 'image/jpeg',
        biometrics3D: {
          ...latest.biometrics,
          angle: currentAngle,
          capturedAt: new Date().toISOString(),
        },
        landmarks: normalizedLandmarks,
      };

      const nextList = [...captured, frame];
      setCaptured(nextList);

      if (stepIdx + 1 < sequence.length) {
        setStepIdx((prev) => prev + 1);
      } else {
        setStatus('saving');
        stopEverything();
        await onCapturedFrames(nextList);
        onClose();
      }
    } finally {
      window.setTimeout(() => {
        capturingLockRef.current = false;
      }, 350);
    }
  }, [captured, currentAngle, facingMode, onCapturedFrames, onClose, sequence.length, stepIdx, stopEverything]);

  const captureFnRef = useRef(captureCurrentFrame);
  useEffect(() => {
    captureFnRef.current = captureCurrentFrame;
  }, [captureCurrentFrame]);

  useEffect(() => {
    if (!open) {
      stopEverything();
      return;
    }

    let cancelled = false;
    setStatus('loading');
    setErrorMsg('');
    lastDetectTsRef.current = 0;

    const init = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Браузер не поддерживает доступ к камере. Используйте загрузку фото.');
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

      const renderFrame = (nowMs: number) => {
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

            // MediaPipe strictly requires monotonically increasing timestamps (ms)
            const detectTs = Math.max(lastDetectTsRef.current + 0.1, nowMs || performance.now());
            lastDetectTsRef.current = detectTs;

            // Update lighting & pixel skin/orbital stats every ~600ms (aspect-preserving canvas)
            const sampleSize = fitSampleDimensions(vid.videoWidth, vid.videoHeight, 256);
            if (sampleCanvas.width !== sampleSize.width || sampleCanvas.height !== sampleSize.height) {
              sampleCanvas.width = sampleSize.width;
              sampleCanvas.height = sampleSize.height;
            }
            const needSample = detectTs - lightingCacheRef.current.ts > 600;
            const sctx = needSample ? sampleCanvas.getContext('2d', { willReadFrequently: true }) : null;
            if (sctx) {
              sctx.drawImage(vid, 0, 0, sampleSize.width, sampleSize.height);
              const light = computeFrameLighting(sctx, sampleSize.width, sampleSize.height);
              lightingCacheRef.current = { ...light, ts: detectTs };
            }

            const result = lm.detectForVideo(vid, detectTs);
            const rawFace = result.faceLandmarks?.[0];

            if (rawFace && rawFace.length >= 468) {
              // Apply One-Euro adaptive filter for smooth, lag-free FaceID-style tracking
              const smoothed = filterRef.current.filter(rawFace, detectTs);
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

              // Canonical object-fit: cover projection transform from normalized video -> CSS canvas pixels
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
                angleRef.current,
                lightingCacheRef.current.brightnessRaw,
                pixelCacheRef.current.metrics,
                vid.videoWidth,
                vid.videoHeight,
              );
              if (isMirrored) {
                bio.pose.yawDeg = -bio.pose.yawDeg;
                bio.pose.rollDeg = -bio.pose.rollDeg;
              }

              lastFrameDataRef.current = { landmarks: smoothed, biometrics: bio };

              // One-time diagnostic log for pixel-alignment verification
              if (!loggedAlignOnceRef.current) {
                loggedAlignOnceRef.current = true;
                const p468 = screenPts[LM.IRIS_L];
                const p473 = screenPts[LM.IRIS_R];
                const p1 = screenPts[LM.NOSE_TIP];
                const p152 = screenPts[LM.ME];
                console.info('[3D-Align]', {
                  video: `${vid.videoWidth}x${vid.videoHeight}`,
                  view: `${viewW}x${viewH}`,
                  dpr,
                  scale: Number(tx.scale.toFixed(3)),
                  offset: `${tx.offsetX.toFixed(1)}, ${tx.offsetY.toFixed(1)}`,
                  isMirrored,
                  landmarksCount: smoothed.length,
                  iris468: p468 ? `${Math.round(p468.x)},${Math.round(p468.y)}` : 'n/a',
                  iris473: p473 ? `${Math.round(p473.x)},${Math.round(p473.y)}` : 'n/a',
                  nose1: `${Math.round(p1.x)},${Math.round(p1.y)}`,
                  chin152: `${Math.round(p152.x)},${Math.round(p152.y)}`,
                });
              }

              const check =
                modeRef.current === 'trainer'
                  ? checkStrictTrainerPose(bio)
                  : checkTargetPose(angleRef.current, bio);

              const primaryColor = check.ok
                ? 'rgba(52, 211, 153, 0.9)'
                : check.severe
                  ? 'rgba(244, 63, 94, 0.92)'
                  : 'rgba(245, 158, 11, 0.85)';
              const softColor = check.ok ? 'rgba(52, 211, 153, 0.42)' : check.severe ? 'rgba(244, 63, 94, 0.38)' : 'rgba(254, 240, 138, 0.35)';

              // 1) Dense depth-tinted official MediaPipe 3D tesselation
              if (showTesselationRef.current) {
                strokeDepthTesselation(ctx, smoothed, screenPts, connectors.tesselation, check.ok);
              }

              // 2) Official MediaPipe anatomical contours
              strokeConnections(ctx, screenPts, connectors.faceOval, softColor, 1.3);
              strokeConnections(ctx, screenPts, connectors.leftEyebrow, softColor, 1.4);
              strokeConnections(ctx, screenPts, connectors.rightEyebrow, softColor, 1.4);
              strokeConnections(ctx, screenPts, connectors.lips, 'rgba(251, 113, 133, 0.6)', 1.25);
              strokeConnections(ctx, screenPts, connectors.leftEye, 'rgba(56, 189, 248, 0.85)', 1.45);
              strokeConnections(ctx, screenPts, connectors.rightEye, 'rgba(56, 189, 248, 0.85)', 1.45);
              strokeConnections(ctx, screenPts, connectors.leftIris, 'rgba(125, 211, 252, 0.9)', 1.2);
              strokeConnections(ctx, screenPts, connectors.rightIris, 'rgba(125, 211, 252, 0.9)', 1.2);

              // Crisp nose bridge/base & lower jaw contour (Go -> Menton -> Go)
              strokeChain(ctx, screenPts, HUD_CONTOURS.noseBridge, 'rgba(254, 240, 138, 0.65)', 1.25);
              strokeChain(ctx, screenPts, HUD_CONTOURS.noseBase, 'rgba(254, 240, 138, 0.5)', 1.1);
              strokeChain(ctx, screenPts, HUD_CONTOURS.jawlineLowerLeft, primaryColor, 2.2);
              strokeChain(ctx, screenPts, HUD_CONTOURS.jawlineLowerRight, primaryColor, 2.2);

              // 3) Facial symmetry axis (10 -> 168 -> 1 -> 2 -> 152) & real-landmark thirds lines
              const topP = screenPts[LM.TR];
              const gP = screenPts[LM.NASION];
              const snP = screenPts[LM.SN];
              const meP = screenPts[LM.ME];
              const zyL = screenPts[LM.ZY_L];
              const zyR = screenPts[LM.ZY_R];

              ctx.save();
              ctx.setLineDash([4, 4]);
              ctx.lineWidth = 1;
              ctx.strokeStyle = 'rgba(254, 240, 138, 0.38)';
              // Vertical midline
              ctx.beginPath();
              ctx.moveTo(topP.x, topP.y);
              ctx.lineTo(meP.x, meP.y);
              ctx.stroke();

              // Horizontal facial thirds aligned to exact span of Zy-Zy
              const spanMinX = Math.min(zyL.x, zyR.x) - 10;
              const spanMaxX = Math.max(zyL.x, zyR.x) + 10;
              for (const pt of [topP, gP, snP, meP]) {
                ctx.beginPath();
                ctx.moveTo(spanMinX, pt.y);
                ctx.lineTo(spanMaxX, pt.y);
                ctx.stroke();
              }

              // Zygomatic width (Zy-Zy) faint reference line
              ctx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
              ctx.beginPath();
              ctx.moveTo(zyL.x, zyL.y);
              ctx.lineTo(zyR.x, zyR.y);
              ctx.stroke();
              ctx.restore();

              // 4) Canthal tilt vectors (En -> Ex) with live degree readouts
              const exL = screenPts[LM.EX_L];
              const enL = screenPts[LM.EN_L];
              const enR = screenPts[LM.EN_R];
              const exR = screenPts[LM.EX_R];
              ctx.save();
              ctx.strokeStyle = '#38BDF8';
              ctx.lineWidth = 1.9;
              ctx.beginPath();
              ctx.moveTo(exL.x, exL.y);
              ctx.lineTo(enL.x, enL.y);
              ctx.moveTo(enR.x, enR.y);
              ctx.lineTo(exR.x, exR.y);
              ctx.stroke();

              ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
              ctx.fillStyle = bio.canthalValid === false ? '#FB7185' : '#BAE6FD';
              const lTxt = bio.canthalValid === false ? 'БЛОК' : `${bio.canthalTiltLeftDeg > 0 ? '+' : ''}${bio.canthalTiltLeftDeg}°`;
              const rTxt = bio.canthalValid === false ? 'БЛОК' : `${bio.canthalTiltRightDeg > 0 ? '+' : ''}${bio.canthalTiltRightDeg}°`;
              const leftLabelPt = isMirrored ? exR : exL;
              const rightLabelPt = isMirrored ? exL : exR;
              ctx.fillText(lTxt, leftLabelPt.x - 28, leftLabelPt.y - 8);
              ctx.fillText(rTxt, rightLabelPt.x + 6, rightLabelPt.y - 8);
              ctx.restore();

              // 5) Exact iris center crosshairs (468 / 473) + canonical points (1, 152, Zy, Go)
              const idsMode = showLandmarkIdsRef.current;
              if (screenPts[LM.IRIS_L]) {
                drawTinyCrosshair(ctx, screenPts[LM.IRIS_L], '#7DD3FC', 4, idsMode ? '468' : undefined);
              }
              if (screenPts[LM.IRIS_R]) {
                drawTinyCrosshair(ctx, screenPts[LM.IRIS_R], '#7DD3FC', 4, idsMode ? '473' : undefined);
              }
              drawTinyCrosshair(ctx, screenPts[LM.NOSE_TIP], '#FEF08A', 3, idsMode ? '1' : undefined);
              drawTinyCrosshair(ctx, screenPts[LM.ME], check.ok ? '#34D399' : '#FB7185', 3.5, idsMode ? '152' : undefined);

              for (const id of [LM.ZY_L, LM.ZY_R, LM.GO_L, LM.GO_R] as const) {
                const pt = screenPts[id];
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, 2.8, 0, Math.PI * 2);
                ctx.fillStyle = primaryColor;
                ctx.fill();
                if (idsMode) {
                  ctx.font = 'bold 9px ui-monospace, Menlo, monospace';
                  ctx.fillStyle = '#FEF08A';
                  ctx.fillText(String(id), pt.x + 5, pt.y + 3);
                }
              }

              // 6) AR Trainer mode: strictly jaw-anchored lymph drainage flow
              if (modeRef.current === 'trainer') {
                drawAnchoredLymphFlow(ctx, screenPts, detectTs / 1500);
              }

              // 7) Auto-capture hold timer in scan modes
              if (modeRef.current !== 'trainer' && check.ok && !capturingLockRef.current) {
                if (greenSinceRef.current === null) greenSinceRef.current = detectTs;
                const held = detectTs - greenSinceRef.current;
                const pct = Math.min(100, Math.round((held / HOLD_TO_CAPTURE_MS) * 100));
                if (detectTs - lastHudUpdateRef.current > 60) {
                  setHoldPct(pct);
                }
                if (held >= HOLD_TO_CAPTURE_MS) {
                  void captureFnRef.current();
                }
              } else {
                greenSinceRef.current = null;
                if (detectTs - lastHudUpdateRef.current > 90) {
                  setHoldPct(0);
                }
              }

              // Throttle React HUD state updates to ~10 Hz
              if (detectTs - lastHudUpdateRef.current > 100) {
                lastHudUpdateRef.current = detectTs;
                setLiveMetrics(bio);
                setPoseOk(check.ok);
                setPoseHint(check.hint);
                setAlignInfo(`${vid.videoWidth}×${vid.videoHeight} → ${viewW}×${viewH} (dpr ${dpr})`);
              }
            } else {
              lastFrameDataRef.current = null;
              greenSinceRef.current = null;
              filterRef.current.reset();
              if (detectTs - lastHudUpdateRef.current > 150) {
                lastHudUpdateRef.current = detectTs;
                setLiveMetrics(null);
                setPoseOk(false);
                setHoldPct(0);
                setPoseHint('Лицо не обнаружено — встаньте в центр кадра');
              }
            }
          }
        }

        // Schedule next frame via requestVideoFrameCallback (fallback to rAF)
        const v = videoRef.current;
        if (v && typeof v.requestVideoFrameCallback === 'function') {
          vfcRef.current = v.requestVideoFrameCallback((t) => renderFrame(t));
        } else {
          rafRef.current = requestAnimationFrame((t) => renderFrame(t));
        }
      };

      if (typeof video.requestVideoFrameCallback === 'function') {
        vfcRef.current = video.requestVideoFrameCallback((t) => renderFrame(t));
      } else {
        rafRef.current = requestAnimationFrame((t) => renderFrame(t));
      }
    };

    void init().catch((err: unknown) => {
      if (cancelled) return;
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Доступ к камере отклонён. Разрешите камеру в браузере или загрузите готовое фото.'
          : err instanceof Error
            ? err.message
            : 'Не удалось запустить 3D-сканер.';
      setErrorMsg(msg);
      setStatus('error');
      stopEverything();
    });

    return () => {
      cancelled = true;
      stopEverything();
    };
  }, [open, facingMode, stopEverything]);

  // AR Trainer Chin Tucks timer
  useEffect(() => {
    if (!open || mode !== 'trainer' || !trainerRunning) return;
    const timer = window.setInterval(() => {
      setTrainerSec((prev) => {
        if (prev + 1 >= 5) {
          setTrainerReps((r) => r + 1);
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, mode, trainerRunning]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="3D Live Camera Face Scanner"
    >
      <div className="relative w-full max-w-4xl rounded-2xl border border-amber-500/45 bg-[#120E0A] text-[#FFFBEB] overflow-hidden shadow-[0_0_60px_-12px_rgba(245,158,11,0.45)] flex flex-col max-h-[95vh]">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-amber-500/25 bg-[#18120C]">
          <div className="flex items-center gap-2">
            <ScanFace className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            <span className="font-display text-sm sm:text-base font-extrabold uppercase tracking-wide text-[#FEF08A]">
              3D Live Scanner · 478 Points
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'quick', label: 'Быстрый (Фас)' },
                { id: 'full3d', label: 'Полный 3D (3 угла)' },
                { id: 'trainer', label: 'AR-тренер' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setStepIdx(0);
                  setCaptured([]);
                  setHoldPct(0);
                  greenSinceRef.current = null;
                  setTrainerRunning(false);
                  setTrainerSec(0);
                }}
                className={`px-2.5 py-1 rounded-lg border font-mono text-[10.5px] font-bold cursor-pointer transition-colors ${
                  mode === tab.id
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                    : 'border-white/10 text-amber-200/70 hover:border-amber-400/40'
                }`}
              >
                {tab.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setShowTesselation((v) => !v)}
              title="Показать/скрыть 3D-сетку (Tesselation)"
              className={`p-1.5 rounded-lg border cursor-pointer ${
                showTesselation ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200' : 'border-white/15 text-amber-200/70'
              }`}
            >
              <Grid3x3 size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setShowLandmarkIds((v) => !v)}
              title="Подписать ключевые точки (468, 473, 1, 152, Zy, Go)"
              className={`px-1.5 py-1 rounded-lg border font-mono text-[10px] font-bold cursor-pointer ${
                showLandmarkIds ? 'border-sky-400/60 bg-sky-500/20 text-sky-200' : 'border-white/15 text-amber-200/70'
              }`}
            >
              ID
            </button>
            <button
              type="button"
              onClick={() => setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))}
              title="Переключить камеру"
              className="p-1.5 rounded-lg border border-white/15 hover:border-amber-400/50 text-amber-200 cursor-pointer"
            >
              <FlipHorizontal2 size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                stopEverything();
                onClose();
              }}
              aria-label="Закрыть сканер"
              className="p-1.5 rounded-lg border border-white/15 hover:border-rose-400/60 text-amber-200 hover:text-rose-300 cursor-pointer"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Pixel-synchronized viewport: BOTH video and canvas occupy exact same box (no drift!) */}
        <div
          ref={viewportRef}
          className="relative w-full bg-black min-h-[360px] h-[58vh] max-h-[640px] overflow-hidden"
        >
          <video
            ref={videoRef}
            playsInline
            muted
            className={`absolute inset-0 w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
          />
          {/* Canvas is NEVER CSS-flipped or object-cover scaled; projection math handles exact cover + mirror */}
          <canvas
            ref={overlayRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          {/* Capture flash */}
          {flashActive && (
            <div className="absolute inset-0 bg-emerald-200/50 pointer-events-none" aria-hidden="true" />
          )}

          {/* Subtle alignment HUD frame ring */}
          {status === 'ready' && (
            <div
              className={`pointer-events-none absolute inset-6 sm:inset-10 rounded-3xl border transition-colors ${
                poseOk ? 'border-emerald-400/35' : 'border-amber-400/18'
              }`}
              aria-hidden="true"
            />
          )}

          {status === 'loading' && (
            <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" aria-hidden="true" />
              <div className="font-mono text-xs text-[#FEF08A]">
                Загрузка камеры и 3D-модели MediaPipe (CDN)…
              </div>
              <div className="text-[11px] text-amber-200/60 max-w-sm">
                Первый запуск подгружает WASM и модель 478 точек в кэш браузера. Видео остаётся локально на вашем устройстве.
              </div>
            </div>
          )}

          {status === 'saving' && (
            <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" aria-hidden="true" />
              <div className="font-mono text-xs text-emerald-300">
                Сохранение 3D-снимков и координат в IndexedDB…
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className="absolute inset-0 bg-[#120E0A]/95 flex flex-col items-center justify-center gap-4 p-6 text-center">
              <ShieldAlert className="w-10 h-10 text-amber-400" aria-hidden="true" />
              <div className="space-y-1 max-w-md">
                <div className="font-display text-base font-bold text-white">Камера недоступна</div>
                <p className="text-xs text-amber-100/80 leading-relaxed">{errorMsg}</p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {onFallbackUpload && (
                  <button
                    type="button"
                    onClick={() => {
                      stopEverything();
                      onClose();
                      onFallbackUpload();
                    }}
                    className="ng-bio-btn px-4 py-2 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Upload size={14} aria-hidden="true" />
                    Загрузить готовое фото
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    stopEverything();
                    onClose();
                  }}
                  className="px-4 py-2 rounded-xl border border-white/20 text-xs font-semibold cursor-pointer"
                >
                  Закрыть
                </button>
              </div>
            </div>
          )}

          {/* Live HUD Mini-Badges */}
          {status === 'ready' && liveMetrics && (
            <>
              <div className="absolute top-3 left-3 flex flex-wrap gap-1.5 pointer-events-none font-mono text-[10px]">
                <span className="px-2 py-1 rounded bg-black/70 border border-amber-400/40 text-amber-100">
                  YAW {liveMetrics.pose.yawDeg}° · PITCH {liveMetrics.pose.pitchDeg}° · ROLL {liveMetrics.pose.rollDeg}°
                </span>
                <span className="px-2 py-1 rounded bg-black/70 border border-emerald-400/40 text-emerald-200">
                  FWHR {liveMetrics.fwhr}
                </span>
                <span
                  className={`px-2 py-1 rounded bg-black/70 border ${
                    liveMetrics.canthalValid === false
                      ? 'border-rose-400/60 text-rose-300'
                      : 'border-sky-400/40 text-sky-200'
                  }`}
                >
                  {liveMetrics.canthalValid === false
                    ? 'CANTHAL БЛОК (прищур/наклон)'
                    : `CANTHAL L ${liveMetrics.canthalTiltLeftDeg > 0 ? '+' : ''}${liveMetrics.canthalTiltLeftDeg}° / R ${liveMetrics.canthalTiltRightDeg > 0 ? '+' : ''}${liveMetrics.canthalTiltRightDeg}°`}
                </span>
              </div>
              <div className="absolute top-3 right-3 flex flex-col items-end gap-1.5 pointer-events-none font-mono text-[10px]">
                <span className="px-2 py-1 rounded bg-black/70 border border-emerald-400/40 text-emerald-200">
                  СИММЕТРИЯ {liveMetrics.symmetryPct}%
                </span>
                <span
                  className={`px-2 py-1 rounded bg-black/70 border ${
                    liveMetrics.lightingScore >= 48
                      ? 'border-emerald-400/40 text-emerald-200'
                      : 'border-rose-400/60 text-rose-300'
                  }`}
                >
                  Свет: {liveMetrics.lightingScore}% ({liveMetrics.brightnessRaw ?? Math.round((liveMetrics.lightingScore / 100) * 145)}/255)
                </span>
                {liveMetrics.dermalPixelScore !== undefined && (
                  <span
                    className={`px-2 py-1 rounded bg-black/70 border ${
                      liveMetrics.dermalPixelScore < 3.5
                        ? 'border-rose-400/60 text-rose-300'
                        : 'border-amber-400/40 text-amber-100'
                    }`}
                  >
                    КОЖА {liveMetrics.dermalPixelScore.toFixed(1)} · ОРБ {liveMetrics.orbitalPixelScore?.toFixed(1) ?? '—'}
                  </span>
                )}
                {liveMetrics.gonialAngleProfileDeg !== null && (
                  <span className="px-2 py-1 rounded bg-black/70 border border-amber-400/40 text-amber-100">
                    GO ~{liveMetrics.gonialAngleProfileDeg}°
                  </span>
                )}
              </div>
            </>
          )}

          {/* Bottom live guidance bar */}
          {status === 'ready' && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[92%] max-w-lg rounded-xl bg-black/78 border border-amber-500/35 px-3.5 py-2.5 backdrop-blur-md space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className={`font-semibold ${poseOk ? 'text-emerald-300' : 'text-[#FEF08A]'}`}>
                  {mode !== 'trainer' ? `[${stepIdx + 1}/${sequence.length} · ${ANGLE_TITLE[currentAngle]}] ` : '[AR-ТРЕНЕР] '}
                  {poseHint}
                </span>
                {mode !== 'trainer' && holdPct > 0 && (
                  <span className="font-mono text-[10px] font-bold text-emerald-300 tabular-nums">
                    {holdPct}%
                  </span>
                )}
              </div>
              {mode !== 'trainer' && (
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-100 ${poseOk ? 'bg-emerald-400' : 'bg-amber-400'}`}
                    style={{ width: `${holdPct}%` }}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
                <span className={liveMetrics?.distanceWarning ? 'text-amber-300' : 'text-emerald-300/75'}>
                  {liveMetrics?.distanceWarning ? `⚠ ${liveMetrics.distanceWarning}` : 'Дистанция OK · 478 точек · One-Euro'}
                </span>
                {showLandmarkIds && alignInfo && (
                  <span className="text-sky-300/80">{alignInfo}</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-4 py-3 border-t border-amber-500/25 bg-[#18120C] flex flex-wrap items-center justify-between gap-3">
          {mode === 'trainer' ? (
            <div className="flex flex-wrap items-center justify-between gap-3 w-full">
              <div className="flex items-center gap-3 text-xs">
                <Activity size={16} className="text-emerald-400 shrink-0" aria-hidden="true" />
                <div>
                  <div className="font-bold text-white">Chin Tucks & лимфодренаж (5 сек удержание)</div>
                  <div className="font-mono text-[11px] text-amber-200/75">
                    Удержание: <strong className="text-emerald-300">{trainerSec}/5 с</strong> · Повторы:{' '}
                    <strong className="text-[#FEF08A]">{trainerReps}</strong>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTrainerRunning((r) => !r)}
                  className="ng-bio-btn px-3.5 py-2 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Play size={13} aria-hidden="true" />
                  {trainerRunning ? 'Пауза' : 'Старт таймера'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTrainerRunning(false);
                    setTrainerSec(0);
                    setTrainerReps(0);
                  }}
                  className="px-3 py-2 rounded-xl border border-white/15 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  Сброс
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 text-xs text-amber-100/80">
                {sequence.map((ang, i) => {
                  const done = i < captured.length;
                  const active = i === stepIdx;
                  return (
                    <span
                      key={ang}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border font-mono text-[10px] ${
                        done
                          ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                          : active
                            ? 'border-amber-400 bg-amber-500/15 text-[#FEF08A]'
                            : 'border-white/10 text-amber-200/45'
                      }`}
                    >
                      {done ? <CheckCircle2 size={11} aria-hidden="true" /> : <Camera size={11} aria-hidden="true" />}
                      {ANGLE_TITLE[ang]}
                    </span>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={status !== 'ready' || !liveMetrics}
                  onClick={() => void captureCurrentFrame()}
                  className="ng-bio-btn px-4 py-2 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Sparkles size={14} aria-hidden="true" />
                  Снять вручную ({ANGLE_TITLE[currentAngle]})
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
