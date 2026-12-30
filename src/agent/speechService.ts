/**
 * Speech Service for NetGuard AI Companion:
 * - TTS (window.speechSynthesis) with smart Russian male/female voice picking, pitch & rate tuning.
 * - STT (Web Speech API SpeechRecognition / webkitSpeechRecognition, lang: ru-RU) with graceful fallback.
 */
import type { AgentVoiceGender } from './agentConfig';

const MALE_HINTS = [
  'male', 'aleksandr', 'alexander', 'dmitry', 'dmitri', 'pavel', 'maxim', 'maksim',
  'yuri', 'yury', 'boris', 'mikhail', 'sergey', 'sergei', 'ivan', 'artem', 'nikolay',
  'igor', 'vladimir', 'zahar', 'zakhar', 'ermil', 'filipp', 'anton', 'mark', 'oleg',
  'дмитрий', 'павел', 'александр', 'максим', 'юрий', 'борис', 'сергей', 'михаил',
  'иван', 'артём', 'владимир', 'захар', 'антон', 'олег',
];

const FEMALE_HINTS = [
  'female', 'svetlana', 'irina', 'milena', 'katya', 'ekaterina', 'anna', 'elena',
  'natalia', 'natalya', 'daria', 'darya', 'olga', 'marina', 'maria', 'alina',
  'alena', 'alyona', 'jane', 'oksana', 'tatyana', 'tatiana', 'yulia', 'julia',
  'google русский', 'светлана', 'ирина', 'милена', 'катя', 'анна', 'елена',
  'наталья', 'дарья', 'ольга', 'марина', 'мария', 'алина', 'оксана', 'татьяна',
];

export function isTtsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (!isTtsSupported()) return [];
  try {
    return window.speechSynthesis.getVoices();
  } catch {
    return [];
  }
}

export function getRussianVoices(): SpeechSynthesisVoice[] {
  const all = getAvailableVoices();
  const ru = all.filter((v) => v.lang.toLowerCase().startsWith('ru'));
  return ru.length > 0 ? ru : all;
}

export function classifyVoiceGender(voice: SpeechSynthesisVoice): AgentVoiceGender | 'unknown' {
  const hay = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  if (MALE_HINTS.some((hint) => hay.includes(hint))) return 'male';
  if (FEMALE_HINTS.some((hint) => hay.includes(hint))) return 'female';
  return 'unknown';
}

export function pickBestVoice(
  gender: AgentVoiceGender,
  preferredUri?: string,
): SpeechSynthesisVoice | null {
  const all = getAvailableVoices();
  if (all.length === 0) return null;

  if (preferredUri) {
    const exact = all.find((v) => v.voiceURI === preferredUri);
    if (exact) return exact;
  }

  const ru = all.filter((v) => v.lang.toLowerCase().startsWith('ru'));
  const pool = ru.length > 0 ? ru : all;

  // Prefer natural/neural voices matching gender
  const matched = pool.filter((v) => classifyVoiceGender(v) === gender);
  if (matched.length > 0) {
    const neural = matched.find((v) => /natural|neural|google|microsoft|yandex|enhanced/i.test(v.name));
    return neural ?? matched[0];
  }

  // Fallback to any Russian voice
  const ruNeural = pool.find((v) => /natural|neural|google|microsoft/i.test(v.name));
  return ruNeural ?? pool[0] ?? null;
}

export function stopSpeaking(): void {
  if (!isTtsSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore synth errors
  }
}

export function speakText(
  text: string,
  options: {
    gender: AgentVoiceGender;
    voiceUri?: string;
    pitch?: number;
    rate?: number;
    volume?: number; // 0..1
    onStart?: () => void;
    onEnd?: () => void;
  },
): boolean {
  if (!isTtsSupported()) {
    options.onEnd?.();
    return false;
  }
  const clean = text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[*_#`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) {
    options.onEnd?.();
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    const voice = pickBestVoice(options.gender, options.voiceUri);
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang || 'ru-RU';
    } else {
      utter.lang = 'ru-RU';
    }
    const basePitch = options.pitch ?? (options.gender === 'male' ? 0.92 : 1.1);
    utter.pitch = Math.max(0.5, Math.min(2, basePitch));
    utter.rate = Math.max(0.6, Math.min(1.6, options.rate ?? 1.02));
    utter.volume = Math.max(0, Math.min(1, options.volume ?? 0.9));

    utter.onstart = () => options.onStart?.();
    utter.onend = () => options.onEnd?.();
    utter.onerror = () => options.onEnd?.();

    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    options.onEnd?.();
    return false;
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSttSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export interface SttController {
  stop: () => void;
  abort: () => void;
}

export function startSpeechRecognition(callbacks: {
  onInterim?: (text: string) => void;
  onFinal?: (text: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}): SttController | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError?.('Ваш браузер не поддерживает голосовой ввод (Web Speech API). Используйте текст.');
    callbacks.onEnd?.();
    return null;
  }

  let finalTranscript = '';
  const recognition = new Ctor();
  recognition.lang = 'ru-RU';
  recognition.interimResults = true;
  recognition.continuous = false;

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const res = event.results[i];
      const chunk = res[0]?.transcript ?? '';
      if (res.isFinal) finalTranscript += chunk;
      else interim += chunk;
    }
    const combined = `${finalTranscript}${interim}`.trim();
    if (combined) callbacks.onInterim?.(combined);
  };

  recognition.onerror = (event) => {
    const code = event.error ?? '';
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      callbacks.onError?.('Доступ к микрофону запрещён. Разрешите микрофон в браузере или напишите текстом.');
    } else if (code === 'no-speech') {
      callbacks.onError?.('Речь не распознана — попробуйте ещё раз.');
    } else if (code !== 'aborted') {
      callbacks.onError?.('Ошибка распознавания речи. Попробуйте текстовый ввод.');
    }
  };

  recognition.onend = () => {
    const clean = finalTranscript.trim();
    if (clean) callbacks.onFinal?.(clean);
    callbacks.onEnd?.();
  };

  try {
    recognition.start();
  } catch {
    callbacks.onError?.('Не удалось запустить микрофон.');
    callbacks.onEnd?.();
    return null;
  }

  return {
    stop: () => {
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
    },
    abort: () => {
      try {
        recognition.abort();
      } catch {
        // Ignore abort errors
      }
    },
  };
}
