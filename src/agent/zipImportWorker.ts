/**
 * Dedicated Web Worker for streaming `.zip` voice pack inspection & extraction.
 *
 * - Reads directly from `File` via `@zip.js/zip.js` `BlobReader` (ZERO `file.arrayBuffer()`!).
 * - Extracts ONE entry at a time straight into OPFS via `FileSystemWritableFileStream`
 *   (or yields single Blob fallback messages if OPFS is unavailable).
 * - Never keeps the whole archive or all unpacked buffers in RAM.
 */
import { BlobReader, BlobWriter, TextWriter, ZipReader, type Entry, type FileEntry } from '@zip.js/zip.js';

function isFileEntry(entry: Entry): entry is FileEntry {
  return !entry.directory;
}
import { getOpfsEntryName, type VoicePackFileEntry, type VoicePackRecord, type VoicePackSpeaker, type VoicePackType, type VoiceReactionCategory, type VoiceStorageBackend } from './voicePackDb';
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

const OPFS_ROOT_FOLDER = 'netguard_voice_packs';
const MAX_AUDIO_PREVIEW_FOR_RVC = 12;

export interface ZipWorkerScanRequest {
  kind: 'scan';
  requestId: string;
  file: File;
}

export interface ZipWorkerImportRequest {
  kind: 'import';
  requestId: string;
  packId: string;
  file: File;
  saveHeavyWeights: boolean;
  preferOpfs: boolean;
}

export type ZipWorkerRequest = ZipWorkerScanRequest | ZipWorkerImportRequest;

export interface ZipScanSummary {
  fileName: string;
  archiveBytes: number;
  estimatedUncompressedBytes: number;
  entryCount: number;
  onnxCount: number;
  chosenOnnx?: string;
  skippedOnnxDuplicates: string[];
  audioCount: number;
  unsupportedCount: number;
  unsupportedSample: string[];
  detectedType: VoicePackType;
}

export type ZipWorkerResponse =
  | { type: 'progress'; requestId: string; stage: 'reading' | 'analyzing' | 'saving' | 'done'; pct: number; detail: string }
  | { type: 'scan_done'; requestId: string; summary: ZipScanSummary }
  | { type: 'idb_blob'; requestId: string; packId: string; path: string; mimeType: string; blob: Blob }
  | { type: 'import_done'; requestId: string; record: VoicePackRecord }
  | { type: 'error'; requestId: string; message: string };

function post(msg: ZipWorkerResponse, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    (self as unknown as Worker).postMessage(msg, transfer);
  } else {
    (self as unknown as Worker).postMessage(msg);
  }
}

async function openWorkerOpfsDir(packId: string): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (!self.navigator?.storage?.getDirectory) return null;
    const root = await self.navigator.storage.getDirectory();
    const nsDir = await root.getDirectoryHandle(OPFS_ROOT_FOLDER, { create: true });
    return await nsDir.getDirectoryHandle(packId, { create: true });
  } catch {
    return null;
  }
}

async function handleScan(req: ZipWorkerScanRequest): Promise<void> {
  const reader = new ZipReader(new BlobReader(req.file));
  try {
    post({ type: 'progress', requestId: req.requestId, stage: 'reading', pct: 15, detail: `Сканирование оглавления ${req.file.name}…` });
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
    const detectedType: VoicePackType = opt.chosen
      ? 'onnx'
      : unsupported.length > 0
        ? 'external_required'
        : 'audiopack';

    post({
      type: 'scan_done',
      requestId: req.requestId,
      summary: {
        fileName: req.file.name,
        archiveBytes: req.file.size,
        estimatedUncompressedBytes: totalBytes,
        entryCount: cleanCount,
        onnxCount: onnxCandidates.length,
        chosenOnnx: opt.chosen,
        skippedOnnxDuplicates: opt.skipped,
        audioCount,
        unsupportedCount: unsupported.length,
        unsupportedSample: unsupported.slice(0, 8),
        detectedType,
      },
    });
  } finally {
    await reader.close().catch(() => {});
  }
}

