export type SoundEffectType = 'click' | 'terminal' | 'success' | 'alert';

export interface SoundTriggersConfig {
  terminal: boolean;
  ui: boolean;
  success: boolean;
  alert: boolean;
}

export interface SoundPlaybackOptions {
  enabled: boolean;
  volume: number; // 0..100
  triggers: SoundTriggersConfig;
}

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new AudioCtor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {
      // Autoplay policies may block resume until a direct user gesture.
    });
  }
  return audioCtx;
}

function isTriggerAllowed(type: SoundEffectType, triggers: SoundTriggersConfig): boolean {
  switch (type) {
    case 'click':
      return triggers.ui;
    case 'terminal':
      return triggers.terminal;
    case 'success':
      return triggers.success;
    case 'alert':
      return triggers.alert;
  }
}

export function playCyberSound(
  type: SoundEffectType,
  options: SoundPlaybackOptions,
  forcePreview = false,
): void {
  if (!forcePreview) {
    if (!options.enabled) return;
    if (!isTriggerAllowed(type, options.triggers)) return;
  }
  const normalizedVol = Math.max(0, Math.min(1, options.volume / 100));
  if (normalizedVol <= 0.001) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  if (type === 'click') {
    // Soft tactile interface click
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.045);
    gain.gain.setValueAtTime(0.11 * normalizedVol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
    return;
  }

  if (type === 'terminal') {
    // Low mechanical switch thock
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const jitter = (Math.random() - 0.5) * 28;
    osc.frequency.setValueAtTime(210 + jitter, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.032);
    gain.gain.setValueAtTime(0.13 * normalizedVol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.04);
    return;
  }

  if (type === 'success') {
    // Bright cyber triumph chord arpeggio (A4 -> C#5 -> E5 -> A5)
    const freqs = [440, 554.37, 659.25, 880];
    freqs.forEach((freq, idx) => {
      const start = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === freqs.length - 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.095 * normalizedVol, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
    return;
  }

  // Alert: muted low-frequency double pulse
  [0, 0.11].forEach((offset) => {
    const start = now + offset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, start);
    osc.frequency.exponentialRampToValueAtTime(112, start + 0.085);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.14 * normalizedVol, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.1);
  });
}
