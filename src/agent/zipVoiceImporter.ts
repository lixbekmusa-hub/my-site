/**
 * Client-side Streaming `.zip` Voice Pack Importer (NO 250 MB limit!).
 *
 * - Uses real `navigator.storage.estimate()` quota check (up to 70% free space / 2 GB ceiling).
 * - Offloads streaming `BlobReader` extraction into `zipImportWorker.ts` (Web Worker)
 *   so large 300 MB–1.5 GB archives never freeze the UI or blow up RAM.
 * - Falls back cleanly to `@zip.js/zip.js` streaming on main thread when `Worker` is unavailable
 *   (e.g., Node/tsx tests).
 */
import {
  checkQuotaForBytes,
  getStorageQuotaEstimate,
  isOpfsAvailable,
  saveSingleVoicePackBlob,
  saveVoicePackMetadata,
  type VoicePackFileEntry,
  type VoicePackRecord,
  type VoicePackSpeaker,
  type VoicePackType,
  type VoiceReactionCategory,
  type VoiceStorageBackend,
} from './voicePackDb';
import type { Entry, FileEntry } from '@zip.js/zip.js';
import type { ZipScanSummary, ZipWorkerRequest, ZipWorkerResponse } from './zipImportWorker';
import {
  AUDIO_EXTS,
  AUDIO_MIME_MAP,
  classifyAudioCategory,
  emptyCategories,
  getBaseName,
  getExt,
  isJunkEntry,
  parseManifestMapping,
  parsePiperSpeakers,
  selectOptimalOnnxModel,
  stripZipExtension,
  UNSUPPORTED_WEIGHT_EXTS,
} from './zipImportHelpers';

export type ImportStage = 'reading' | 'analyzing' | 'saving' | 'done' | 'error';

export interface VoiceImportProgress {
  stage: ImportStage;
  pct: number;
  detail: string;
}

export interface VoiceImportOptions {
  saveHeavyWeights?: boolean;
  onProgress?: (p: VoiceImportProgress) => void;
}

export type { ZipScanSummary };

function canUseWorker(): boolean {
  return typeof Worker !== 'undefined' && typeof window !== 'undefined';
}

function createZipWorker(): Worker {
  return new Worker(new URL('./zipImportWorker.ts', import.meta.url), { type: 'module' });
}

function isZipFile(file: File): boolean {
  return (
    file.name.toLowerCase().endsWith('.zip') ||
    file.type === 'application/zip' ||
    file.type === 'application/x-zip-compressed'
  );
}

/**
 * Fast central-directory scan of a `.zip` file (0 bytes extracted into RAM).
 */
export async function scanZipVoicePack(file: File): Promise<ZipScanSummary> {
  if (!isZipFile(file)) {
    throw new Error('Выберите архив в формате .zip.');
  }
  if (!canUseWorker()) {
    const { BlobReader, ZipReader } = await import('@zip.js/zip.js');
    const reader = new ZipReader(new BlobReader(file));
    try {
      const entries = await reader.getEntries();
      const onnxCandidates: Array<{ path: string; size: number }> = [];
      const unsupported: string[] = [];
      let audioCount = 0;
      let totalBytes = 0;
      let cleanCount = 0;

      for (const entry of entries) {
        if (entry.directory || isJunkEntry(entry.filename)) continue;
        cleanCount += 1;
        const norm = entry.filename.replace(/\\/g, '/').replace(/^\/+/, '');
        const ext = getExt(norm);
        totalBytes += entry.uncompressedSize ?? 0;
        if (ext === 'onnx') onnxCandidates.push({ path: norm, size: entry.uncompressedSize ?? 0 });
        else if (AUDIO_EXTS.has(ext)) audioCount += 1;
        else if (UNSUPPORTED_WEIGHT_EXTS.has(ext)) unsupported.push(norm);
      }
      const opt = selectOptimalOnnxModel(onnxCandidates);
      return {
        fileName: file.name,
        archiveBytes: file.size,
        estimatedUncompressedBytes: totalBytes,
        entryCount: cleanCount,
        onnxCount: onnxCandidates.length,
        chosenOnnx: opt.chosen,
        skippedOnnxDuplicates: opt.skipped,
        audioCount,
        unsupportedCount: unsupported.length,
        unsupportedSample: unsupported.slice(0, 8),
        detectedType: opt.chosen ? 'onnx' : unsupported.length > 0 ? 'external_required' : 'audiopack',
      };
    } finally {
      await reader.close().catch(() => {});
    }
  }

  return new Promise<ZipScanSummary>((resolve, reject) => {
    const worker = createZipWorker();
    const requestId = crypto.randomUUID();
    worker.onmessage = (event: MessageEvent<ZipWorkerResponse>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;
      if (msg.type === 'scan_done') {
        worker.terminate();
        resolve(msg.summary);
      } else if (msg.type === 'error') {
        worker.terminate();
        reject(new Error(msg.message));
      }
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error('Ошибка запуска фонового потока сканирования .zip.'));
    };
    const payload: ZipWorkerRequest = { kind: 'scan', requestId, file };
    worker.postMessage(payload);
  });
}

