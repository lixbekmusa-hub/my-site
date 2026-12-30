/**
 * Dedicated Web Worker for ONNX/WASM TTS inference with:
 * - Persistent warm `InferenceSession`
 * - Lightweight built-in Russian Cyrillic -> eSpeak IPA mapper for Piper `ru_RU-irina-medium`
 * - In-worker WSOLA tempo-preserving pitch shifter + Anime Presence EQ (zero UI jank!)
 */
import {
  clampAnimeTuner,
  encodeMonoWavBuffer,
  processPcmWithAnimeTuner,
  type AnimeTunerConfig,
} from './audioDsp';

const ORT_CDN_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.mjs';
const ORT_WASM_PATHS = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';

interface OrtTensorLike {
  data: Float32Array | BigInt64Array | Int32Array;
  dims: readonly number[];
}

interface OrtSessionLike {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, OrtTensorLike>): Promise<Record<string, OrtTensorLike>>;
}

interface OrtModuleLike {
  env: { wasm: { wasmPaths: string; numThreads?: number } };
  InferenceSession: {
    create(buffer: ArrayBuffer | Uint8Array, options?: Record<string, unknown>): Promise<OrtSessionLike>;
  };
  Tensor: new (type: string, data: BigInt64Array | Float32Array | Int32Array, dims: number[]) => OrtTensorLike;
}

interface PiperConfig {
  audio?: { sample_rate?: number };
  sample_rate?: number;
  inference?: {
    noise_scale?: number;
    length_scale?: number;
    noise_w?: number;
  };
  phoneme_id_map?: Record<string, number[]>;
  espeak?: { voice?: string };
}

let ortPromise: Promise<OrtModuleLike> | null = null;
let warmPackId: string | null = null;
let warmSession: OrtSessionLike | null = null;
let warmConfig: PiperConfig = {};

async function loadOrt(): Promise<OrtModuleLike> {
  if (!ortPromise) {
    ortPromise = (async () => {
      const mod = (await import(/* @vite-ignore */ ORT_CDN_URL)) as unknown as OrtModuleLike;
      if (!mod?.InferenceSession || !mod?.Tensor) {
        throw new Error('Не удалось инициализировать onnxruntime-web с CDN.');
      }
      if (mod.env?.wasm) {
        mod.env.wasm.wasmPaths = ORT_WASM_PATHS;
        mod.env.wasm.numThreads = 1;
      }
      return mod;
    })().catch((err) => {
      ortPromise = null;
      throw err;
    });
  }
  return ortPromise;
}

// ---------- Lightweight Russian Cyrillic -> eSpeak IPA fallback ----------

