/**
 * Pure TypeScript Web Audio DSP engine for NetGuard Anime Voice Tuner:
 * - WSOLA (Waveform Similarity Overlap-Add) Tempo-Preserving Pitch Shifter
 *   (-6 to +6 semitones independently from 0.85x to 1.30x speech tempo).
 * - RBJ Biquad Anime Presence / Brightness EQ:
 *   High-pass @ 140 Hz (removes mud), peaking boost @ 4.2 kHz (studio anime sparkle),
 *   gentle high-shelf @ 7.5 kHz, soft-clip limiter.
 * - Zero external dependencies; runs identically inside Web Worker and main thread.
 */

export type AnimeEqMode = 'off' | 'soft' | 'on';
export type AnimeTunerPresetId = 'alya' | 'waifu_soft' | 'tsundere' | 'natural';

export interface AnimeTunerConfig {
  presetId: AnimeTunerPresetId;
  semitones: number; // -6 .. +6
  tempo: number; // 0.85 .. 1.30
  eq: AnimeEqMode;
}

export interface AnimeTunerPresetMeta {
  id: AnimeTunerPresetId;
  label: string;
  shortLabel: string;
  hint: string;
  semitones: number;
  tempo: number;
  eq: AnimeEqMode;
}

export const ANIME_TUNER_PRESETS: Record<AnimeTunerPresetId, AnimeTunerPresetMeta> = {
  alya: {
    id: 'alya',
    label: '🎀 Аля / Аниме-тян (RU)',
    shortLabel: '🎀 Аля (RU)',
    hint: 'Звонкий, молодой, слегка игривый (+3.0 st, 1.04x, EQ ON)',
    semitones: 3.0,
    tempo: 1.04,
    eq: 'on',
  },
  waifu_soft: {
    id: 'waifu_soft',
    label: '🌸 Нежная Вайфу',
    shortLabel: '🌸 Нежная',
    hint: 'Мягкий, заботливый (+2.0 st, 0.97x, EQ Soft)',
    semitones: 2.0,
    tempo: 0.97,
    eq: 'soft',
  },
  tsundere: {
    id: 'tsundere',
    label: '⚡ Бодрая / Цундэрэ',
    shortLabel: '⚡ Цундэрэ',
    hint: 'Энергичный, яркий (+3.5 st, 1.10x, EQ ON)',
    semitones: 3.5,
    tempo: 1.10,
    eq: 'on',
  },
  natural: {
    id: 'natural',
    label: '🎙 Натуральный',
    shortLabel: '🎙 Натур.',
    hint: 'Без обработки (0 st, 1.00x, EQ OFF)',
    semitones: 0,
    tempo: 1.0,
    eq: 'off',
  },
};

export const ANIME_PRESET_ORDER: AnimeTunerPresetId[] = ['alya', 'waifu_soft', 'tsundere', 'natural'];

export const DEFAULT_ANIME_TUNER: AnimeTunerConfig = {
  presetId: 'alya',
  semitones: 3.0,
  tempo: 1.04,
  eq: 'on',
};

export function clampAnimeTuner(raw: Partial<AnimeTunerConfig> | undefined | null): AnimeTunerConfig {
  const validPreset: AnimeTunerPresetId =
    raw?.presetId && raw.presetId in ANIME_TUNER_PRESETS ? raw.presetId : DEFAULT_ANIME_TUNER.presetId;
  const semitones =
    typeof raw?.semitones === 'number' && Number.isFinite(raw.semitones)
      ? Math.max(-6, Math.min(6, Math.round(raw.semitones * 2) / 2))
      : DEFAULT_ANIME_TUNER.semitones;
  const tempo =
    typeof raw?.tempo === 'number' && Number.isFinite(raw.tempo)
      ? Math.max(0.85, Math.min(1.3, Number(raw.tempo.toFixed(2))))
      : DEFAULT_ANIME_TUNER.tempo;
  const eq: AnimeEqMode = raw?.eq === 'off' || raw?.eq === 'soft' || raw?.eq === 'on' ? raw.eq : DEFAULT_ANIME_TUNER.eq;
  return { presetId: validPreset, semitones, tempo, eq };
}

export function isAnimeTunerActive(tuner: AnimeTunerConfig): boolean {
  return Math.abs(tuner.semitones) >= 0.05 || Math.abs(tuner.tempo - 1) >= 0.01 || tuner.eq !== 'off';
}

/**
 * Converts semitone shift & tempo into Microsoft Edge Neural SSML prosody values.
 * Example: +3.0 st ≈ +19% pitch, tempo 1.04x ≈ +4% rate.
 */
export function tunerToSsmlProsody(tuner: AnimeTunerConfig): { pitchPct: string; ratePct: string } {
  const ratio = Math.pow(2, tuner.semitones / 12);
  const pitchNum = Math.max(-35, Math.min(45, Math.round((ratio - 1) * 100)));
  const rateNum = Math.max(-20, Math.min(35, Math.round((tuner.tempo - 1) * 100)));
  return {
    pitchPct: `${pitchNum >= 0 ? '+' : ''}${pitchNum}%`,
    ratePct: `${rateNum >= 0 ? '+' : ''}${rateNum}%`,
  };
}

