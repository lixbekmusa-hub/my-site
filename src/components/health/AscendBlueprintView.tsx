import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Crosshair,
  Scissors,
  Sliders,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  HUD_CONTOURS,
  LM,
  ZONE_ANCHORS,
  computeProjectionTransform,
  expandLandmarks,
  projectLandmarkToCanvas,
  type Biometrics3D,
  type DeficiencyZoneId,
  type Point3D,
} from '../../services/faceBiometrics3D';
import type { DeficiencyZoneItem, FaceAuditRecord } from './healthStorage';

interface AscendBlueprintViewProps {
  audit: FaceAuditRecord;
  previousAudit?: FaceAuditRecord;
  photoUrl?: string;
  landmarks?: ReadonlyArray<readonly [number, number, number]>;
}

const PRIORITY_STYLE = {
  critical: { border: 'border-rose-400/60', bg: 'bg-rose-500/15', text: 'text-rose-200', dot: '#FB7185', label: 'КРИТИЧНО' },
  moderate: { border: 'border-amber-400/60', bg: 'bg-amber-500/15', text: 'text-amber-200', dot: '#F59E0B', label: 'СРЕДНЕ' },
  minor: { border: 'border-emerald-400/50', bg: 'bg-emerald-500/15', text: 'text-emerald-200', dot: '#34D399', label: 'НИЗКО' },
} as const;

const FALLBACK_ZONE_COORDS: Record<DeficiencyZoneId, { x: number; y: number }> = {
  orbital: { x: 0.38, y: 0.41 },
  midface_edema: { x: 0.64, y: 0.54 },
  jawline_ramus: { x: 0.32, y: 0.68 },
  chin_projection: { x: 0.5, y: 0.78 },
  neck_fhp: { x: 0.5, y: 0.88 },
  skin_dermal: { x: 0.5, y: 0.28 },
  asymmetry: { x: 0.68, y: 0.42 },
};

function zoneAnchorPos(zone: DeficiencyZoneId, pts: Point3D[] | null): { x: number; y: number } {
  if (!pts || pts.length < 468) return FALLBACK_ZONE_COORDS[zone];
  const indices = ZONE_ANCHORS[zone].indices;
  const idx = indices[0];
  const p = pts[idx];
  if (!p) return FALLBACK_ZONE_COORDS[zone];
  if (zone === 'neck_fhp') {
    return { x: p.x, y: Math.min(0.93, p.y + 0.08) };
  }
  return { x: p.x, y: p.y };
}

/**
 * Lightweight local Canvas soft-tissue displacement preview (zero paid APIs):
 * applies subtle radial buccal de-bloat narrowing, jawline lift & eye relaxation
 * scaled smoothly by `strength` (0..1).
 */