async function importViaMainThreadFallback(
  file: File,
  packId: string,
  saveHeavyWeights: boolean,
  onProgress?: (p: VoiceImportProgress) => void,
): Promise<VoicePackRecord> {
  const { BlobReader, BlobWriter, TextWriter, ZipReader } = await import('@zip.js/zip.js');
  const reader = new ZipReader(new BlobReader(file));
  try {
    onProgress?.({ stage: 'reading', pct: 8, detail: `Потоковое чтение ${file.name}…` });
    const entries = await reader.getEntries();
    const validEntries: FileEntry[] = entries.filter((e): e is FileEntry => !(e as Entry).directory && !isJunkEntry(e.filename));
    if (validEntries.length === 0) {
      throw new Error('Архив .zip пуст или содержит только служебные файлы.');
    }

    const onnxCandidates: Array<{ path: string; size: number }> = [];
    let manifestEntry: FileEntry | null = null;
    let hasEspeakData = false;
    let totalRawBytes = 0;

    for (const entry of validEntries) {
      const norm = entry.filename.replace(/\\/g, '/').replace(/^\/+/, '');
      const lowName = getBaseName(norm).toLowerCase();
      const ext = getExt(norm);
      totalRawBytes += entry.uncompressedSize ?? 0;
      if (norm.toLowerCase().includes('espeak-ng-data')) hasEspeakData = true;
      if (lowName === 'manifest.json' && !manifestEntry) manifestEntry = entry;
      if (ext === 'onnx') onnxCandidates.push({ path: norm, size: entry.uncompressedSize ?? 0 });
    }

    const { chosen: optimalOnnxPath, skipped: skippedDuplicates } = selectOptimalOnnxModel(onnxCandidates);
    const skippedSet = new Set(skippedDuplicates);
    let manifestMap = new Map<string, VoiceReactionCategory>();
    let manifestLoaded = false;
    if (manifestEntry) {
      try {
        manifestMap = parseManifestMapping(JSON.parse(await manifestEntry.getData(new TextWriter())));
        manifestLoaded = manifestMap.size > 0;
      } catch {
        // Ignore invalid manifest
      }
    }

    const fileEntries: VoicePackFileEntry[] = [];
    const categories = emptyCategories();
    const unsupportedFiles: string[] = [];
    let onnxConfigPath: string | undefined;
    let tokensPath: string | undefined;
    let sampleRate: number | undefined;
    let language: string | undefined;
    let speakers: VoicePackSpeaker[] = [];
    let persistedBytes = 0;
    let skippedBytes = 0;
    let weightsSaved = false;
    let backend: VoiceStorageBackend = (await isOpfsAvailable()) ? 'opfs' : 'indexeddb';

    for (let i = 0; i < validEntries.length; i += 1) {
      const entry = validEntries[i];
      const normPath = entry.filename.replace(/\\/g, '/').replace(/^\/+/, '');
      const name = getBaseName(normPath);
      const lowName = name.toLowerCase();
      const ext = getExt(normPath);
      const size = entry.uncompressedSize ?? 0;

      onProgress?.({
        stage: 'saving',
        pct: 12 + Math.round(((i + 1) / validEntries.length) * 82),
        detail: `Извлечение: ${name}`,
      });

      let kind: VoicePackFileEntry['kind'] = 'other';
      let category: VoiceReactionCategory | undefined;
      let mimeType = 'application/octet-stream';
      let shouldPersist = false;

      if (ext === 'onnx') {
        kind = 'onnx';
        if (normPath === optimalOnnxPath) {
          shouldPersist = true;
          weightsSaved = true;
        } else {
          skippedBytes += size;
        }
      } else if (lowName.endsWith('.onnx.json') || lowName === 'config.json' || lowName === 'manifest.json') {
        kind = 'config';
        mimeType = 'application/json';
        shouldPersist = true;
        if ((lowName.endsWith('.onnx.json') || lowName === 'config.json') && !onnxConfigPath) {
          onnxConfigPath = normPath;
        }
        if (lowName.endsWith('.onnx.json') || lowName === 'config.json') {
          try {
            const cfg = JSON.parse(await entry.getData(new TextWriter())) as Record<string, unknown>;
            const audioCfg = cfg.audio && typeof cfg.audio === 'object' ? (cfg.audio as Record<string, unknown>) : null;
            if (typeof audioCfg?.sample_rate === 'number') sampleRate = audioCfg.sample_rate;
            else if (typeof cfg.sample_rate === 'number') sampleRate = cfg.sample_rate;
            const langCfg = cfg.language && typeof cfg.language === 'object' ? (cfg.language as Record<string, unknown>) : null;
            if (typeof langCfg?.code === 'string') language = langCfg.code;
            else if (typeof cfg.language === 'string') language = cfg.language;
            const parsedSpeakers = parsePiperSpeakers(cfg);
            if (parsedSpeakers.length > 0) speakers = parsedSpeakers;
          } catch {
            // Keep defaults
          }
        }
      } else if (lowName === 'tokens.txt' || lowName === 'vocab.txt' || lowName === 'lexicon.txt') {
        kind = 'tokens';
        mimeType = 'text/plain; charset=utf-8';
        shouldPersist = true;
        if (!tokensPath) tokensPath = normPath;
      } else if (AUDIO_EXTS.has(ext)) {
        kind = 'audio';
        mimeType = AUDIO_MIME_MAP[ext] ?? 'audio/mpeg';
        category =
          manifestMap.get(normPath.toLowerCase()) ??
          manifestMap.get(lowName) ??
          classifyAudioCategory(normPath);
        shouldPersist = true;
        categories[category].push(normPath);
      } else if (UNSUPPORTED_WEIGHT_EXTS.has(ext)) {
        kind = 'unsupported';
        unsupportedFiles.push(normPath);
        if (saveHeavyWeights) {
          shouldPersist = true;
          weightsSaved = true;
        } else {
          skippedBytes += size;
        }
      }

      if (shouldPersist && !skippedSet.has(normPath)) {
        const blob = await entry.getData(new BlobWriter(mimeType));
        backend = await saveSingleVoicePackBlob(packId, normPath, blob, mimeType);
        persistedBytes += size;
      }

      fileEntries.push({ path: normPath, name, ext, size, kind, category, persisted: shouldPersist });
    }

    const audioCount = Object.values(categories).reduce((sum, arr) => sum + arr.length, 0);
    let type: VoicePackType;
    let externalHint: string | undefined;

    if (optimalOnnxPath) {
      type = 'onnx';
    } else if (unsupportedFiles.length > 0) {
      type = 'external_required';
      externalHint = weightsSaved
        ? 'Обнаружена RVC (.pth) модель — веса сохранены. Для живой генерации подключите локальный RVC-сервер.'
        : 'Обнаружена RVC (.pth) модель — для живой генерации подключите локальный RVC-сервер или выберите ONNX/аудио-пак.';
    } else if (audioCount > 0) {
      type = 'audiopack';
    } else {
      throw new Error('В архиве не найдено ни ONNX-модели, ни аудиофайлов, ни весов RVC.');
    }

    const record: VoicePackRecord = {
      id: packId,
      name: stripZipExtension(file.name),
      originalFileName: file.name,
      type,
      sizeBytes: persistedBytes || totalRawBytes,
      archiveBytes: file.size,
      skippedBytes,
      storageBackend: backend,
      fileCount: fileEntries.length,
      importedAt: Date.now(),
      language: language ?? 'ru',
      sampleRate,
      onnxModelPath: optimalOnnxPath,
      onnxConfigPath,
      tokensPath,
      hasEspeakData,
      speakers,
      categories,
      audioCount,
      files: fileEntries,
      unsupportedFiles,
      skippedDuplicates,
      externalHint,
      weightsSaved,
      manifestLoaded,
    };
    await saveVoicePackMetadata(record);
    onProgress?.({ stage: 'done', pct: 100, detail: `Импортировано: ${record.name}` });
    return record;
  } finally {
    await reader.close().catch(() => {});
  }
}