/**
 * Parses inline `[jp: Ara~]` interjections for "Режим Аля (RU + JP реакции)".
 * Strips empty fragments and keeps natural ordering.
 */
export interface AlyaSpeechSegment {
  kind: 'ru' | 'jp';
  text: string;
}

const JP_TAG_RE = /\[jp:\s*([^\]]+?)\s*\]/gi;

export function parseAlyaSegments(raw: string): AlyaSpeechSegment[] {
  const segments: AlyaSpeechSegment[] = [];
  let lastIndex = 0;
  JP_TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = JP_TAG_RE.exec(raw)) !== null) {
    const before = raw.slice(lastIndex, match.index).trim();
    if (before) segments.push({ kind: 'ru', text: before });
    const jpText = match[1].trim();
    if (jpText) segments.push({ kind: 'jp', text: jpText });
    lastIndex = match.index + match[0].length;
  }

  const tail = raw.slice(lastIndex).trim();
  if (tail) segments.push({ kind: 'ru', text: tail });
  return segments;
}

export function stripJpTags(raw: string): string {
  return raw.replace(JP_TAG_RE, '').replace(/\s+/g, ' ').trim();
}

// ---------- WSOLA Time-Stretch + Cubic Resample Pitch Shifter ----------

function buildHannWindow(size: number): Float32Array {
  const win = new Float32Array(size);
  const denom = size > 1 ? size - 1 : 1;
  for (let i = 0; i < size; i += 1) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / denom));
  }
  return win;
}

/**
 * WSOLA time-stretching without changing pitch.
 * `stretchFactor > 1` makes audio longer (slower); `< 1` makes it shorter (faster).
 */
function wsolaTimeStretch(input: Float32Array, sampleRate: number, stretchFactor: number): Float32Array {
  const inLen = input.length;
  if (inLen < 256 || Math.abs(stretchFactor - 1) < 0.008) {
    return input;
  }

  // Tuned window sizes for crisp human speech (28ms window, 50% overlap, 10ms search tolerance)
  const winSize = Math.max(256, Math.round(sampleRate * 0.028) & ~1);
  const hopOut = Math.max(64, winSize >> 1);
  const hopInNominal = hopOut / stretchFactor;
  const searchRadius = Math.max(32, Math.round(sampleRate * 0.01));
  const outLen = Math.max(winSize, Math.round(inLen * stretchFactor));

  const output = new Float32Array(outLen + winSize);
  const norm = new Float32Array(outLen + winSize);
  const window = buildHannWindow(winSize);

  // Seed first frame directly
  let outPos = 0;
  let prevInPos = 0;
  const copyFirst = Math.min(winSize, inLen);
  for (let i = 0; i < copyFirst; i += 1) {
    output[i] = input[i] * window[i];
    norm[i] = window[i];
  }
  outPos += hopOut;

  let frameIdx = 1;
  while (outPos + winSize <= output.length) {
    const nominalIn = Math.round(frameIdx * hopInNominal);
    if (nominalIn + winSize >= inLen) break;

    // Ideal continuation from previous frame overlap region for phase coherence
    const idealRef = prevInPos + hopOut;
    let bestIn = nominalIn;

    if (idealRef + hopOut < inLen) {
      let bestScore = -1;
      const minStart = Math.max(0, nominalIn - searchRadius);
      const maxStart = Math.min(inLen - winSize - 1, nominalIn + searchRadius);

      // Step by 2 samples for speed (< 12 ms for typical TTS utterance) with zero audible loss
      for (let cand = minStart; cand <= maxStart; cand += 2) {
        let dot = 0;
        let energyCand = 1e-8;
        // Correlate over first half (overlap region) with step 2
        for (let k = 0; k < hopOut; k += 2) {
          const a = input[idealRef + k];
          const b = input[cand + k];
          dot += a * b;
          energyCand += b * b;
        }
        const score = dot / Math.sqrt(energyCand);
        if (score > bestScore) {
          bestScore = score;
          bestIn = cand;
        }
      }
    }

    for (let i = 0; i < winSize; i += 1) {
      const w = window[i];
      output[outPos + i] += input[bestIn + i] * w;
      norm[outPos + i] += w;
    }

    prevInPos = bestIn;
    outPos += hopOut;
    frameIdx += 1;
  }

  const finalLen = Math.min(outLen, outPos + hopOut);
  const result = new Float32Array(finalLen);
  for (let i = 0; i < finalLen; i += 1) {
    result[i] = norm[i] > 1e-4 ? output[i] / norm[i] : output[i];
  }
  return result;
}

/**
 * High-quality 4-point cubic Hermite resampling.
 * `ratio > 1` raises pitch and shortens duration.
 */