function renderPotentialPreview(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  pts: Point3D[] | null,
  strength: number,
  showVectors: boolean,
) {
  const maxW = 540;
  const ratio = img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 1.25;
  const cw = Math.min(maxW, img.naturalWidth || 420);
  const ch = Math.round(cw * ratio);
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(img, 0, 0, cw, ch);

  if (strength > 0.02 && pts && pts.length >= 468) {
    // Apply subtle slice-based horizontal de-bloat & vertical contour lift using the saved jawline landmarks
    const baseData = ctx.getImageData(0, 0, cw, ch);
    const outData = ctx.createImageData(cw, ch);
    const src = baseData.data;
    const dst = outData.data;

    const midX = pts[LM.NOSE_TIP].x * cw;
    const cheekL = pts[LM.BUCCAL_L];
    const cheekR = pts[LM.BUCCAL_R];
    const jawY = pts[LM.ME].y * ch;
    const topY = pts[LM.G].y * ch;
    const faceH = Math.max(40, jawY - topY);
    const faceW = Math.max(40, Math.abs(pts[LM.ZY_R].x - pts[LM.ZY_L].x) * cw);

    // Subtle displacements (max ~3.2% cheek inward shift, ~1.2% jaw lift)
    const bloatInward = 0.036 * faceW * strength;
    const jawLift = 0.014 * faceH * strength;

    for (let y = 0; y < ch; y += 1) {
      for (let x = 0; x < cw; x += 1) {
        let sx = x;
        let sy = y;

        // Cheek de-bloat radial pulls
        const dL = Math.hypot(x - cheekL.x * cw, y - cheekL.y * ch);
        const rCheek = faceW * 0.24;
        if (dL < rCheek) {
          const w = (1 - dL / rCheek) ** 2;
          sx -= bloatInward * w; // pulling sample outward shrinks visible cheek inward
        }
        const dR = Math.hypot(x - cheekR.x * cw, y - cheekR.y * ch);
        if (dR < rCheek) {
          const w = (1 - dR / rCheek) ** 2;
          sx += bloatInward * w;
        }

        // Subtle jaw/submental upward tuck below chin
        const jawCenterY = (pts[LM.GO_L].y + pts[LM.GO_R].y) * 0.5 * ch + faceH * 0.12;
        const dJawY = Math.abs(y - jawCenterY);
        const dJawX = Math.abs(x - midX);
        if (dJawY < faceH * 0.22 && dJawX < faceW * 0.52) {
          const w = (1 - dJawY / (faceH * 0.22)) * (1 - dJawX / (faceW * 0.52));
          sy += jawLift * w;
        }

        const ix = Math.max(0, Math.min(cw - 1, Math.round(sx)));
        const iy = Math.max(0, Math.min(ch - 1, Math.round(sy)));
        const sIdx = (iy * cw + ix) * 4;
        const dIdx = (y * cw + x) * 4;
        dst[dIdx] = src[sIdx];
        dst[dIdx + 1] = src[sIdx + 1];
        dst[dIdx + 2] = src[sIdx + 2];
        dst[dIdx + 3] = src[sIdx + 3];
      }
    }
    ctx.putImageData(outData, 0, 0);

    // Mild lighting/clarity polish simulating reduced puffiness/dullness
    ctx.save();
    ctx.fillStyle = `rgba(255, 250, 235, ${0.035 * strength})`;
    ctx.fillRect(0, 0, cw, ch);
    ctx.restore();
  }

  // Optional target vector arrows & subtle target contour
  if (showVectors && pts && pts.length >= 468) {
    ctx.save();
    ctx.beginPath();
    HUD_CONTOURS.jawline.forEach((idx, i) => {
      const p = pts[idx];
      const lift = strength * 0.008;
      if (i === 0) ctx.moveTo(p.x * cw, (p.y - lift) * ch);
      else ctx.lineTo(p.x * cw, (p.y - lift) * ch);
    });
    ctx.strokeStyle = `rgba(52, 211, 153, ${0.35 + strength * 0.5})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw inward de-bloat arrows at cheeks
    const drawArrow = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 2;
      ctx.stroke();
      const ang = Math.atan2(y2 - y1, x2 - x1);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - Math.cos(ang - 0.5) * 7, y2 - Math.sin(ang - 0.5) * 7);
      ctx.lineTo(x2 - Math.cos(ang + 0.5) * 7, y2 - Math.sin(ang + 0.5) * 7);
      ctx.closePath();
      ctx.fillStyle = '#34D399';
      ctx.fill();
    };

    const cL = pts[LM.BUCCAL_L];
    const cR = pts[LM.BUCCAL_R];
    drawArrow((cL.x - 0.05) * cw, cL.y * ch, (cL.x + 0.015) * cw, cL.y * ch);
    drawArrow((cR.x + 0.05) * cw, cR.y * ch, (cR.x - 0.015) * cw, cR.y * ch);
    // Subtle chin forward/up cue
    const me = pts[LM.ME];
    drawArrow(me.x * cw, (me.y + 0.045) * ch, me.x * cw, (me.y + 0.005) * ch);
    ctx.restore();
  }
}

function DeltaRow({
  label,
  current,
  prev,
  unit = '',
  lowerIsBetter = false,
}: {
  label: string;
  current: number;
  prev?: number;
  unit?: string;
  lowerIsBetter?: boolean;
}) {
  const hasPrev = typeof prev === 'number' && Number.isFinite(prev);
  const diff = hasPrev ? Math.round((current - prev) * 100) / 100 : 0;
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  const neutral = !hasPrev || Math.abs(diff) < 0.01;

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="font-mono text-[10px] uppercase tracking-wider text-amber-200/65 truncate">{label}</div>
        <div className="font-mono text-sm font-black tabular-nums text-white">
          {current}
          {unit}
        </div>
      </div>
      {!neutral && (
        <span
          className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded border font-mono text-[10px] font-bold tabular-nums ${
            good
              ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
              : 'border-rose-400/45 bg-rose-500/15 text-rose-300'
          }`}
        >
          {diff > 0 ? <TrendingUp size={11} aria-hidden="true" /> : <TrendingDown size={11} aria-hidden="true" />}
          {diff > 0 ? '+' : ''}
          {diff}
          {unit}
        </span>
      )}
    </div>
  );
}

