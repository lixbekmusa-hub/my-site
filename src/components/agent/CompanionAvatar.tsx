import { useEffect, useState } from 'react';
import type { AgentMood, AgentPresetId } from '../../agent/agentConfig';
import { loadAgentAvatarUrl, type AvatarSlot } from '../../agent/avatarDb';

interface CompanionAvatarProps {
  preset: AgentPresetId;
  mood: AgentMood;
  emotion?: AgentMood;
  accentColor: string;
  slot?: AvatarSlot;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'full';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CompanionAvatarProps['size']>, string> = {
  xs: 'w-9 h-9',
  sm: 'w-12 h-12',
  md: 'w-16 h-16',
  lg: 'w-28 h-28',
  full: 'w-full max-w-[240px] aspect-[3/4]',
};

function moodStatusColor(mood: AgentMood, accent: string): string {
  switch (mood) {
    case 'listening':
      return '#38BDF8';
    case 'thinking':
      return '#FBBF24';
    case 'warning':
      return '#FB7185';
    case 'caring':
      return '#34D399';
    case 'shy':
      return '#F472B6';
    case 'talking':
    case 'happy':
    default:
      return accent;
  }
}

export function useCustomAvatarUrl(slot: AvatarSlot): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let currentUrl: string | null = null;

    const refresh = () => {
      void loadAgentAvatarUrl(slot).then((next) => {
        if (!active) {
          if (next) URL.revokeObjectURL(next);
          return;
        }
        if (currentUrl) URL.revokeObjectURL(currentUrl);
        currentUrl = next;
        setUrl(next);
      });
    };

    refresh();
    window.addEventListener('netguard:agent-avatars-changed', refresh);
    return () => {
      active = false;
      window.removeEventListener('netguard:agent-avatars-changed', refresh);
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [slot]);

  return url;
}