const PALATAL_TRIGGERS = new Set(['е', 'ё', 'и', 'ю', 'я', 'ь']);
const RU_VOWELS = new Set(['а', 'е', 'ё', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я']);

const RU_TO_IPA_BASE: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'ɡ',
  д: 'd',
  е: 'e',
  ё: 'ˈo',
  ж: 'ʐ',
  з: 'z',
  и: 'i',
  й: 'j',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'x',
  ц: 't͡s',
  ч: 't͡ɕ',
  ш: 'ʂ',
  щ: 'ɕː',
  ъ: '',
  ы: 'ɨ',
  ь: '',
  э: 'e',
  ю: 'u',
  я: 'a',
};

const RU_PALATAL_CONS = new Set(['б', 'в', 'г', 'д', 'з', 'к', 'л', 'м', 'н', 'п', 'р', 'с', 'т', 'ф', 'х']);

function mapRuCharToIpaCandidates(ch: string, prev: string, next: string, phonemeIdMap: Record<string, number[]>): string[] {
  const result: string[] = [];
  const pickFirstAvailable = (...opts: string[]) => opts.find((o) => o && phonemeIdMap[o]);

  // Direct punctuation / whitespace
  if (ch === ' ' || ch === '.' || ch === ',' || ch === '!' || ch === '?' || ch === ':' || ch === ';' || ch === '-') {
    if (phonemeIdMap[ch]) result.push(ch);
    return result;
  }

  // Consonants with palatalization awareness
  if (RU_PALATAL_CONS.has(ch)) {
    const base = RU_TO_IPA_BASE[ch] ?? ch;
    const isSoft = PALATAL_TRIGGERS.has(next);
    if (isSoft) {
      const soft = pickFirstAvailable(`${base}ʲ`, `${base}j`, base);
      if (soft) result.push(soft);
      if (!phonemeIdMap[`${base}ʲ`] && phonemeIdMap['ʲ']) result.push('ʲ');
    } else {
      const hard = pickFirstAvailable(base, ch === 'г' ? 'g' : '');
      if (hard) result.push(hard);
    }
    return result;
  }

  // Special affricates / sibilants
  if (ch === 'ч') {
    const c = pickFirstAvailable('tɕ', 'tʃ', 't͡ɕ', 'ʧ');
    if (c) result.push(c);
    else {
      if (phonemeIdMap['t']) result.push('t');
      if (phonemeIdMap['ɕ']) result.push('ɕ');
      else if (phonemeIdMap['ʃ']) result.push('ʃ');
    }
    return result;
  }
  if (ch === 'ц') {
    const c = pickFirstAvailable('ts', 't͡s', 'ʦ');
    if (c) result.push(c);
    else {
      if (phonemeIdMap['t']) result.push('t');
      if (phonemeIdMap['s']) result.push('s');
    }
    return result;
  }
  if (ch === 'ш') {
    const s = pickFirstAvailable('ʂ', 'ʃ');
    if (s) result.push(s);
    return result;
  }
  if (ch === 'щ') {
    const s = pickFirstAvailable('ɕː', 'ɕ', 'ʃʲ', 'ʃ');
    if (s) result.push(s);
    return result;
  }
  if (ch === 'ж') {
    const z = pickFirstAvailable('ʐ', 'ʒ');
    if (z) result.push(z);
    return result;
  }

  // Iotated vowels (word-initial or after vowel/ь/ъ)
  const needsYod =
    !prev || prev === ' ' || RU_VOWELS.has(prev) || prev === 'ь' || prev === 'ъ' || /[,.!?;:-]/.test(prev);
  if ((ch === 'е' || ch === 'ё' || ch === 'ю' || ch === 'я') && needsYod) {
    if (phonemeIdMap['j']) result.push('j');
  }

  if (ch === 'ё') {
    const stress = pickFirstAvailable('ˈ');
    const v = pickFirstAvailable('o', 'ɵ');
    if (stress) result.push(stress);
    if (v) result.push(v);
    return result;
  }
  if (ch === 'ы') {
    const v = pickFirstAvailable('ɨ', 'ɪ', 'i');
    if (v) result.push(v);
    return result;
  }
  if (ch === 'е' || ch === 'э') {
    const v = pickFirstAvailable('e', 'ɛ', 'ʲe');
    if (v) result.push(v);
    return result;
  }

  const base = RU_TO_IPA_BASE[ch] ?? ch;
  if (base && phonemeIdMap[base]) {
    result.push(base);
  }
  return result;
}

function textToPiperPhonemeIds(text: string, phonemeIdMap: Record<string, number[]>): bigint[] {
  const ids: bigint[] = [];
  const bos = phonemeIdMap['^']?.[0] ?? 1;
  const eos = phonemeIdMap['$']?.[0] ?? 2;
  const pad = phonemeIdMap['_']?.[0] ?? 0;

  ids.push(BigInt(bos));
  const lower = text.toLowerCase();
  const isCyrillic = /[а-яё]/.test(lower);
  const directCyrillicSupport = Boolean(phonemeIdMap['а'] && phonemeIdMap['о'] && phonemeIdMap['к']);

  let matched = 0;
  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower[i];
    if (!isCyrillic || directCyrillicSupport) {
      const mapped = phonemeIdMap[ch] ?? phonemeIdMap[ch.normalize('NFD')[0] ?? ''];
      if (mapped && mapped.length > 0) {
        matched += 1;
        for (const id of mapped) {
          ids.push(BigInt(id));
          ids.push(BigInt(pad));
        }
      }
      continue;
    }

    const prev = i > 0 ? lower[i - 1] : '';
    const next = i + 1 < lower.length ? lower[i + 1] : '';
    const ipaTokens = mapRuCharToIpaCandidates(ch, prev, next, phonemeIdMap);
    for (const tok of ipaTokens) {
      const mapped = phonemeIdMap[tok];
      if (mapped && mapped.length > 0) {
        matched += 1;
        for (const id of mapped) {
          ids.push(BigInt(id));
          ids.push(BigInt(pad));
        }
      }
    }
  }

  ids.push(BigInt(eos));
  if (matched === 0) {
    throw new Error('Фонемы ONNX-модели не совпали с текстом — активирован плавный fallback.');
  }
  return ids;
}

export type OnnxWorkerRequest =
  | { type: 'warmup'; requestId: string; packId: string; modelBytes: ArrayBuffer; configJson: string }
  | {
      type: 'synth';
      requestId: string;
      packId: string;
      text: string;
      speakerId: number;
      rate: number;
      defaultSampleRate: number;
      animeTuner?: AnimeTunerConfig;
    }
  | { type: 'evict'; packId?: string };

export type OnnxWorkerResponse =
  | { type: 'warmed'; requestId: string; packId: string; warmupMs: number }
  | { type: 'synth_done'; requestId: string; wavBuffer: ArrayBuffer; sampleRate: number; synthesisMs: number; dspMs: number }
  | { type: 'error'; requestId: string; message: string; needsReload?: boolean };

