import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  FlipHorizontal2,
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
  compactLandmarks,
  computeBiometrics3D,
  computeFrameLighting,
  createVideoFaceLandmarker,
  type Biometrics3D,
  type Point3D,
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

function checkTargetPose(angle: ScanAngleMode, b: Biometrics3D): { ok: boolean; hint: string } {
  if (b.faceScale > 0.78) {
    return { ok: false, hint: 'Отодвиньтесь дальше (широкоугольное искажение)' };
  }
  if (b.faceScale < 0.26) {
    return { ok: false, hint: 'Подойдите немного ближе' };
  }
  if (b.lightingScore < 34) {
    return { ok: false, hint: 'Добавьте фронтальный свет' };
  }
  if (angle === 'front') {
    if (Math.abs(b.pose.yawDeg) > 12) return { ok: false, hint: b.pose.yawDeg > 0 ? 'Поверните лицо чуть левее' : 'Поверните лицо чуть правее' };
    if (Math.abs(b.pose.pitchDeg) > 14) return { ok: false, hint: b.pose.pitchDeg > 0 ? 'Чуть опустите подбородок' : 'Чуть поднимите подбородок' };
    if (Math.abs(b.pose.rollDeg) > 9) return { ok: false, hint: 'Выровняйте голову по горизонтали' };
    return { ok: true, hint: 'Идеально! Держите позицию…' };
  }
  if (angle === 'left') {
    if (b.pose.yawDeg > -28) return { ok: false, hint: 'Поверните голову влево (35–60°)' };
    if (b.pose.yawDeg < -78) return { ok: false, hint: 'Слишком сильный поворот — чуть вернитесь' };
    return { ok: true, hint: 'Профиль слева зафиксирован…' };
  }
  if (b.pose.yawDeg < 28) return { ok: false, hint: 'Поверните голову вправо (35–60°)' };
  if (b.pose.yawDeg > 78) return { ok: false, hint: 'Слишком сильный поворот — чуть вернитесь' };
  return { ok: true, hint: 'Профиль справа зафиксирован…' };
}

