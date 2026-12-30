/**
 * Pure classification, duplicate-selection, and junk-filtering helpers shared
 * by `zipImportWorker.ts` (Web Worker) and `zipVoiceImporter.ts` (fallback/tests).
 */
import type {
  VoicePackSpeaker,
  VoiceReactionCategory,
} from './voicePackDb';

export const AUDIO_EXTS = new Set(['wav', 'mp3', 'ogg', 'm4a', 'flac', 'webm', 'aac']);
export const UNSUPPORTED_WEIGHT_EXTS = new Set(['pth', 'pt', 'index', 'safetensors', 'ckpt', 'pkl', 'joblib']);
export const KEEP_TXT_NAMES = new Set(['tokens.txt', 'vocab.txt', 'lexicon.txt']);

export const AUDIO_MIME_MAP: Record<string, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  webm: 'audio/webm',
  aac: 'audio/aac',
};

export function getExt(path: string): string {
  const base = path.split('/').pop() ?? path;
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function getBaseName(path: string): string {
  return path.split('/').pop() ?? path;
}

export function stripZipExtension(filename: string): string {
  return filename.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim() || 'Голосовой пакет';
}

export function isJunkEntry(rawPath: string): boolean {
  const norm = rawPath.replace(/\\/g, '/');
  if (!norm || norm.endsWith('/')) return true;
  if (norm.startsWith('__MACOSX/') || norm.includes('/__MACOSX/')) return true;
  const base = getBaseName(norm);
  const low = base.toLowerCase();
  if (base === '.DS_Store' || base === 'Thumbs.db' || base.startsWith('._')) return true;
  const ext = getExt(norm);
  if (ext === 'log' || ext === 'tmp' || ext === 'md' || ext === 'py' || ext === 'bat' || ext === 'sh') {
    return true;
  }
  if (ext === 'txt' && !KEEP_TXT_NAMES.has(low)) {
    return true;
  }
  return false;
}

export function emptyCategories(): Record<VoiceReactionCategory, string[]> {
  return {
    greeting: [],
    confirm: [],
    thinking: [],
    error: [],
    proactive: [],
    other: [],
  };
}

/**
 * Classifies an audio clip path/filename into reaction categories (RU + EN keywords).
 */
export function classifyAudioCategory(path: string): VoiceReactionCategory {
  const hay = path.toLowerCase().replace(/[_\-./]+/g, ' ');
  if (/(greet|hello|hi\b|welcome|open|start|intro|startup|привет|здрав|здаров|хай|салют|открыт|старт|добро)/i.test(hay)) {
    return 'greeting';
  }
  if (/(proactive|idle|tip|care|remind|sleep|posture|drink|break|advice|random|совет|напомин|забот|перерыв|осанк|сон|попей|отдых|рандом)/i.test(hay)) {
    return 'proactive';
  }
  if (/(error|warn|fail|alert|wrong|cancel|deny|stop|salt|sorry|bad|ошибк|вниман|тревог|отмен|нельзя|сбой|соль|прости|ой|стоп|опасн)/i.test(hay)) {
    return 'error';
  }
  if (/(think|hmm|wait|load|calc|process|analyz|working|moment|думаю|раздум|секунд|подожд|минут|хм|счита|анализ|загруз)/i.test(hay)) {
    return 'thinking';
  }
  if (/(confirm|success|done|ready|ok\b|okay|yes|roger|ack|saved|added|water|note|готов|принято|сделал|выполн|успех|подтверд|добав|открыл|сохран|вода|окей|(?<![а-яё])да(?![а-яё]))/i.test(hay)) {
    return 'confirm';
  }
  return 'other';
}

export function parsePiperSpeakers(configObj: Record<string, unknown>): VoicePackSpeaker[] {
  const out: VoicePackSpeaker[] = [];
  const map = configObj.speaker_id_map;
  if (map && typeof map === 'object' && !Array.isArray(map)) {
    for (const [name, rawId] of Object.entries(map as Record<string, unknown>)) {
      if (typeof rawId === 'number' && Number.isFinite(rawId)) {
        out.push({ id: Math.round(rawId), name: name.slice(0, 60) });
      }
    }
    if (out.length > 0) {
      return out.sort((a, b) => a.id - b.id);
    }
  }
  const numSpeakers = typeof configObj.num_speakers === 'number' ? Math.floor(configObj.num_speakers) : 0;
  if (numSpeakers > 1) {
    const cap = Math.min(numSpeakers, 64);
    for (let i = 0; i < cap; i += 1) {
      out.push({ id: i, name: `Спикер #${i}` });
    }
  }
  return out;
}

export function parseManifestMapping(manifestObj: unknown): Map<string, VoiceReactionCategory> {
  const result = new Map<string, VoiceReactionCategory>();
  if (!manifestObj || typeof manifestObj !== 'object') return result;

  const validCats = new Set<VoiceReactionCategory>([
    'greeting', 'confirm', 'thinking', 'error', 'proactive', 'other',
  ]);
  const root = manifestObj as Record<string, unknown>;
  const source = (root.categories && typeof root.categories === 'object'
    ? root.categories
    : root.clips && typeof root.clips === 'object'
      ? root.clips
      : root) as Record<string, unknown>;

  for (const [cat, list] of Object.entries(source)) {
    const low = cat.toLowerCase();
    const mapped: VoiceReactionCategory =
      low === 'success' ? 'confirm'
        : low === 'warning' ? 'error'
          : low === 'idle' ? 'proactive'
            : validCats.has(low as VoiceReactionCategory)
              ? (low as VoiceReactionCategory)
              : 'other';

    if (Array.isArray(list)) {
      for (const item of list) {
        if (typeof item === 'string') {
          result.set(item.toLowerCase(), mapped);
          result.set(getBaseName(item).toLowerCase(), mapped);
        } else if (item && typeof item === 'object' && typeof (item as { file?: unknown }).file === 'string') {
          const fp = (item as { file: string }).file;
          result.set(fp.toLowerCase(), mapped);
          result.set(getBaseName(fp).toLowerCase(), mapped);
        }
      }
    }
  }
  return result;
}

/**
 * Picks the optimal `.onnx` file when an archive ships duplicate precisions
 * (e.g., `model_fp32.onnx` + `model_fp16.onnx` + `model_int8.onnx`).
 */
export function selectOptimalOnnxModel(
  onnxCandidates: Array<{ path: string; size: number }>,
): { chosen: string | undefined; skipped: string[] } {
  if (onnxCandidates.length === 0) return { chosen: undefined, skipped: [] };
  if (onnxCandidates.length === 1) return { chosen: onnxCandidates[0].path, skipped: [] };

  const score = (c: { path: string; size: number }) => {
    const low = c.path.toLowerCase();
    if (/(q8|int8|quant|q4|fp16|uint8)/i.test(low)) return 0;
    if (/high|fp32|full/i.test(low)) return 2;
    return 1;
  };

  const sorted = [...onnxCandidates].sort((a, b) => {
    const sa = score(a);
    const sb = score(b);
    if (sa !== sb) return sa - sb;
    return a.size - b.size;
  });

  return {
    chosen: sorted[0].path,
    skipped: sorted.slice(1).map((x) => x.path),
  };
}