function post(msg: OnnxWorkerResponse, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    (self as unknown as Worker).postMessage(msg, transfer);
  } else {
    (self as unknown as Worker).postMessage(msg);
  }
}

self.onmessage = async (event: MessageEvent<OnnxWorkerRequest>) => {
  const req = event.data;
  if (!req) return;

  if (req.type === 'evict') {
    if (!req.packId || warmPackId === req.packId) {
      warmPackId = null;
      warmSession = null;
      warmConfig = {};
    }
    return;
  }

  try {
    if (req.type === 'warmup') {
      if (warmPackId === req.packId && warmSession) {
        post({ type: 'warmed', requestId: req.requestId, packId: req.packId, warmupMs: 0 });
        return;
      }
      const t0 = performance.now();
      const ort = await loadOrt();
      let parsedCfg: PiperConfig = {};
      if (req.configJson) {
        try {
          parsedCfg = JSON.parse(req.configJson) as PiperConfig;
        } catch {
          parsedCfg = {};
        }
      }
      const session = await ort.InferenceSession.create(new Uint8Array(req.modelBytes), {
        executionProviders: ['wasm'],
      });
      warmPackId = req.packId;
      warmSession = session;
      warmConfig = parsedCfg;
      post({
        type: 'warmed',
        requestId: req.requestId,
        packId: req.packId,
        warmupMs: Math.round(performance.now() - t0),
      });
      return;
    }

    if (req.type === 'synth') {
      if (!warmSession || warmPackId !== req.packId) {
        post({ type: 'error', requestId: req.requestId, message: 'ONNX-сессия не прогрета.', needsReload: true });
        return;
      }
      const phonemeMap = warmConfig.phoneme_id_map;
      if (!phonemeMap || typeof phonemeMap !== 'object') {
        throw new Error('В конфиге ONNX нет phoneme_id_map (поддерживаются Piper/VITS-совместимые модели). Включён Auto-Fallback.');
      }

      const t0 = performance.now();
      const ort = await loadOrt();
      const phonemeIds = textToPiperPhonemeIds(req.text, phonemeMap);
      const inputTensor = new ort.Tensor('int64', BigInt64Array.from(phonemeIds), [1, phonemeIds.length]);
      const lengthsTensor = new ort.Tensor('int64', BigInt64Array.from([BigInt(phonemeIds.length)]), [1]);
      const baseLengthScale = typeof warmConfig.inference?.length_scale === 'number' ? warmConfig.inference.length_scale : 1.0;
      // Keep Piper synthesis natural speed; tempo & pitch are handled precisely by WSOLA Anime Tuner below!
      const effectiveLengthRate = req.animeTuner ? 1.0 : Math.max(0.6, Math.min(1.6, req.rate));
      const lengthScale = Math.max(0.5, Math.min(2.0, baseLengthScale / effectiveLengthRate));
      const noiseScale = typeof warmConfig.inference?.noise_scale === 'number' ? warmConfig.inference.noise_scale : 0.667;
      const noiseW = typeof warmConfig.inference?.noise_w === 'number' ? warmConfig.inference.noise_w : 0.8;

      const feeds: Record<string, OrtTensorLike> = {
        input: inputTensor,
        input_lengths: lengthsTensor,
        scales: new ort.Tensor('float32', new Float32Array([noiseScale, lengthScale, noiseW]), [3]),
      };
      if (warmSession.inputNames.includes('sid')) {
        feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(Math.max(0, Math.round(req.speakerId)))]), [1]);
      }

      const outputs = await warmSession.run(feeds);
      const outputKey = warmSession.outputNames[0];
      const wavTensor = outputKey ? outputs[outputKey] : undefined;
      if (!wavTensor || !(wavTensor.data instanceof Float32Array) || wavTensor.data.length === 0) {
        throw new Error('ONNX-модель вернула пустой аудиобуфер.');
      }

      const sampleRate = warmConfig.audio?.sample_rate ?? warmConfig.sample_rate ?? req.defaultSampleRate ?? 22050;
      const synthesisMs = Math.round(performance.now() - t0);

      // Apply WSOLA tempo-preserving pitch shift + Anime Presence EQ right inside the Worker!
      const tuner = req.animeTuner ? clampAnimeTuner(req.animeTuner) : null;
      const { samples: finalSamples, dspMs } = tuner
        ? processPcmWithAnimeTuner(wavTensor.data, sampleRate, tuner)
        : { samples: wavTensor.data, dspMs: 0 };

      const wavBuffer = encodeMonoWavBuffer(finalSamples, sampleRate);
      post(
        {
          type: 'synth_done',
          requestId: req.requestId,
          wavBuffer,
          sampleRate,
          synthesisMs,
          dspMs,
        },
        [wavBuffer],
      );
    }
  } catch (err: unknown) {
    post({
      type: 'error',
      requestId: req.requestId,
      message: err instanceof Error ? err.message : 'Ошибка ONNX-воркера.',
    });
  }
};