function cubicResample(input: Float32Array, ratio: number): Float32Array {
  const inLen = input.length;
  if (inLen < 4 || Math.abs(ratio - 1) < 0.004) return input;
  const outLen = Math.max(1, Math.floor(inLen / ratio));
  const out = new Float32Array(outLen);

  for (let i = 0; i < outLen; i += 1) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const t = pos - idx;

    const p0 = input[Math.max(0, idx - 1)];
    const p1 = input[Math.min(inLen - 1, idx)];
    const p2 = input[Math.min(inLen - 1, idx + 1)];
    const p3 = input[Math.min(inLen - 1, idx + 2)];

    const c0 = p1;
    const c1 = 0.5 * (p2 - p0);
    const c2 = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3;
    const c3 = 0.5 * (p3 - p0) + 1.5 * (p1 - p2);

    out[i] = ((c3 * t + c2) * t + c1) * t + c0;
  }
  return out;
}

// ---------- RBJ Biquad Filters (Anime Presence / Brightness EQ) ----------

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function applyBiquadInPlace(samples: Float32Array, c: BiquadCoeffs): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x0 = samples[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    samples[i] = y0;
  }
}

function highPassCoeffs(sampleRate: number, freq: number, q = 0.707): BiquadCoeffs {
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  const cos = Math.cos(w0);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cos) / 2 / a0,
    b1: -(1 + cos) / a0,
    b2: (1 + cos) / 2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function peakingCoeffs(sampleRate: number, freq: number, q: number, gainDb: number): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  const cos = Math.cos(w0);
  const a0 = 1 + alpha / A;
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cos) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

function highShelfCoeffs(sampleRate: number, freq: number, gainDb: number): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const sin = Math.sin(w0);
  const cos = Math.cos(w0);
  const beta = (sin / 2) * Math.sqrt(2);
  const sqrtA2Beta = 2 * Math.sqrt(A) * beta;
  const a0 = A + 1 - (A - 1) * cos + sqrtA2Beta;
  return {
    b0: (A * (A + 1 + (A - 1) * cos + sqrtA2Beta)) / a0,
    b1: (-2 * A * (A - 1 + (A + 1) * cos)) / a0,
    b2: (A * (A + 1 + (A - 1) * cos - sqrtA2Beta)) / a0,
    a1: (2 * (A - 1 - (A + 1) * cos)) / a0,
    a2: (A + 1 - (A - 1) * cos - sqrtA2Beta) / a0,
  };
}

export function applyAnimePresenceEq(samples: Float32Array, sampleRate: number, mode: AnimeEqMode): Float32Array {
  if (mode === 'off') return samples;
  const out = new Float32Array(samples);
  const hpFreq = Math.min(140, sampleRate * 0.08);
  applyBiquadInPlace(out, highPassCoeffs(sampleRate, hpFreq, 0.707));

  const presenceFreq = Math.min(4200, sampleRate * 0.35);
  const presenceDb = mode === 'on' ? 3.4 : 1.7;
  applyBiquadInPlace(out, peakingCoeffs(sampleRate, presenceFreq, 0.9, presenceDb));

  if (sampleRate >= 16000) {
    const shelfFreq = Math.min(7200, sampleRate * 0.42);
    const shelfDb = mode === 'on' ? 2.1 : 1.0;
    applyBiquadInPlace(out, highShelfCoeffs(sampleRate, shelfFreq, shelfDb));
  }

  // Soft-clip safety limiter so EQ boost never causes harsh digital clipping
  let peak = 0;
  for (let i = 0; i < out.length; i += 1) {
    const abs = Math.abs(out[i]);
    if (abs > peak) peak = abs;
  }
  if (peak > 0.96) {
    const gain = 0.95 / peak;
    for (let i = 0; i < out.length; i += 1) {
      out[i] *= gain;
    }
  }
  return out;
}

/**
 * Full Anime Voice Tuner pipeline:
 * 1) Tempo-preserving pitch shift via WSOLA time-stretch + cubic Hermite resample
 * 2) Studio Anime Presence EQ (HPF 140Hz + 4.2kHz sparkle + air shelf + limiter)
 */
export function processPcmWithAnimeTuner(
  input: Float32Array,
  sampleRate: number,
  tuner: AnimeTunerConfig,
): { samples: Float32Array; dspMs: number } {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const safe = clampAnimeTuner(tuner);
  if (!isAnimeTunerActive(safe)) {
    return { samples: input, dspMs: 0 };
  }

  const pitchRatio = Math.pow(2, safe.semitones / 12);
  // Stretch factor compensates for resampling so final playback tempo equals `safe.tempo` EXACTLY!
  const stretchFactor = pitchRatio / safe.tempo;

  let processed: Float32Array = input;
  if (Math.abs(stretchFactor - 1) >= 0.01) {
    processed = wsolaTimeStretch(processed, sampleRate, stretchFactor);
  }
  if (Math.abs(pitchRatio - 1) >= 0.005) {
    processed = cubicResample(processed, pitchRatio);
  }
  if (safe.eq !== 'off') {
    processed = applyAnimePresenceEq(processed, sampleRate, safe.eq);
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return { samples: processed, dspMs: Math.max(0, Math.round(t1 - t0)) };
}

/**
 * Encodes mono Float32 PCM samples into a standard 16-bit PCM WAV ArrayBuffer.
 */
export function encodeMonoWavBuffer(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}