async function handleImport(req: ZipWorkerImportRequest): Promise<void> {
  const reader = new ZipReader(new BlobReader(req.file));
  try {
    post({ type: 'progress', requestId: req.requestId, stage: 'reading', pct: 6, detail: `Открытие потока ${req.file.name}…` });
    const entries = await reader.getEntries();
    const validEntries: FileEntry[] = entries.filter((e): e is FileEntry => isFileEntry(e) && !isJunkEntry(e.filename));
    if (validEntries.length === 0) {
      throw new Error('Архив .zip пуст или содержит только служебные файлы.');
    }

    // Pass 1: fast central-directory metadata inspection (0 bytes extracted!)
    const onnxCandidates: Array<{ path: string; size: number }> = [];
    let manifestEntry: FileEntry | null = null;
    let hasEspeakData = false;
    let totalRawBytes = 0;
    let totalAudioCount = 0;
    let hasUnsupportedWeights = false;

    for (const entry of validEntries) {
      const norm = entry.filename.replace(/\\/g, '/').replace(/^\/+/, '');
      const lowName = getBaseName(norm).toLowerCase();
      const ext = getExt(norm);
      totalRawBytes += entry.uncompressedSize ?? 0;

      if (norm.toLowerCase().includes('espeak-ng-data')) hasEspeakData = true;
      if (lowName === 'manifest.json' && !manifestEntry) manifestEntry = entry;
      if (ext === 'onnx') onnxCandidates.push({ path: norm, size: entry.uncompressedSize ?? 0 });
      else if (AUDIO_EXTS.has(ext)) totalAudioCount += 1;
      else if (UNSUPPORTED_WEIGHT_EXTS.has(ext)) hasUnsupportedWeights = true;
    }

    const { chosen: optimalOnnxPath, skipped: skippedDuplicates } = selectOptimalOnnxModel(onnxCandidates);
    const skippedSet = new Set(skippedDuplicates);

    let manifestMap = new Map<string, VoiceReactionCategory>();
    let manifestLoaded = false;
    if (manifestEntry) {
      try {
        const rawText = await manifestEntry.getData(new TextWriter());
        manifestMap = parseManifestMapping(JSON.parse(rawText));
        manifestLoaded = manifestMap.size > 0;
      } catch {
        // Ignore invalid manifest.json
      }
    }

    const opfsDir = req.preferOpfs ? await openWorkerOpfsDir(req.packId) : null;
    const storageBackend: VoiceStorageBackend = opfsDir ? 'opfs' : 'indexeddb';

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
    let audioSavedForRvc = 0;

    // Pass 2: stream entry-by-entry directly into OPFS (or single Blob fallback)
    const totalCount = validEntries.length;
    for (let i = 0; i < totalCount; i += 1) {
      const entry = validEntries[i];
      const normPath = entry.filename.replace(/\\/g, '/').replace(/^\/+/, '');
      const name = getBaseName(normPath);
      const lowName = name.toLowerCase();
      const ext = getExt(normPath);
      const size = entry.uncompressedSize ?? 0;

      const pct = 10 + Math.round(((i + 1) / totalCount) * 84);
      if (i === 0 || i % 2 === 0 || i === totalCount - 1 || size > 5 * 1024 * 1024) {
        post({
          type: 'progress',
          requestId: req.requestId,
          stage: 'saving',
          pct,
          detail: `${storageBackend === 'opfs' ? 'OPFS' : 'IDB'}: ${name} (${i + 1}/${totalCount})`,
        });
      }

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
            const cfgText = await entry.getData(new TextWriter());
            const cfg = JSON.parse(cfgText) as Record<string, unknown>;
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

        // If archive already has an ONNX model or huge RVC training dataset, keep preview samples only
        if (optimalOnnxPath && totalAudioCount > 8) {
          if (audioSavedForRvc < 4) {
            shouldPersist = true;
            audioSavedForRvc += 1;
            categories[category].push(normPath);
          } else {
            skippedBytes += size;
          }
        } else if (hasUnsupportedWeights && !optimalOnnxPath && totalAudioCount > MAX_AUDIO_PREVIEW_FOR_RVC) {
          if (audioSavedForRvc < MAX_AUDIO_PREVIEW_FOR_RVC) {
            shouldPersist = true;
            audioSavedForRvc += 1;
            categories[category].push(normPath);
          } else {
            skippedBytes += size;
          }
        } else {
          shouldPersist = true;
          categories[category].push(normPath);
        }
      } else if (UNSUPPORTED_WEIGHT_EXTS.has(ext)) {
        kind = 'unsupported';
        unsupportedFiles.push(normPath);
        if (req.saveHeavyWeights) {
          shouldPersist = true;
          weightsSaved = true;
        } else {
          skippedBytes += size;
        }
      }

      if (shouldPersist && !skippedSet.has(normPath)) {
        if (opfsDir) {
          const fh = await opfsDir.getFileHandle(getOpfsEntryName(normPath), { create: true });
          const writable = await fh.createWritable();
          // True streaming write straight from ZIP entry into OPFS file handle!
          await entry.getData(writable);
        } else {
          const blob = await entry.getData(new BlobWriter(mimeType));
          post({
            type: 'idb_blob',
            requestId: req.requestId,
            packId: req.packId,
            path: normPath,
            mimeType,
            blob,
          });
        }
        persistedBytes += size;
      }

      fileEntries.push({
        path: normPath,
        name,
        ext,
        size,
        kind,
        category,
        persisted: shouldPersist,
      });
    }

    const audioCount = Object.values(categories).reduce((sum, arr) => sum + arr.length, 0);

    let type: VoicePackType;
    let externalHint: string | undefined;

    if (optimalOnnxPath) {
      type = 'onnx';
      if (!onnxConfigPath) {
        externalHint = 'Найден .onnx без config.json / .onnx.json — при синтезе может включиться плавный fallback.';
      } else if (skippedDuplicates.length > 0) {
        externalHint = `Автовыбор оптимальной модели: пропущены дубликаты (${skippedDuplicates.length}), чтобы сэкономить память.`;
      }
    } else if (unsupportedFiles.length > 0) {
      type = 'external_required';
      externalHint = weightsSaved
        ? `Обнаружена RVC/PyTorch модель (${unsupportedFiles.length} ф.) — веса сохранены в ${storageBackend.toUpperCase()}. Для живой генерации подключите локальный RVC-сервер.`
        : `Обнаружена RVC/PyTorch модель (${unsupportedFiles.length} ф.) — тяжёлые веса пропущены для экономии места${audioCount > 0 ? `, извлечены ${audioCount} аудио-превью` : ''}. Для живой генерации подключите локальный RVC-сервер или выберите ONNX/аудио-пак.`;
    } else if (audioCount > 0) {
      type = 'audiopack';
    } else {
      throw new Error(
        'В архиве не найдено ни ONNX-модели (.onnx), ни поддерживаемых аудиофайлов (.wav/.mp3/.ogg/.m4a/.flac), ни весов RVC (.pth/.safetensors).',
      );
    }

    post({ type: 'progress', requestId: req.requestId, stage: 'done', pct: 100, detail: 'Готово!' });

    const record: VoicePackRecord = {
      id: req.packId,
      name: stripZipExtension(req.file.name),
      originalFileName: req.file.name,
      type,
      sizeBytes: persistedBytes || totalRawBytes,
      archiveBytes: req.file.size,
      skippedBytes,
      storageBackend,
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

    post({ type: 'import_done', requestId: req.requestId, record });
  } finally {
    await reader.close().catch(() => {});
  }
}

self.onmessage = (event: MessageEvent<ZipWorkerRequest>) => {
  const req = event.data;
  if (!req) return;
  const run = req.kind === 'scan' ? handleScan(req) : handleImport(req);
  run.catch((err: unknown) => {
    post({
      type: 'error',
      requestId: req.requestId,
      message: err instanceof Error ? err.message : 'Ошибка потоковой распаковки .zip архива.',
    });
  });
};
