import { useRef, useState } from 'react';
import { BellOff, Check, Sparkles, X } from 'lucide-react';
import type { AgentConfig, AgentMood } from '../../agent/agentConfig';
import type { ProactiveTip } from '../../agent/agentService';
import { CompanionAvatar } from './CompanionAvatar';

interface ChibiCompanionProps {
  config: AgentConfig;
  mood: AgentMood;
  proactiveTip: ProactiveTip | null;
  agentOpen: boolean;
  onOpenAgent: () => void;
  onMoveChibi: (pos: { xRatio: number; yRatio: number }) => void;
  onDismissTip: () => void;
  onExecuteTipAction: (tip: ProactiveTip) => void;
  onMuteToday: () => void;
}

export function ChibiCompanion({
  config,
  mood,
  proactiveTip,
  agentOpen,
  onOpenAgent,
  onMoveChibi,
  onDismissTip,
  onExecuteTipAction,
  onMuteToday,
}: ChibiCompanionProps) {
  const [dragging, setDragging] = useState(false);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const startRef = useRef<{ pid: number; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);

  if (agentOpen) return null;

  const showFloatingChar = config.displayMode === 'chibi';
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

  const baseX = Math.max(12, Math.min(vw - 88, config.chibiPosition.xRatio * vw - 38));
  const baseY = Math.max(64, Math.min(vh - 96, config.chibiPosition.yRatio * vh - 38));
  const posX = dragPos ? dragPos.x : baseX;
  const posY = dragPos ? dragPos.y : baseY;
  const bubbleOnLeft = posX > vw * 0.55;

  // Compact proactive toast when floating chibi is disabled
  if (!showFloatingChar) {
    if (!proactiveTip) return null;
    return (
      <div
        className="fixed bottom-5 right-5 z-40 max-w-xs rounded-2xl border bg-[#120E0A]/95 p-3.5 text-xs text-amber-50 shadow-2xl space-y-2.5"
        style={{ borderColor: `${config.accentColor}66` }}
        role="status"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 font-semibold text-white">
            <Sparkles size={13} style={{ color: config.accentColor }} aria-hidden="true" />
            <span>{config.agentName}</span>
          </div>
          <button
            type="button"
            aria-label="Скрыть совет"
            onClick={onDismissTip}
            className="text-amber-200/60 hover:text-white cursor-pointer"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
        <p className="leading-relaxed text-amber-100/90">{proactiveTip.text}</p>
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={onDismissTip}
            className="px-2.5 py-1 rounded-lg border border-white/15 text-[11px] hover:bg-white/[0.08] cursor-pointer"
          >
            Ок, спасибо
          </button>
          {proactiveTip.suggestedAction && (
            <button
              type="button"
              onClick={() => onExecuteTipAction(proactiveTip)}
              className="px-2.5 py-1 rounded-lg bg-emerald-500 text-[#071510] font-semibold text-[11px] cursor-pointer inline-flex items-center gap-1"
            >
              <Check size={11} aria-hidden="true" />
              Сделай за меня
            </button>
          )}
          <button
            type="button"
            onClick={onMuteToday}
            className="px-2 py-1 rounded-lg text-[11px] text-amber-200/65 hover:text-white cursor-pointer inline-flex items-center gap-1"
          >
            <BellOff size={11} aria-hidden="true" />
            Тихо сегодня
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed z-40 select-none"
      style={{
        left: `${posX}px`,
        top: `${posY}px`,
        width: '76px',
        height: '76px',
      }}
    >
      {/* Speech Bubble */}
      {proactiveTip && (
        <div
          className={`absolute bottom-full mb-2 w-64 rounded-2xl border bg-[#120E0A]/95 p-3 text-xs text-amber-50 shadow-2xl space-y-2 ${
            bubbleOnLeft ? 'right-0' : 'left-0'
          }`}
          style={{ borderColor: `${config.accentColor}77` }}
          role="status"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="font-semibold text-white text-[11px]">{config.agentName}</span>
            <button
              type="button"
              aria-label="Скрыть совет"
              onClick={onDismissTip}
              className="text-amber-200/60 hover:text-white cursor-pointer"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
          <p className="leading-snug text-amber-100/90">{proactiveTip.text}</p>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={onDismissTip}
              className="px-2 py-1 rounded-lg border border-white/15 text-[10px] hover:bg-white/[0.08] cursor-pointer"
            >
              Ок, спасибо
            </button>
            {proactiveTip.suggestedAction && (
              <button
                type="button"
                onClick={() => onExecuteTipAction(proactiveTip)}
                className="px-2 py-1 rounded-lg bg-emerald-500 text-[#071510] font-semibold text-[10px] cursor-pointer"
              >
                Сделай за меня
              </button>
            )}
            <button
              type="button"
              onClick={onMuteToday}
              className="px-1.5 py-1 rounded-lg text-[10px] text-amber-200/65 hover:text-white cursor-pointer"
            >
              Тихо на сегодня
            </button>
          </div>
        </div>
      )}

      {/* Draggable Chibi Button */}
      <button
        type="button"
        aria-label={`Открыть AI-агента ${config.agentName}`}
        title={`${config.agentName} · Клик — чат · Перетащите, чтобы подвинуть`}
        className={`w-[76px] h-[76px] rounded-full flex items-center justify-center touch-none transition-transform ${
          dragging ? 'scale-105 cursor-grabbing' : 'hover:scale-105 cursor-grab'
        }`}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          startRef.current = {
            pid: e.pointerId,
            sx: e.clientX,
            sy: e.clientY,
            ox: posX,
            oy: posY,
            moved: false,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const s = startRef.current;
          if (!s || s.pid !== e.pointerId) return;
          const dx = e.clientX - s.sx;
          const dy = e.clientY - s.sy;
          if (!s.moved && Math.hypot(dx, dy) < 6) return;
          s.moved = true;
          setDragging(true);
          setDragPos({
            x: Math.max(8, Math.min(vw - 84, s.ox + dx)),
            y: Math.max(56, Math.min(vh - 88, s.oy + dy)),
          });
        }}
        onPointerUp={(e) => {
          const s = startRef.current;
          if (!s || s.pid !== e.pointerId) return;
          startRef.current = null;
          setDragging(false);
          if (s.moved && dragPos) {
            onMoveChibi({
              xRatio: (dragPos.x + 38) / Math.max(1, vw),
              yRatio: (dragPos.y + 38) / Math.max(1, vh),
            });
            setDragPos(null);
          } else if (!s.moved) {
            onOpenAgent();
          }
        }}
        onPointerCancel={() => {
          startRef.current = null;
          setDragging(false);
          setDragPos(null);
        }}
      >
        <CompanionAvatar
          preset={config.preset}
          mood={proactiveTip ? proactiveTip.mood : mood}
          accentColor={config.accentColor}
          slot="chibi"
          size="md"
        />
      </button>
    </div>
  );
}