export function AscendBlueprintView({
  audit,
  previousAudit,
  photoUrl,
  landmarks,
}: AscendBlueprintViewProps) {
  const pts = useMemo(() => (landmarks && landmarks.length >= 468 ? expandLandmarks(landmarks) : null), [landmarks]);
  const zones: DeficiencyZoneItem[] = audit.deficiencyZones ?? [];
  const [selectedZone, setSelectedZone] = useState<DeficiencyZoneId | null>(zones[0]?.zone ?? null);
  const [morphPct, setMorphPct] = useState(55);
  const [showVectors, setShowVectors] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapOverlayRef = useRef<HTMLCanvasElement | null>(null);
  const [mapLayout, setMapLayout] = useState({ natW: 0, natH: 0, viewW: 0, viewH: 0 });

  useEffect(() => {
    setSelectedZone(zones[0]?.zone ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audit.id]);

  // Keep interactive zone map container size synced for pixel-exact marker projection
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el) return;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      setMapLayout((prev) =>
        prev.viewW === Math.round(rect.width) && prev.viewH === Math.round(rect.height)
          ? prev
          : { ...prev, viewW: Math.round(rect.width), viewH: Math.round(rect.height) },
      );
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [photoUrl, zones.length]);

  const mapTransform = useMemo(() => {
    if (mapLayout.natW <= 0 || mapLayout.natH <= 0 || mapLayout.viewW <= 0 || mapLayout.viewH <= 0) {
      return null;
    }
    return computeProjectionTransform({
      videoW: mapLayout.natW,
      videoH: mapLayout.natH,
      viewW: mapLayout.viewW,
      viewH: mapLayout.viewH,
      isMirrored: false,
      fit: 'contain',
    });
  }, [mapLayout]);

  // Draw pixel-accurate contour overlay onto saved photo map
  useEffect(() => {
    const canvas = mapOverlayRef.current;
    if (!canvas || !mapTransform || !pts) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { viewW, viewH } = mapLayout;
    if (viewW <= 0 || viewH <= 0) return;
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);

    const drawChain = (indices: readonly number[], color: string, width: number, close = false) => {
      ctx.beginPath();
      indices.forEach((id, i) => {
        const p = projectLandmarkToCanvas(pts[id], mapTransform);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      if (close) ctx.closePath();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };

    drawChain(HUD_CONTOURS.jawlineLowerLeft, 'rgba(52, 211, 153, 0.5)', 1.3);
    drawChain(HUD_CONTOURS.jawlineLowerRight, 'rgba(52, 211, 153, 0.5)', 1.3);
    drawChain(HUD_CONTOURS.leftEye, 'rgba(56, 189, 248, 0.55)', 1, true);
    drawChain(HUD_CONTOURS.rightEye, 'rgba(56, 189, 248, 0.55)', 1, true);
    drawChain(HUD_CONTOURS.noseBridge, 'rgba(254, 240, 138, 0.4)', 1);
    // Exact iris center dots (468 / 473)
    for (const id of [LM.IRIS_L, LM.IRIS_R] as const) {
      if (!pts[id]) continue;
      const p = projectLandmarkToCanvas(pts[id], mapTransform);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#7DD3FC';
      ctx.fill();
    }
  }, [mapTransform, mapLayout, pts]);

  // Load image once for local Canvas morph preview
  useEffect(() => {
    if (!photoUrl) {
      imgRef.current = null;
      return;
    }
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => {
      imgRef.current = el;
      setMapLayout((prev) => ({ ...prev, natW: el.naturalWidth, natH: el.naturalHeight }));
      if (canvasRef.current) {
        renderPotentialPreview(canvasRef.current, el, pts, morphPct / 100, showVectors);
      }
    };
    el.src = photoUrl;
  }, [photoUrl, pts, morphPct, showVectors]);

  useEffect(() => {
    if (canvasRef.current && imgRef.current && imgRef.current.complete) {
      renderPotentialPreview(canvasRef.current, imgRef.current, pts, morphPct / 100, showVectors);
    }
  }, [morphPct, showVectors, pts]);

  const activeZoneItem = zones.find((z) => z.zone === selectedZone) ?? zones[0];
  const bio: Biometrics3D | undefined = audit.biometrics3D;
  const prevBio: Biometrics3D | undefined = previousAudit?.biometrics3D;

  if (!bio && zones.length === 0 && !audit.groomingAdvice && !photoUrl) {
    return null;
  }

  return (
    <div className="space-y-5 pt-3 border-t border-amber-500/25">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-sm sm:text-base font-extrabold uppercase tracking-wider text-emerald-300 inline-flex items-center gap-2">
          <Sparkles size={16} className="text-emerald-400" aria-hidden="true" />
          Ascend Blueprint · 3D-карта и симулятор потенциала
        </h3>
        {audit.usedBiometrics3D && (
          <span className="px-2 py-0.5 rounded border border-sky-400/45 bg-sky-500/15 font-mono text-[10px] font-bold text-sky-200">
            478-pt 3D Accelerated (thinking: low)
          </span>
        )}
      </div>

      {/* 3D Interactive Map + Potential Preview Slider */}
      {photoUrl && (zones.length > 0 || pts) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Interactive Deficiency Zone Map */}
          <div className="rounded-xl border border-amber-500/30 bg-[#0D0A07] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] uppercase tracking-wider text-amber-200/80">
              <span className="inline-flex items-center gap-1.5">
                <Crosshair size={13} className="text-amber-400" aria-hidden="true" />
                Интерактивная карта зон
              </span>
              <span className="text-emerald-300/80">{zones.length} зон</span>
            </div>

            <div
              ref={mapContainerRef}
              className="relative rounded-xl overflow-hidden border border-white/10 bg-black w-full h-[360px] mx-auto"
            >
              <img
                src={photoUrl}
                alt="Снимок с картой биометрических зон"
                onLoad={(e) => {
                  const img = e.currentTarget;
                  setMapLayout((prev) => ({
                    ...prev,
                    natW: img.naturalWidth,
                    natH: img.naturalHeight,
                  }));
                }}
                className="absolute inset-0 w-full h-full object-contain opacity-92"
              />
              <canvas
                ref={mapOverlayRef}
                className="absolute inset-0 w-full h-full pointer-events-none"
              />
              {zones.map((z) => {
                const rawPos = zoneAnchorPos(z.zone, pts);
                const projected = mapTransform
                  ? projectLandmarkToCanvas({ x: rawPos.x, y: rawPos.y, z: 0 }, mapTransform)
                  : null;
                const pStyle = PRIORITY_STYLE[z.priority];
                const isSelected = activeZoneItem?.zone === z.zone;
                return (
                  <button
                    key={z.zone}
                    type="button"
                    onClick={() => setSelectedZone(z.zone)}
                    title={z.title}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-transform cursor-pointer ${
                      isSelected ? 'scale-125 ring-4 ring-white/25' : 'hover:scale-110'
                    }`}
                    style={{
                      left: projected ? `${projected.x}px` : `${Math.max(8, Math.min(92, rawPos.x * 100))}%`,
                      top: projected ? `${projected.y}px` : `${Math.max(8, Math.min(92, rawPos.y * 100))}%`,
                      width: isSelected ? 22 : 16,
                      height: isSelected ? 22 : 16,
                      borderColor: '#120E0A',
                      backgroundColor: pStyle.dot,
                      boxShadow: `0 0 14px ${pStyle.dot}`,
                    }}
                  />
                );
              })}
            </div>

            {zones.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {zones.map((z) => {
                  const pStyle = PRIORITY_STYLE[z.priority];
                  const active = activeZoneItem?.zone === z.zone;
                  return (
                    <button
                      key={z.zone}
                      type="button"
                      onClick={() => setSelectedZone(z.zone)}
                      className={`px-2 py-1 rounded-lg border font-mono text-[10px] font-bold cursor-pointer transition-colors ${
                        active ? `${pStyle.border} ${pStyle.bg} ${pStyle.text}` : 'border-white/10 text-amber-100/70'
                      }`}
                    >
                      {ZONE_ANCHORS[z.zone].label}
                    </button>
                  );
                })}
              </div>
            )}

            {activeZoneItem && (
              <div className={`rounded-xl border p-3 space-y-1.5 text-[11.5px] ${PRIORITY_STYLE[activeZoneItem.priority].border} ${PRIORITY_STYLE[activeZoneItem.priority].bg}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">{activeZoneItem.title}</span>
                  <span className={`font-mono text-[9.5px] font-bold ${PRIORITY_STYLE[activeZoneItem.priority].text}`}>
                    {PRIORITY_STYLE[activeZoneItem.priority].label}
                  </span>
                </div>
                <div className="text-amber-50/90"><strong className="text-amber-200">Причина:</strong> {activeZoneItem.reason}</div>
                <div className="text-amber-50/90"><strong className="text-amber-200">Механизм:</strong> {activeZoneItem.mechanism}</div>
                <div className="text-emerald-200 pt-1 border-t border-white/10"><strong>Фикс:</strong> {activeZoneItem.fix}</div>
              </div>
            )}
          </div>

          {/* Local Canvas Morphing Preview */}
          <div className="rounded-xl border border-emerald-500/30 bg-[#0D0A07] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] uppercase tracking-wider text-emerald-300/90">
              <span className="inline-flex items-center gap-1.5">
                <Sliders size={13} aria-hidden="true" />
                3D-симулятор будущего потенциала
              </span>
              <button
                type="button"
                onClick={() => setShowVectors((v) => !v)}
                className="px-2 py-0.5 rounded border border-emerald-400/40 bg-emerald-500/10 text-[9.5px] cursor-pointer"
              >
                {showVectors ? 'Скрыть векторы' : 'Показать векторы'}
              </button>
            </div>

            <div className="relative rounded-xl overflow-hidden border border-white/10 bg-black flex items-center justify-center max-h-[380px]">
              <canvas ref={canvasRef} className="w-full h-auto max-h-[380px] object-contain" />
              {!pts && (
                <div className="absolute bottom-2 inset-x-2 rounded-lg bg-black/80 px-2.5 py-1.5 text-[10.5px] text-amber-200 font-mono">
                  Для морфинга нужен скан с 478 точками (запустите «3D Live-сканер»).
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[10.5px] text-amber-200/80">
                <span>Текущий (0%)</span>
                <span className="text-emerald-300 font-bold tabular-nums">Де-блоат / контур: {morphPct}%</span>
                <span>Потенциал (100%)</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={morphPct}
                aria-label="Симуляция потенциала лица"
                onChange={(e) => setMorphPct(Number(e.target.value))}
                className="w-full accent-emerald-400 cursor-pointer"
              />
            </div>

            <p className="text-[10.5px] font-mono text-amber-200/55 leading-relaxed">
              Это 3D-симуляция будущего потенциала (не реальное сравнение чек-инов!). Реальный прогресс между снимками смотрите во вкладке «А · Сравнение ДО и ПОСЛЕ».
            </p>
          </div>
        </div>
      )}

      {/* 3D Delta Progress Tracker */}
      {bio && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-mono text-xs font-bold uppercase tracking-wider text-amber-300 inline-flex items-center gap-1.5">
              <Activity size={13} aria-hidden="true" />
              3D-метрики и динамика ({previousAudit?.biometrics3D ? `vs ${previousAudit.analyzedAt.slice(0, 10)}` : 'базовый замер'})
            </h4>
            <span className="font-mono text-[10px] text-amber-200/60">
              Трети: {bio.facialThirds.label} · Свет: {bio.lightingScore}%
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <DeltaRow
              label="Балл"
              current={audit.overallScore}
              prev={previousAudit?.overallScore}
            />
            <DeltaRow
              label="Щёки / Zy"
              current={Math.round(bio.cheekWidthRatio * 100)}
              prev={prevBio ? Math.round(prevBio.cheekWidthRatio * 100) : undefined}
              unit="%"
              lowerIsBetter
            />
            <DeltaRow
              label="Go / Zy"
              current={bio.jawToZygomaRatio}
              prev={prevBio?.jawToZygomaRatio}
            />
            <DeltaRow
              label="FWHR"
              current={bio.fwhr}
              prev={prevBio?.fwhr}
            />
            <DeltaRow
              label="Симметрия"
              current={bio.symmetryPct}
              prev={prevBio?.symmetryPct}
              unit="%"
            />
            <DeltaRow
              label="Δ Кантус"
              current={bio.canthalAsymmetryDeg}
              prev={prevBio?.canthalAsymmetryDeg}
              unit="°"
              lowerIsBetter
            />
          </div>

          {bio.blendshapesTension && (
            <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10.5px] text-amber-100/75">
              <span className="text-amber-300 font-bold">Мышечный тонус (Blendshapes):</span>
              <span>Зажим челюсти: {Math.round(bio.blendshapesTension.jawClench * 100)}%</span>
              <span>Хмурость бровей: {Math.round(bio.blendshapesTension.browFurrow * 100)}%</span>
              <span>Прищур: {Math.round(bio.blendshapesTension.eyeSquint * 100)}%</span>
              <span>Сжатие губ: {Math.round(bio.blendshapesTension.mouthPress * 100)}%</span>
            </div>
          )}
        </div>
      )}

      {/* Tailored Grooming Advice */}
      {audit.groomingAdvice && (
        <div className="space-y-2.5">
          <h4 className="font-mono text-xs font-bold uppercase tracking-wider text-amber-300 inline-flex items-center gap-1.5">
            <Scissors size={13} aria-hidden="true" />
            Груминг под 3D-форму лица
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              { title: 'Причёска', text: audit.groomingAdvice.hairstyle },
              { title: 'Борода / щетина', text: audit.groomingAdvice.beard },
              { title: 'Брови', text: audit.groomingAdvice.eyebrows },
            ].map((item) => (
              <div key={item.title} className="rounded-xl border border-amber-500/25 bg-[#18120C] p-3 space-y-1">
                <div className="text-xs font-bold text-[#FEF08A]">{item.title}</div>
                <p className="text-[11.5px] leading-relaxed text-amber-50/88">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