/**
 * Main streaming ZIP voice importer: checks real browser storage quota (no 250 MB cap!),
 * runs extraction inside a dedicated Web Worker straight into OPFS (with IndexedDB fallback),
 * and saves compact metadata to IndexedDB.
 */
export async function importVoicePackFromZip(
  file: File,
  optionsOrProgress?: VoiceImportOptions | ((p: VoiceImportProgress) => void),
): Promise<VoicePackRecord> {
  const options: VoiceImportOptions =
    typeof optionsOrProgress === 'function'
      ? { onProgress: optionsOrProgress }
      : (optionsOrProgress ?? {});
  const onProgress = options.onProgress;
  const saveHeavyWeights = Boolean(options.saveHeavyWeights);

  if (!isZipFile(file)) {
    throw new Error('Выберите архив в формате .zip.');
  }

  onProgress?.({ stage: 'reading', pct: 4, detail: 'Проверка свободной квоты хранилища…' });
  const quota = await getStorageQuotaEstimate();
  // Estimate conservatively using archive size (unless RVC heavy weights are skipped)
  if (saveHeavyWeights || file.size > 0) {
    const check = checkQuotaForBytes(quota, Math.min(file.size, saveHeavyWeights ? file.size : Math.round(file.size * 0.4)));
    if (!check.allowed) {
      throw new Error(check.warning ?? 'Недостаточно свободного места в браузере.');
    }
  }

  const packId = crypto.randomUUID();

  if (!canUseWorker()) {
    return importViaMainThreadFallback(file, packId, saveHeavyWeights, onProgress);
  }

  const preferOpfs = await isOpfsAvailable();

  return new Promise<VoicePackRecord>((resolve, reject) => {
    const worker = createZipWorker();
    const requestId = crypto.randomUUID();
    const pendingIdbWrites: Promise<unknown>[] = [];

    worker.onmessage = (event: MessageEvent<ZipWorkerResponse>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;

      if (msg.type === 'progress') {
        onProgress?.({ stage: msg.stage, pct: msg.pct, detail: msg.detail });
      } else if (msg.type === 'idb_blob') {
        pendingIdbWrites.push(
          saveSingleVoicePackBlob(msg.packId, msg.path, msg.blob, msg.mimeType).catch(() => {}),
        );
      } else if (msg.type === 'import_done') {
        void Promise.all(pendingIdbWrites)
          .then(() => saveVoicePackMetadata(msg.record))
          .then((saved) => {
            worker.terminate();
            onProgress?.({ stage: 'done', pct: 100, detail: `Импортировано: ${saved.name}` });
            resolve(saved);
          })
          .catch((err: unknown) => {
            worker.terminate();
            reject(err);
          });
      } else if (msg.type === 'error') {
        worker.terminate();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = () => {
      worker.terminate();
      // Fallback transparently to main-thread streaming if Worker failed to spin up
      void importViaMainThreadFallback(file, packId, saveHeavyWeights, onProgress)
        .then(resolve)
        .catch(reject);
    };

    const payload: ZipWorkerRequest = {
      kind: 'import',
      requestId,
      packId,
      file,
      saveHeavyWeights,
      preferOpfs,
    };
    worker.postMessage(payload);
  });
}