function drawContour(
  ctx: CanvasRenderingContext2D,
  pts: readonly Point3D[],
  indices: readonly number[],
  w: number,
  h: number,
  strokeStyle: string,
  lineWidth: number,
  close = false,
) {
  if (indices.length < 2) return;
  ctx.beginPath();
  for (let i = 0; i < indices.length; i += 1) {
    const p = pts[indices[i]];
    if (!p) continue;
    const x = p.x * w;
    const y = p.y * h;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  if (close) ctx.closePath();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function drawLymphFlow(
  ctx: CanvasRenderingContext2D,
  pts: readonly Point3D[],
  w: number,
  h: number,
  phase: number,
) {
  const paths: Array<[Point3D, Point3D, Point3D]> = [
    [
      { x: pts[LM.POG].x, y: pts[LM.POG].y, z: 0 },
      { x: pts[LM.GO_L].x, y: pts[LM.GO_L].y, z: 0 },
      { x: pts[LM.GO_L].x + (pts[LM.ME].x - pts[LM.GO_L].x) * 0.25, y: Math.min(0.96, pts[LM.ME].y + 0.2), z: 0 },
    ],
    [
      { x: pts[LM.POG].x, y: pts[LM.POG].y, z: 0 },
      { x: pts[LM.GO_R].x, y: pts[LM.GO_R].y, z: 0 },
      { x: pts[LM.GO_R].x + (pts[LM.ME].x - pts[LM.GO_R].x) * 0.25, y: Math.min(0.96, pts[LM.ME].y + 0.2), z: 0 },
    ],
  ];

  ctx.save();
  for (const [p0, p1, p2] of paths) {
    ctx.beginPath();
    ctx.moveTo(p0.x * w, p0.y * h);
    ctx.lineTo(p1.x * w, p1.y * h);
    ctx.lineTo(p2.x * w, p2.y * h);
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -phase * 48;
    ctx.stroke();

    // Moving luminous droplet dot along the path
    const t = phase % 1;
    const ax = t < 0.5 ? p0.x + (p1.x - p0.x) * (t * 2) : p1.x + (p2.x - p1.x) * ((t - 0.5) * 2);
    const ay = t < 0.5 ? p0.y + (p1.y - p0.y) * (t * 2) : p1.y + (p2.y - p1.y) * ((t - 0.5) * 2);
    ctx.beginPath();
    ctx.setLineDash([]);
    ctx.arc(ax * w, ay * h, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#34D399';
    ctx.shadowColor = '#34D399';
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;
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
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'saving'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [stepIdx, setStepIdx] = useState(0);
  const [captured, setCaptured] = useState<Captured3DFrame[]>([]);
  const [liveMetrics, setLiveMetrics] = useState<Biometrics3D | null>(null);
  const [poseHint, setPoseHint] = useState('Наведите лицо в центр рамки');
  const [poseOk, setPoseOk] = useState(false);
  const [holdPct, setHoldPct] = useState(0);
  const [flashActive, setFlashActive] = useState(false);

  // AR Trainer state (Chin Tucks timer)
  const [trainerRunning, setTrainerRunning] = useState(false);
  const [trainerSec, setTrainerSec] = useState(0);
  const [trainerReps, setTrainerReps] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameDataRef = useRef<{ landmarks: readonly Point3D[]; biometrics: Biometrics3D } | null>(null);
  const greenSinceRef = useRef<number | null>(null);
  const capturingLockRef = useRef(false);
  const lastVideoTimeRef = useRef(-1);
  const lastHudUpdateRef = useRef(0);
  const lightingCacheRef = useRef({ lightingScore: 72, contrastScore: 52, ts: 0 });

  const sequence = SEQUENCE_FOR_MODE[mode];
  const currentAngle = sequence[Math.min(stepIdx, sequence.length - 1)] ?? 'front';

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setStepIdx(0);
      setCaptured([]);
      setErrorMsg('');
      greenSinceRef.current = null;
      setHoldPct(0);
      capturingLockRef.current = false;
    }
  }, [open, initialMode]);

  const stopEverything = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (landmarkerRef.current) {
      landmarkerRef.current.close();
      landmarkerRef.current = null;
    }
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
        capCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9),
      );
      if (!blob) return;

      // Mirror X coordinates when saving a mirrored front-camera frame so saved landmarks align with the saved JPEG!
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

  // Ref wrapper for auto-capture inside rAF loop
  const captureFnRef = useRef(captureCurrentFrame);
  useEffect(() => {
    captureFnRef.current = captureCurrentFrame;
  }, [captureCurrentFrame]);

  const modeRef = useRef(mode);
  const angleRef = useRef(currentAngle);
  const facingRef = useRef(facingMode);
  useEffect(() => {
    modeRef.current = mode;
    angleRef.current = currentAngle;
    facingRef.current = facingMode;
  }, [mode, currentAngle, facingMode]);

  useEffect(() => {
    if (!open) {
      stopEverything();
      return;
    }

    let cancelled = false;
    setStatus('loading');
    setErrorMsg('');

    const init = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Браузер не поддерживает доступ к камере. Используйте загрузку фото.');
      }

      const [stream, landmarker] = await Promise.all([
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
        landmarker.close();
        return;
      }

      streamRef.current = stream;
      landmarkerRef.current = landmarker;

      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();

      if (cancelled) return;
      setStatus('ready');

      const sampleCanvas = sampleCanvasRef.current ?? document.createElement('canvas');
      sampleCanvas.width = 64;
      sampleCanvas.height = 64;
      sampleCanvasRef.current = sampleCanvas;

      const loop = (now: number) => {
        if (cancelled) return;
        const vid = videoRef.current;
        const canvas = overlayRef.current;
        const lm = landmarkerRef.current;

        if (vid && canvas && lm && vid.readyState >= 2 && vid.videoWidth > 0) {
          if (canvas.width !== vid.videoWidth || canvas.height !== vid.videoHeight) {
            canvas.width = vid.videoWidth;
            canvas.height = vid.videoHeight;
          }
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const w = canvas.width;
            const h = canvas.height;
            ctx.clearRect(0, 0, w, h);

            if (vid.currentTime !== lastVideoTimeRef.current) {
              lastVideoTimeRef.current = vid.currentTime;

              // Update lighting stats every ~600ms
              if (now - lightingCacheRef.current.ts > 600) {
                const sctx = sampleCanvas.getContext('2d');
                if (sctx) {
                  sctx.drawImage(vid, 0, 0, 64, 64);
                  const light = computeFrameLighting(sctx, 64, 64);
                  lightingCacheRef.current = { ...light, ts: now };
                }
              }

              const result = lm.detectForVideo(vid, now);
              const face = result.faceLandmarks?.[0];

              if (face && face.length >= 468) {
                const mirrored = facingRef.current === 'user';
                const drawPts: Point3D[] = mirrored
                  ? face.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z }))
                  : face;

                const matrix = result.facialTransformationMatrixes?.[0]?.data;
                const cats = result.faceBlendshapes?.[0]?.categories;
                const bio = computeBiometrics3D(
                  face,
                  matrix,
                  cats,
                  lightingCacheRef.current.lightingScore,
                  lightingCacheRef.current.contrastScore,
                  angleRef.current,
                );
                // Invert yaw label visually if mirrored user camera
                if (mirrored) {
                  bio.pose.yawDeg = -bio.pose.yawDeg;
                  bio.pose.rollDeg = -bio.pose.rollDeg;
                }

                lastFrameDataRef.current = { landmarks: face, biometrics: bio };

                const check =
                  modeRef.current === 'trainer'
                    ? {
                        ok:
                          Math.abs(bio.pose.pitchDeg) <= 10 &&
                          Math.abs(bio.pose.yawDeg) <= 12 &&
                          Math.abs(bio.pose.rollDeg) <= 8,
                        hint:
                          Math.abs(bio.pose.pitchDeg) > 10
                            ? bio.pose.pitchDeg > 0
                              ? 'Лёгкий Chin Tuck: опустите подбородок'
                              : 'Не опускайте голову слишком низко'
                            : 'Ось шеи ровная — удерживайте 5 сек',
                      }
                    : checkTargetPose(angleRef.current, bio);

                const primaryColor = check.ok ? 'rgba(52, 211, 153, 0.85)' : 'rgba(245, 158, 11, 0.72)';
                const softColor = check.ok ? 'rgba(52, 211, 153, 0.35)' : 'rgba(254, 240, 138, 0.28)';

                // Draw Cyber-HUD contours
                drawContour(ctx, drawPts, HUD_CONTOURS.faceOval, w, h, softColor, 1.3, true);
                drawContour(ctx, drawPts, HUD_CONTOURS.jawline, w, h, primaryColor, 2.2);
                drawContour(ctx, drawPts, HUD_CONTOURS.cheekLeft, w, h, softColor, 1.2);
                drawContour(ctx, drawPts, HUD_CONTOURS.cheekRight, w, h, softColor, 1.2);
                drawContour(ctx, drawPts, HUD_CONTOURS.leftEye, w, h, 'rgba(56, 189, 248, 0.75)', 1.4, true);
                drawContour(ctx, drawPts, HUD_CONTOURS.rightEye, w, h, 'rgba(56, 189, 248, 0.75)', 1.4, true);
                drawContour(ctx, drawPts, HUD_CONTOURS.leftBrow, w, h, softColor, 1.3);
                drawContour(ctx, drawPts, HUD_CONTOURS.rightBrow, w, h, softColor, 1.3);
                drawContour(ctx, drawPts, HUD_CONTOURS.midline, w, h, 'rgba(254, 240, 138, 0.4)', 1.1);

                // Draw facial thirds horizontal guides
                const thirdIds = [LM.TR, LM.G, LM.SN, LM.ME];
                ctx.save();
                ctx.setLineDash([4, 4]);
                ctx.strokeStyle = 'rgba(254, 240, 138, 0.38)';
                ctx.lineWidth = 1;
                const spanLeft = drawPts[LM.ZY_L].x * w;
                const spanRight = drawPts[LM.ZY_R].x * w;
                for (const id of thirdIds) {
                  const y = drawPts[id].y * h;
                  ctx.beginPath();
                  ctx.moveTo(spanLeft, y);
                  ctx.lineTo(spanRight, y);
                  ctx.stroke();
                }
                ctx.restore();

                // Canthal vector lines
                ctx.beginPath();
                ctx.moveTo(drawPts[LM.EX_L].x * w, drawPts[LM.EX_L].y * h);
                ctx.lineTo(drawPts[LM.EN_L].x * w, drawPts[LM.EN_L].y * h);
                ctx.moveTo(drawPts[LM.EN_R].x * w, drawPts[LM.EN_R].y * h);
                ctx.lineTo(drawPts[LM.EX_R].x * w, drawPts[LM.EX_R].y * h);
                ctx.strokeStyle = '#38BDF8';
                ctx.lineWidth = 1.8;
                ctx.stroke();

                // Key anchor dots
                for (const id of [LM.ZY_L, LM.ZY_R, LM.GO_L, LM.GO_R, LM.POG, LM.ME, LM.NOSE_TIP]) {
                  const pt = drawPts[id];
                  ctx.beginPath();
                  ctx.arc(pt.x * w, pt.y * h, 3, 0, Math.PI * 2);
                  ctx.fillStyle = check.ok ? '#34D399' : '#FEF08A';
                  ctx.fill();
                }

                // AR Lymph Drainage arrows in Trainer mode
                if (modeRef.current === 'trainer') {
                  drawLymphFlow(ctx, drawPts, w, h, now / 1600);
                }

                // Auto-capture timer in scan modes
                if (modeRef.current !== 'trainer' && check.ok && !capturingLockRef.current) {
                  if (greenSinceRef.current === null) greenSinceRef.current = now;
                  const held = now - greenSinceRef.current;
                  const pct = Math.min(100, Math.round((held / HOLD_TO_CAPTURE_MS) * 100));
                  if (now - lastHudUpdateRef.current > 60) {
                    setHoldPct(pct);
                  }
                  if (held >= HOLD_TO_CAPTURE_MS) {
                    void captureFnRef.current();
                  }
                } else {
                  greenSinceRef.current = null;
                  if (now - lastHudUpdateRef.current > 90) {
                    setHoldPct(0);
                  }
                }

                // Throttle React HUD state updates to ~10 Hz
                if (now - lastHudUpdateRef.current > 100) {
                  lastHudUpdateRef.current = now;
                  setLiveMetrics(bio);
                  setPoseOk(check.ok);
                  setPoseHint(check.hint);
                }
              } else {
                lastFrameDataRef.current = null;
                greenSinceRef.current = null;
                if (now - lastHudUpdateRef.current > 150) {
                  lastHudUpdateRef.current = now;
                  setLiveMetrics(null);
                  setPoseOk(false);
                  setHoldPct(0);
                  setPoseHint('Лицо не обнаружено — встаньте в центр кадра');
                }
              }
            }
          }
        }

        rafRef.current = requestAnimationFrame(loop);
      };

      rafRef.current = requestAnimationFrame(loop);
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

        {/* Viewport */}
        <div className="relative flex-1 bg-black min-h-[340px] sm:min-h-[440px] flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover max-h-[62vh] ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
          />
          <canvas
            ref={overlayRef}
            className="absolute inset-0 w-full h-full object-cover pointer-events-none max-h-[62vh]"
          />

          {/* Capture flash */}
          {flashActive && (
            <div className="absolute inset-0 bg-emerald-200/50 pointer-events-none" aria-hidden="true" />
          )}

          {/* Loading overlay */}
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
                <span className="px-2 py-1 rounded bg-black/70 border border-sky-400/40 text-sky-200">
                  CANTHAL L {liveMetrics.canthalTiltLeftDeg > 0 ? '+' : ''}{liveMetrics.canthalTiltLeftDeg}° / R {liveMetrics.canthalTiltRightDeg > 0 ? '+' : ''}{liveMetrics.canthalTiltRightDeg}°
                </span>
              </div>
              <div className="absolute top-3 right-3 flex flex-col items-end gap-1.5 pointer-events-none font-mono text-[10px]">
                <span className="px-2 py-1 rounded bg-black/70 border border-emerald-400/40 text-emerald-200">
                  СИММЕТРИЯ {liveMetrics.symmetryPct}%
                </span>
                <span
                  className={`px-2 py-1 rounded bg-black/70 border ${
                    liveMetrics.lightingScore >= 50
                      ? 'border-emerald-400/40 text-emerald-200'
                      : 'border-amber-400/50 text-amber-200'
                  }`}
                >
                  СВЕТ {liveMetrics.lightingScore}%
                </span>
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
              {liveMetrics?.distanceWarning && (
                <div className="text-[10.5px] font-mono text-amber-300">
                  ⚠ {liveMetrics.distanceWarning}
                </div>
              )}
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
