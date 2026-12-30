/**
 * Dedicated Web Worker for ONNX/WASM TTS inference with persistent warm session.
 * Keeps `onnxruntime-web` loading and inference strictly off the UI thread so
 * animations and Chibi/Waifu HUD stay locked at 60 FPS.
 */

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

function encodeFloat32ToWavArrayBuffer(samples: Float32Array, sampleRate: number): ArrayBuffer {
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

function textToPiperPhonemeIds(text: string, phonemeIdMap: Record<string, number[]>): bigint[] {
  const ids: bigint[] = [];
  const bos = phonemeIdMap['^']?.[0] ?? 1;
  const eos = phonemeIdMap['$']?.[0] ?? 2;
  const pad = phonemeIdMap['_']?.[0] ?? 0;

  ids.push(BigInt(bos));
  const lower = text.toLowerCase();
  let matched = 0;
  for (const ch of lower) {
    const mapped = phonemeIdMap[ch] ?? phonemeIdMap[ch.normalize('NFD')[0] ?? ''];
    if (mapped && mapped.length > 0) {
      matched += 1;
      for (const id of mapped) {
        ids.push(BigInt(id));
        ids.push(BigInt(pad));
      }
    }
  }
  ids.push(BigInt(eos));
  if (matched === 0) {
    throw new Error('Конфиг ONNX-модели использует IPA-фонемы (требуется espeak-ng WASM) — активирован плавный fallback.');
  }
  return ids;
}

export type OnnxWorkerRequest =
  | { type: 'warmup'; requestId: string; packId: string; modelBytes: ArrayBuffer; configJson: string }
  | { type: 'synth'; requestId: string; packId: string; text: string; speakerId: number; rate: number; defaultSampleRate: number }
  | { type: 'evict'; packId?: string };

export type OnnxWorkerResponse =
  | { type: 'warmed'; requestId: string; packId: string; warmupMs: number }
  | { type: 'synth_done'; requestId: string; wavBuffer: ArrayBuffer; sampleRate: number; synthesisMs: number }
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
      const lengthScale = Math.max(0.5, Math.min(2.0, baseLengthScale / Math.max(0.6, Math.min(1.6, req.rate))));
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
      const wavBuffer = encodeFloat32ToWavArrayBuffer(wavTensor.data, sampleRate);
      post(
        {
          type: 'synth_done',
          requestId: req.requestId,
          wavBuffer,
          sampleRate,
          synthesisMs: Math.round(performance.now() - t0),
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