function WaifuSvg({ mood, emotion, accent }: { mood: AgentMood; emotion?: AgentMood; accent: string }) {
  const isTalking = mood === 'talking';
  const expr = isTalking && emotion && emotion !== 'talking' ? emotion : mood;
  const isHappy = expr === 'happy' || expr === 'caring';
  const isShy = expr === 'shy';
  const isThinking = expr === 'thinking';
  const isWarning = expr === 'warning';
  const glow = moodStatusColor(expr === 'talking' ? mood : expr, accent);

  return (
    <svg viewBox="0 0 220 280" className="w-full h-full select-none" role="img" aria-label="Аой — AI-компаньон">
      <defs>
        <radialGradient id="wf-aura" cx="50%" cy="42%" r="55%">
          <stop offset="0%" stopColor={glow} stopOpacity="0.34" />
          <stop offset="100%" stopColor={glow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="wf-hair" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1E1B2E" />
          <stop offset="55%" stopColor="#2D2346" />
          <stop offset="100%" stopColor="#13111E" />
        </linearGradient>
        <linearGradient id="wf-jacket" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1C1917" />
          <stop offset="100%" stopColor="#0C0A09" />
        </linearGradient>
        <linearGradient id="wf-skin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFE8D6" />
          <stop offset="100%" stopColor="#F4C7B0" />
        </linearGradient>
      </defs>

      <circle cx="110" cy="126" r="102" fill="url(#wf-aura)" />

      {/* Back Hair */}
      <path d="M52 104 C44 164 46 218 58 258 L84 242 L110 250 L138 242 L164 258 C176 218 178 164 168 104 C160 56 138 40 110 40 C82 40 60 56 52 104 Z" fill="url(#wf-hair)" />
      {/* Cyber hair accent strands */}
      <path d="M59 118 C54 162 56 202 64 236" stroke={accent} strokeWidth="2.5" strokeOpacity="0.65" fill="none" strokeLinecap="round" />
      <path d="M161 118 C166 162 164 202 156 236" stroke={accent} strokeWidth="2.5" strokeOpacity="0.65" fill="none" strokeLinecap="round" />

      {/* Shoulders & Cyber Jacket */}
      <path d="M40 280 C44 226 68 202 110 198 C152 202 176 226 180 280 Z" fill="url(#wf-jacket)" stroke={glow} strokeWidth="1.8" strokeOpacity="0.55" />
      <path d="M78 206 L110 246 L142 206" fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="110" cy="248" r="5" fill={glow} opacity="0.9" />

      {/* Neck */}
      <rect x="97" y="176" width="26" height="32" rx="11" fill="url(#wf-skin)" />
      <rect x="96" y="191" width="28" height="6" rx="3" fill="#1C1917" stroke={accent} strokeWidth="1" />

      {/* Face */}
      <path d="M68 118 C68 82 86 68 110 68 C134 68 152 82 152 118 C152 156 132 184 110 184 C88 184 68 156 68 118 Z" fill="url(#wf-skin)" />

      {/* Cyber Headphones */}
      <path d="M62 114 C60 66 80 42 110 42 C140 42 160 66 158 114" fill="none" stroke="#292524" strokeWidth="7" strokeLinecap="round" />
      <rect x="53" y="108" width="14" height="34" rx="7" fill="#1C1917" stroke={glow} strokeWidth="2" />
      <rect x="153" y="108" width="14" height="34" rx="7" fill="#1C1917" stroke={glow} strokeWidth="2" />
      <circle cx="60" cy="125" r="3" fill={glow} />
      <circle cx="160" cy="125" r="3" fill={glow} />

      {/* Soft Blush */}
      <ellipse cx="83" cy="144" rx={isShy ? 12 : 8} ry={isShy ? 5.5 : 4} fill="#FB7185" opacity={isShy ? 0.58 : isHappy ? 0.38 : 0.22} />
      <ellipse cx="137" cy="144" rx={isShy ? 12 : 8} ry={isShy ? 5.5 : 4} fill="#FB7185" opacity={isShy ? 0.58 : isHappy ? 0.38 : 0.22} />
      {isShy && (
        <g stroke="#F43F5E" strokeWidth="1.4" strokeLinecap="round" opacity="0.72">
          <line x1="77" y1="146" x2="80" y2="141" />
          <line x1="82" y1="146" x2="85" y2="141" />
          <line x1="87" y1="146" x2="90" y2="141" />
          <line x1="130" y1="146" x2="133" y2="141" />
          <line x1="135" y1="146" x2="138" y2="141" />
          <line x1="140" y1="146" x2="143" y2="141" />
        </g>
      )}

      {/* Eyes (animated blink) */}
      <g className="ng-agent-blink" style={{ transformOrigin: '110px 124px' }}>
        {expr === 'happy' ? (
          <>
            <path d="M80 128 Q90 116 100 128" fill="none" stroke="#23192D" strokeWidth="3.2" strokeLinecap="round" />
            <path d="M120 128 Q130 116 140 128" fill="none" stroke="#23192D" strokeWidth="3.2" strokeLinecap="round" />
          </>
        ) : isShy ? (
          <>
            <path d="M79 124 Q90 118 101 124" fill="none" stroke="#1E1B2E" strokeWidth="3.2" strokeLinecap="round" />
            <ellipse cx="92" cy="129" rx="7" ry="6.5" fill={accent} />
            <circle cx="93" cy="129" r="3.2" fill="#171123" />
            <circle cx="89" cy="126" r="2" fill="#FFFFFF" />

            <path d="M119 124 Q130 118 141 124" fill="none" stroke="#1E1B2E" strokeWidth="3.2" strokeLinecap="round" />
            <ellipse cx="128" cy="129" rx="7" ry="6.5" fill={accent} />
            <circle cx="127" cy="129" r="3.2" fill="#171123" />
            <circle cx="125" cy="126" r="2" fill="#FFFFFF" />
          </>
        ) : (
          <>
            <ellipse cx="90" cy="126" rx="10" ry="11" fill="#FFFFFF" />
            <ellipse cx={isThinking ? 92 : 90} cy={isThinking ? 123 : 127} rx="7" ry="8.5" fill={accent} />
            <circle cx={isThinking ? 92 : 90} cy={isThinking ? 123 : 127} r="4" fill="#171123" />
            <circle cx={isThinking ? 89 : 87} cy={isThinking ? 119 : 122} r="2.6" fill="#FFFFFF" />
            <path d="M78 118 Q90 111 102 119" fill="none" stroke="#1E1B2E" strokeWidth="3.5" strokeLinecap="round" />

            <ellipse cx="130" cy="126" rx="10" ry="11" fill="#FFFFFF" />
            <ellipse cx={isThinking ? 132 : 130} cy={isThinking ? 123 : 127} rx="7" ry="8.5" fill={accent} />
            <circle cx={isThinking ? 132 : 130} cy={isThinking ? 123 : 127} r="4" fill="#171123" />
            <circle cx={isThinking ? 129 : 127} cy={isThinking ? 119 : 122} r="2.6" fill="#FFFFFF" />
            <path d="M118 119 Q130 111 142 118" fill="none" stroke="#1E1B2E" strokeWidth="3.5" strokeLinecap="round" />
          </>
        )}
      </g>

      {/* Nose & Mouth */}
      <path d="M110 140 L108 146 L112 146" fill="none" stroke="#C99680" strokeWidth="1.4" strokeLinecap="round" />
      {isTalking ? (
        <ellipse cx="110" cy="160" rx="7" ry="5" fill="#BE123C" className="ng-agent-talk-mouth" style={{ transformOrigin: '110px 160px' }} />
      ) : isWarning ? (
        <path d="M102 163 Q110 157 118 163" fill="none" stroke="#9F1239" strokeWidth="2.5" strokeLinecap="round" />
      ) : isThinking ? (
        <path d="M104 160 Q110 159 116 158" fill="none" stroke="#9F1239" strokeWidth="2.2" strokeLinecap="round" />
      ) : isShy ? (
        <path d="M103 160 Q106.5 163 110 160 Q113.5 163 117 160" fill="none" stroke="#9F1239" strokeWidth="2.2" strokeLinecap="round" />
      ) : (
        <path d="M101 159 Q110 166 119 159" fill="none" stroke="#9F1239" strokeWidth="2.4" strokeLinecap="round" />
      )}

      {/* Front Bangs & Hairpin */}
      <path d="M62 116 C64 72 82 54 110 54 C138 54 156 72 158 116 C148 96 140 84 132 102 C126 84 118 76 110 100 C102 76 94 84 88 102 C80 84 72 96 62 116 Z" fill="url(#wf-hair)" />
      <rect x="134" y="76" width="16" height="4.5" rx="2" transform="rotate(24 142 78)" fill={glow} />

      {/* Floating hearts when happy */}
      {expr === 'happy' && (
        <g aria-hidden="true">
          <path
            className="ng-agent-float-heart"
            d="M42 96 C42 91 35 89 35 95 C35 99 42 104 42 104 C42 104 49 99 49 95 C49 89 42 91 42 96 Z"
            fill="#F472B6"
          />
          <path
            className="ng-agent-float-heart"
            style={{ animationDelay: '0.7s' }}
            d="M178 82 C178 78 172 76 172 81 C172 85 178 89 178 89 C178 89 184 85 184 81 C184 76 178 78 178 82 Z"
            fill="#FB7185"
          />
        </g>
      )}

      {/* Thinking dots */}
      {isThinking && (
        <g aria-hidden="true">
          <circle className="ng-agent-think-dot" cx="164" cy="70" r="3.5" fill="#FBBF24" />
          <circle className="ng-agent-think-dot" style={{ animationDelay: '0.25s' }} cx="176" cy="58" r="4.5" fill="#FBBF24" />
          <circle className="ng-agent-think-dot" style={{ animationDelay: '0.5s' }} cx="190" cy="48" r="5.5" fill="#FBBF24" />
        </g>
      )}

      {/* Mood indicator ring */}
      {mood === 'listening' && (
        <circle cx="110" cy="126" r="88" fill="none" stroke="#38BDF8" strokeWidth="2" strokeDasharray="8 6" className="ng-agent-spin-slow" />
      )}
    </svg>
  );
}

function BroSvg({ mood, accent }: { mood: AgentMood; accent: string }) {
  const isTalking = mood === 'talking';
  const isHappy = mood === 'happy';
  const glow = moodStatusColor(mood, accent);

  return (
    <svg viewBox="0 0 220 280" className="w-full h-full select-none" role="img" aria-label="Кибер-Бро">
      <defs>
        <radialGradient id="bro-aura" cx="50%" cy="42%" r="55%">
          <stop offset="0%" stopColor={glow} stopOpacity="0.32" />
          <stop offset="100%" stopColor={glow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="bro-hoodie" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#292524" />
          <stop offset="100%" stopColor="#0C0A09" />
        </linearGradient>
        <linearGradient id="bro-skin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F5D0B5" />
          <stop offset="100%" stopColor="#DFA987" />
        </linearGradient>
      </defs>

      <circle cx="110" cy="126" r="102" fill="url(#bro-aura)" />

      {/* Hoodie Shoulders */}
      <path d="M26 280 C34 214 66 192 110 192 C154 192 186 214 194 280 Z" fill="url(#bro-hoodie)" stroke={glow} strokeWidth="2" strokeOpacity="0.55" />
      <path d="M74 196 L110 232 L146 196" fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" />
      <line x1="94" y1="224" x2="94" y2="256" stroke={accent} strokeWidth="2" strokeOpacity="0.7" />
      <line x1="126" y1="224" x2="126" y2="256" stroke={accent} strokeWidth="2" strokeOpacity="0.7" />

      {/* Neck & Face */}
      <rect x="94" y="170" width="32" height="34" rx="10" fill="url(#bro-skin)" />
      <path d="M68 112 C68 74 86 60 110 60 C134 60 152 74 152 112 C152 152 135 182 110 182 C85 182 68 152 68 112 Z" fill="url(#bro-skin)" />

      {/* Styled Short Cyber Hair */}
      <path d="M62 110 C60 66 80 42 112 42 C142 42 162 66 158 108 L150 96 L138 78 L122 88 L112 72 L96 86 L82 76 L72 96 Z" fill="#18181B" />
      <path d="M78 62 L106 50 L132 58" fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />

      {/* Cyber Visor Glass */}
      <rect x="70" y="106" width="80" height="26" rx="10" fill="#09090B" fillOpacity="0.78" stroke={glow} strokeWidth="2" />
      <g className="ng-agent-blink" style={{ transformOrigin: '110px 119px' }}>
        <rect x="82" y="114" width="20" height="10" rx="5" fill={glow} />
        <rect x="118" y="114" width="20" height="10" rx="5" fill={glow} />
      </g>

      {/* Headset */}
      <rect x="56" y="104" width="13" height="34" rx="6" fill="#1C1917" stroke={accent} strokeWidth="2" />
      <rect x="151" y="104" width="13" height="34" rx="6" fill="#1C1917" stroke={accent} strokeWidth="2" />
      <path d="M158 134 Q146 158 128 160" fill="none" stroke="#3F3F46" strokeWidth="3" strokeLinecap="round" />
      <circle cx="127" cy="160" r="3.5" fill={glow} />

      {/* Mouth */}
      {isTalking ? (
        <rect x="97" y="152" width="26" height="10" rx="5" fill="#7C2D12" className="ng-agent-talk-mouth" style={{ transformOrigin: '110px 157px' }} />
      ) : isHappy ? (
        <path d="M96 153 Q110 165 124 153" fill="none" stroke="#7C2D12" strokeWidth="3" strokeLinecap="round" />
      ) : (
        <path d="M98 156 Q110 162 122 156" fill="none" stroke="#7C2D12" strokeWidth="2.8" strokeLinecap="round" />
      )}

      {mood === 'listening' && (
        <circle cx="110" cy="126" r="88" fill="none" stroke="#38BDF8" strokeWidth="2" strokeDasharray="8 6" className="ng-agent-spin-slow" />
      )}
    </svg>
  );
}

function MentorSvg({ mood, accent }: { mood: AgentMood; accent: string }) {
  const glow = moodStatusColor(mood, accent);

  return (
    <svg viewBox="0 0 220 280" className="w-full h-full select-none" role="img" aria-label="Спокойный Ментор">
      <defs>
        <radialGradient id="mn-aura" cx="50%" cy="42%" r="54%">
          <stop offset="0%" stopColor={glow} stopOpacity="0.28" />
          <stop offset="100%" stopColor={glow} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="110" cy="122" r="96" fill="url(#mn-aura)" />
      <circle cx="110" cy="122" r="76" fill="none" stroke={glow} strokeWidth="1.5" strokeDasharray="4 6" className="ng-agent-spin-slow" />
      <path d="M40 280 C46 220 72 198 110 198 C148 198 174 220 180 280 Z" fill="#111827" stroke={glow} strokeWidth="1.8" strokeOpacity="0.6" />
      <path d="M90 202 L110 248 L130 202" fill="none" stroke={accent} strokeWidth="2.5" />
      <rect x="96" y="172" width="28" height="32" rx="10" fill="#E6C2A8" />
      <path d="M72 114 C72 78 88 64 110 64 C132 64 148 78 148 114 C148 152 132 180 110 180 C88 180 72 152 72 114 Z" fill="#F0CEB5" />
      <path d="M68 106 C68 68 88 52 110 52 C132 52 152 68 152 106 L142 84 C128 72 92 72 78 84 Z" fill="#1F2937" />
      {/* Tactical Glasses */}
      <g className="ng-agent-blink" style={{ transformOrigin: '110px 122px' }}>
        <rect x="76" y="112" width="28" height="16" rx="4" fill="#0F172A" fillOpacity="0.55" stroke={glow} strokeWidth="2" />
        <rect x="116" y="112" width="28" height="16" rx="4" fill="#0F172A" fillOpacity="0.55" stroke={glow} strokeWidth="2" />
        <line x1="104" y1="120" x2="116" y2="120" stroke={glow} strokeWidth="2" />
        <circle cx="90" cy="120" r="3" fill={glow} />
        <circle cx="130" cy="120" r="3" fill={glow} />
      </g>
      {mood === 'talking' ? (
        <ellipse cx="110" cy="156" rx="8" ry="4" fill="#7C2D12" className="ng-agent-talk-mouth" style={{ transformOrigin: '110px 156px' }} />
      ) : (
        <path d="M98 157 Q110 161 122 157" fill="none" stroke="#7C2D12" strokeWidth="2.4" strokeLinecap="round" />
      )}
    </svg>
  );
}

export function CompanionAvatar({
  preset,
  mood,
  emotion,
  accentColor,
  slot = 'portrait',
  size = 'md',
  className = '',
}: CompanionAvatarProps) {
  const customUrl = useCustomAvatarUrl(slot);
  const expr = mood === 'talking' && emotion && emotion !== 'talking' ? emotion : mood;
  const glow = moodStatusColor(expr === 'talking' ? mood : expr, accentColor);
  const motionClass = expr === 'shy' ? 'ng-agent-shy-sway' : mood === 'idle' ? 'ng-agent-float' : '';

  return (
    <div
      className={`relative flex items-center justify-center shrink-0 ${SIZE_CLASSES[size]} ${motionClass} ${className}`}
    >
      {mood === 'listening' && (
        <span
          className="absolute inset-0 rounded-full border-2 border-sky-400/75 animate-ping pointer-events-none"
          aria-hidden="true"
        />
      )}
      {customUrl ? (
        <div
          className="w-full h-full overflow-hidden border-2 rounded-2xl bg-black/30"
          style={{
            borderColor: glow,
            boxShadow: `0 0 22px -6px ${glow}`,
          }}
        >
          <img
            src={customUrl}
            alt="Аватар AI-компаньона"
            className="w-full h-full object-cover"
          />
        </div>
      ) : preset === 'waifu' ? (
        <WaifuSvg mood={mood} emotion={emotion} accent={accentColor} />
      ) : preset === 'mentor' ? (
        <MentorSvg mood={mood} accent={accentColor} />
      ) : (
        <BroSvg mood={mood} accent={accentColor} />
      )}
    </div>
  );
}
