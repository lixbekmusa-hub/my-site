import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  FileAudio,
  FileText,
  Film,
  Link2,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type { StudyDepthMode, StudySourceKind } from '../../../functions/api/study/studySchemas';
import {
  detectMaterialMode,
  detectSourceLanguageHint,
  extractQaItemsDeterministic,
  type StudyMaterialMode,
} from '../../../functions/api/study/qaExtractor';
import {
  STUDY_CATEGORIES,
  type StudyCategoryId,
  type StudyResource,
} from '../../data/studyResources';
import type { DifficultyLevel } from '../../types';
import {
  ACCEPTED_STUDY_EXTENSIONS,
  detectStudyFileKind,
  formatBytes,
} from '../../services/studySourceExtractor';
import {
  generateRemainingLessons,
  runStudyIngestPipeline,
  type StudyProgressUpdate,
} from '../../services/studyAiService';
import {
  STUDY_ACCENT_PALETTE,
  createCustomCategoryId,
  saveCustomCategory,
  type CustomStudyCategory,
  type GeneratedStudyLesson,
  type StudyAccentColorId,
  type StudySourceRecord,
} from '../../services/studySourcesDb';
import { ObsidianPanel } from '../ui/ObsidianUI';

interface AddStudySourceWizardProps {
  activeTab: string;
  customCategories: CustomStudyCategory[];
  onClose: () => void;
  onCategoryCreated: (cat: CustomStudyCategory) => void;
  onSourceCreated: (source: StudySourceRecord) => void;
  onLessonSaved: (lesson: GeneratedStudyLesson, source: StudySourceRecord) => void;
  onIngestFinished: (categoryId: string, source: StudySourceRecord) => void;
  onAddUrlResource: (item: StudyResource) => void;
}

type WizardTab = 'file' | 'paste' | 'url';

const SOURCE_BADGE: Record<StudySourceKind, { label: string; desc: string; icon: typeof FileText }> = {
  text: {
    label: '⚡ Текст — быстрый разбор',
    desc: 'Авто-кодировка UTF-8 / Windows-1251, быстрый план и карточки',
    icon: Zap,
  },
  pdf: {
    label: '📘 PDF — сбалансированный разбор по главам',
    desc: 'Локальный разбор страниц + авто-OCR для сканов',
    icon: BookOpen,
  },
  video: {
    label: '🎬 Видео MP4 — глубокий разбор (слайды + речь)',
    desc: 'Ключевые кадры + 16 кГц аудиочанки прямо в браузере',
    icon: Film,
  },
  audio: {
    label: '🎧 Аудио — расшифровка и перевод',
    desc: 'Фрагментация речи с таймкодами [MM:SS] и русская адаптация',
    icon: FileAudio,
  },
};

export function AddStudySourceWizard({
  activeTab,
  customCategories,
  onClose,
  onCategoryCreated,
  onSourceCreated,
  onLessonSaved,
  onIngestFinished,
  onAddUrlResource,
}: AddStudySourceWizardProps) {
  const [wizardTab, setWizardTab] = useState<WizardTab>('file');
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');
  const [depthMode, setDepthMode] = useState<StudyDepthMode>('auto');
  const [materialMode, setMaterialMode] = useState<StudyMaterialMode>('auto');

  const [targetCategoryId, setTargetCategoryId] = useState<string>(
    activeTab === 'github' ? 'networks' : activeTab,
  );
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState<StudyAccentColorId>('cyan');

  // Legacy URL bookmark fields
  const [urlTitle, setUrlTitle] = useState('');
  const [urlValue, setUrlValue] = useState('');
  const [urlDesc, setUrlDesc] = useState('');
  const [urlLevel, setUrlLevel] = useState<DifficultyLevel>('С нуля');
  const [urlCategory, setUrlCategory] = useState<StudyCategoryId>(
    STUDY_CATEGORIES.some((c) => c.id === activeTab) ? (activeTab as StudyCategoryId) : 'networks',
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<StudyProgressUpdate | null>(null);
  const [partialSource, setPartialSource] = useState<StudySourceRecord | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const detectedKind: StudySourceKind = useMemo(() => {
    if (wizardTab === 'paste') return 'text';
    if (selectedFile) return detectStudyFileKind(selectedFile.name, selectedFile.type);
    return 'pdf';
  }, [selectedFile, wizardTab]);

  const badgeMeta = SOURCE_BADGE[detectedKind];
  const BadgeIcon = badgeMeta.icon;

  const pastePreview = useMemo(() => {
    if (wizardTab !== 'paste' || pastedText.trim().length < 80) return null;
    const qaCount = extractQaItemsDeterministic(pastedText).length;
    const det = detectMaterialMode(pastedText, materialMode, qaCount);
    const lang = detectSourceLanguageHint(pastedText);
    return { mode: det.mode, qaCount, lang, chars: pastedText.length };
  }, [wizardTab, pastedText, materialMode]);

  const allCategoryOptions = useMemo(
    () => [
      ...STUDY_CATEGORIES.filter((c) => c.id !== 'github').map((c) => ({
        id: c.id,
        label: c.shortTitle,
        hex: undefined as string | undefined,
      })),
      ...customCategories.map((c) => ({
        id: c.id,
        label: c.shortTitle,
        hex: c.hex,
      })),
    ],
    [customCategories],
  );

  const handleFilePick = (file: File | undefined) => {
    if (!file) return;
    setSelectedFile(file);
    setError('');
    if (!sourceTitle.trim()) {
      setSourceTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleCreateCategoryInline = async (): Promise<CustomStudyCategory | null> => {
    const clean = newCatName.trim();
    if (!clean) {
      setError('Введите название нового раздела.');
      return null;
    }
    const accent = STUDY_ACCENT_PALETTE.find((c) => c.id === newCatColor) ?? STUDY_ACCENT_PALETTE[0];
    const cat: CustomStudyCategory = {
      id: createCustomCategoryId(clean),
      name: clean,
      shortTitle: clean.slice(0, 22),
      subtitle: 'Персональный раздел с материалами, сгенерированными AI к экзамену.',
      colorId: accent.id,
      hex: accent.hex,
      createdAt: Date.now(),
    };
    await saveCustomCategory(cat);
    onCategoryCreated(cat);
    setTargetCategoryId(cat.id);
    setCreatingCat(false);
    setNewCatName('');
    return cat;
  };

  const handleStartAi = async () => {
    setError('');
    if (wizardTab === 'file' && !selectedFile) {
      setError('Выберите файл (.pdf, .txt, .md, .mp4, .mp3…) для анализа.');
      return;
    }
    if (wizardTab === 'paste' && pastedText.trim().length < 30) {
      setError('Вставьте минимум 30 символов учебного текста.');
      return;
    }

    let finalCategoryId = targetCategoryId;
    let finalCategoryName = allCategoryOptions.find((c) => c.id === finalCategoryId)?.label ?? 'Учёба';

    if (creatingCat && newCatName.trim()) {
      const created = await handleCreateCategoryInline();
      if (!created) return;
      finalCategoryId = created.id;
      finalCategoryName = created.shortTitle;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setPartialSource(null);
    setProgress({ phase: 'extract', message: 'Подготовка источника…', percent: 3, logs: [] });

    try {
      const { source } = await runStudyIngestPipeline({
        file: wizardTab === 'file' ? selectedFile ?? undefined : undefined,
        pastedText: wizardTab === 'paste' ? pastedText : undefined,
        customTitle: sourceTitle.trim() || undefined,
        categoryId: finalCategoryId,
        categoryName: finalCategoryName,
        sourceKind: detectedKind,
        depthMode,
        materialMode,
        signal: controller.signal,
        onProgress: (upd) => {
          setProgress(upd);
          if (upd.partialSource) setPartialSource(upd.partialSource);
          else if (upd.phase === 'done') setPartialSource(null);
        },
        onSourceCreated: (created) => {
          setPartialSource(created);
          onSourceCreated(created);
        },
        onLessonSaved: (lesson, updated) => {
          if (updated.completedOutlineOrders.length < updated.blueprint.lessonOutlines.length) {
            setPartialSource(updated);
          } else {
            setPartialSource(null);
          }
          onLessonSaved(lesson, updated);
        },
      });
      onIngestFinished(finalCategoryId, source);
    } catch (err) {
      const msg = err instanceof DOMException && err.name === 'AbortError'
        ? 'Операция остановлена пользователем. Все уже созданные уроки сохранены.'
        : err instanceof Error
          ? err.message
          : 'Не удалось обработать источник.';
      setError(msg);
      setProgress((prev) => ({
        phase: 'error',
        message: msg,
        percent: prev?.percent ?? 0,
        plannedLessons: prev?.plannedLessons,
        coverageLabel: prev?.coverageLabel,
        partialSource: prev?.partialSource,
        logs: [...(prev?.logs ?? []), `[ERROR] ${msg}`],
      }));
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const handleResumePartial = async () => {
    if (!partialSource || busy) return;
    setError('');
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    const catName = allCategoryOptions.find((c) => c.id === partialSource.categoryId)?.label ?? 'Учёба';
    try {
      await generateRemainingLessons(partialSource, {
        categoryName: catName,
        signal: controller.signal,
        onProgress: (upd) => {
          setProgress(upd);
          if (upd.partialSource) setPartialSource(upd.partialSource);
          else if (upd.phase === 'done') setPartialSource(null);
        },
        onLessonSaved: (lesson, updated) => {
          if (updated.completedOutlineOrders.length < updated.blueprint.lessonOutlines.length) {
            setPartialSource(updated);
          } else {
            setPartialSource(null);
          }
          onLessonSaved(lesson, updated);
        },
      });
      onIngestFinished(partialSource.categoryId, partialSource);
    } catch (err) {
      const msg = err instanceof DOMException && err.name === 'AbortError'
        ? 'Пауза. Все готовые уроки сохранены — можно продолжить позже.'
        : err instanceof Error
          ? err.message
          : 'Ошибка догенерации уроков.';
      setError(msg);
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const remainingLessonsCount = partialSource
    ? Math.max(0, partialSource.blueprint.lessonOutlines.length - partialSource.completedOutlineOrders.length)
    : 0;

  const handleSubmitUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const title = urlTitle.trim();
    const rawUrl = urlValue.trim();
    if (!title || !rawUrl) {
      setError('Заполните название и ссылку.');
      return;
    }
    let normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    let hostname = normalized;
    let githubRepo: string | undefined;
    try {
      const parsed = new URL(normalized);
      hostname = parsed.hostname.replace(/^www\./, '');
      if (hostname === 'github.com') {
        const segs = parsed.pathname.split('/').filter(Boolean);
        if (segs.length >= 2) githubRepo = `${segs[0]}/${segs[1]}`;
      }
    } catch {
      setError('Введите корректный URL-адрес.');
      return;
    }
    onAddUrlResource({
      id: `custom-${Date.now()}`,
      category: urlCategory,
      title,
      url: normalized,
      domain: hostname,
      description: urlDesc.trim() || 'Добавлено вручную в учебный каталог.',
      level: urlLevel,
      access: 'Бесплатно',
      tags: ['Свой ресурс'],
      githubRepo,
    });
    setUrlTitle('');
    setUrlValue('');
    setUrlDesc('');
    setError('');
    onClose();
  };

  return (
    <ObsidianPanel padding="md" className="space-y-5 border-flame-500/30">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 font-display text-base font-bold text-warm-900 dark:text-white">
            <Sparkles className="w-4 h-4 text-flame-600 dark:text-flame-400" />
            <span>AI-комбайн подготовки к экзамену</span>
          </div>
          <p className="text-xs text-warm-600 dark:text-warm-400">
            Загрузите конспект, книгу PDF, видео или аудиолекцию — материал автоматически переведётся на русский,
            разобьётся на уроки с карточками зубрёжки, ловушками и квизом.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (busy) abortRef.current?.abort();
            onClose();
          }}
          className="p-1.5 rounded-lg hover:bg-warm-200/70 dark:hover:bg-white/[0.08] text-warm-500 cursor-pointer"
          aria-label="Закрыть форму"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Mode Switch Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-warm-100/80 dark:bg-white/[0.04] w-fit">
        {([
          { id: 'file', label: 'Файл (.pdf, .txt, .mp4)', icon: Upload },
          { id: 'paste', label: 'Вставить текст', icon: FileText },
          { id: 'url', label: 'Ссылка / GitHub', icon: Link2 },
        ] as const).map((t) => {
          const Icon = t.icon;
          const active = wizardTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              disabled={busy}
              onClick={() => {
                setWizardTab(t.id);
                setError('');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer disabled:opacity-50 ${
                active
                  ? 'bg-white dark:bg-warm-900 text-warm-900 dark:text-white shadow-sm'
                  : 'text-warm-600 dark:text-warm-400 hover:text-warm-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {wizardTab === 'url' ? (
        <form onSubmit={handleSubmitUrl} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              value={urlTitle}
              onChange={(e) => setUrlTitle(e.target.value)}
              placeholder="Название ресурса"
              className="px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
            />
            <input
              type="text"
              value={urlValue}
              onChange={(e) => setUrlValue(e.target.value)}
              placeholder="URL (https://...)"
              className="px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
            />
            <select
              value={urlCategory}
              onChange={(e) => setUrlCategory(e.target.value as StudyCategoryId)}
              className="px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
            >
              {STUDY_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.shortTitle}</option>
              ))}
            </select>
            <select
              value={urlLevel}
              onChange={(e) => setUrlLevel(e.target.value as DifficultyLevel)}
              className="px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
            >
              <option value="С нуля">С нуля</option>
              <option value="Средний">Средний</option>
              <option value="Продвинутый">Продвинутый</option>
            </select>
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={urlDesc}
              onChange={(e) => setUrlDesc(e.target.value)}
              placeholder="Короткое описание…"
              className="flex-1 px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
            />
            <button
              type="submit"
              className="px-5 py-2.5 text-sm font-semibold text-white bg-flame-600 hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] rounded-xl cursor-pointer whitespace-nowrap"
            >
              Сохранить ссылку
            </button>
          </div>
          {error && <p className="text-xs text-rose-500">{error}</p>}
        </form>
      ) : (
        <div className="space-y-4">
          {wizardTab === 'file' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!busy) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (busy) return;
                handleFilePick(e.dataTransfer.files[0]);
              }}
              onClick={() => !busy && fileInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-all cursor-pointer ${
                dragging
                  ? 'border-flame-500 bg-flame-500/[0.08]'
                  : 'border-warm-300 dark:border-white/[0.15] hover:border-flame-500/50 bg-white/50 dark:bg-white/[0.02]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_STUDY_EXTENSIONS}
                className="hidden"
                onChange={(e) => handleFilePick(e.target.files?.[0])}
              />
              {selectedFile ? (
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-2 font-display text-sm font-bold text-warm-900 dark:text-white">
                    <BadgeIcon className="w-4 h-4 text-flame-600 dark:text-flame-400" />
                    <span>{selectedFile.name}</span>
                  </div>
                  <div className="text-xs font-mono text-warm-500 dark:text-warm-400">
                    {formatBytes(selectedFile.size)} · нажмите, чтобы заменить файл
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <Upload className="w-7 h-7 mx-auto text-warm-400 dark:text-warm-500" />
                  <div className="text-sm font-semibold text-warm-800 dark:text-warm-200">
                    Перетащите файл сюда или нажмите для выбора
                  </div>
                  <div className="text-xs text-warm-500 dark:text-warm-400">
                    Поддерживаются: .pdf (включая сканы), .txt, .md, .mp4, .webm, .mov, .mp3, .wav, .m4a
                  </div>
                </div>
              )}
            </div>
          ) : (
            <textarea
              value={pastedText}
              disabled={busy}
              onChange={(e) => setPastedText(e.target.value)}
              rows={7}
              placeholder="Вставьте конспект, главу учебника, документацию на английском или заметки к экзамену…"
              className="w-full px-3.5 py-3 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500 font-mono"
            />
          )}

          {/* Adaptive Mode Indicator */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warm-200/80 dark:border-white/[0.08] bg-warm-50/80 dark:bg-white/[0.03] px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-warm-900 dark:text-warm-100">
              {badgeMeta.label}
            </span>
            <span className="text-warm-500 dark:text-warm-400">
              {badgeMeta.desc}
            </span>
          </div>

          {/* Title + Category + Depth */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-warm-500 dark:text-warm-400">
                Название курса / источника
              </label>
              <input
                type="text"
                disabled={busy}
                value={sourceTitle}
                onChange={(e) => setSourceTitle(e.target.value)}
                placeholder="Например: BGP & OSPF Exam Prep"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-warm-500 dark:text-warm-400">
                Куда сохранить уроки
              </label>
              <div className="flex gap-2">
                <select
                  disabled={busy || creatingCat}
                  value={targetCategoryId}
                  onChange={(e) => setTargetCategoryId(e.target.value)}
                  className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
                >
                  {allCategoryOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.hex ? '● ' : ''}{c.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setCreatingCat((p) => !p)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-warm-300 dark:border-white/[0.14] hover:border-flame-500/50 text-warm-800 dark:text-warm-100 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{creatingCat ? 'Отмена' : 'Новый раздел'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Inline Custom Colored Category Creator */}
          {creatingCat && (
            <div className="rounded-xl border border-dashed border-flame-500/40 bg-flame-500/[0.04] p-4 space-y-3">
              <div className="text-xs font-bold text-warm-900 dark:text-white">
                Создать новый цветной раздел (после GitHub)
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Например: Базы данных / SQL / Математика"
                  className="flex-1 px-3.5 py-2 text-sm rounded-xl border border-warm-300 dark:border-white/[0.1] bg-white dark:bg-warm-950/70 text-warm-900 dark:text-warm-100 focus:outline-none focus:ring-2 focus:ring-flame-500"
                />
                <div className="flex items-center gap-2">
                  {STUDY_ACCENT_PALETTE.map((col) => {
                    const selected = newCatColor === col.id;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => setNewCatColor(col.id)}
                        title={col.label}
                        aria-label={col.label}
                        style={{ backgroundColor: col.hex }}
                        className={`w-7 h-7 rounded-full cursor-pointer transition-transform ${
                          selected ? 'scale-110 ring-2 ring-offset-2 ring-warm-900 dark:ring-white dark:ring-offset-warm-950' : 'opacity-75 hover:opacity-100'
                        }`}
                      />
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => void handleCreateCategoryInline()}
                  className="px-4 py-2 text-xs font-semibold rounded-xl text-white cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: STUDY_ACCENT_PALETTE.find((c) => c.id === newCatColor)?.hex ?? '#06B6D4',
                  }}
                >
                  Создать
                </button>
              </div>
            </div>
          )}

          {/* Material Mode Selector (Auto / Lecture / Q&A Bank 100%) */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-warm-500 dark:text-warm-400">
                Тип материала
              </label>
              {pastePreview && (
                <span className="text-[11px] font-mono text-flame-600 dark:text-flame-300">
                  {pastePreview.mode === 'qa_bank'
                    ? `Банк Q&A · ~${pastePreview.qaCount} вопр. · ${pastePreview.lang}`
                    : `Учебник/лекция · ${pastePreview.chars.toLocaleString('ru-RU')} симв. · ${pastePreview.lang}`}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {([
                { id: 'auto', title: 'Авто-детект', desc: 'Сам отличит банк Q&A от лекции' },
                { id: 'lecture', title: 'Учебник · Лекция', desc: 'Связный текст, главы и формулы' },
                { id: 'qa_bank', title: 'Вопросы и ответы (все 100%)', desc: '10–15 вопросов на урок без потерь' },
              ] as const).map((opt) => {
                const active = materialMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={busy}
                    onClick={() => setMaterialMode(opt.id)}
                    className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer disabled:opacity-60 ${
                      active
                        ? 'border-cyan-500 bg-cyan-500/[0.1] text-warm-900 dark:text-white'
                        : 'border-warm-200 dark:border-white/[0.08] hover:border-cyan-500/40 text-warm-700 dark:text-warm-300'
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.title}</div>
                    <div className="text-[11px] opacity-75 mt-0.5">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Depth Selector */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-warm-500 dark:text-warm-400">
              Глубина разбора
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {([
                { id: 'auto', title: 'Авто (с умом)', desc: '18–25 вопр./урок · 0 запросов на план Q&A' },
                { id: 'express', title: 'Экспресс-шпаргалка', desc: '4–5 обзорных уроков по всему файлу' },
                { id: 'deep', title: 'Полная зубрёжка', desc: '10–15 вопросов / 1 фрагмент = 1 урок' },
              ] as const).map((opt) => {
                const active = depthMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={busy}
                    onClick={() => setDepthMode(opt.id)}
                    className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer disabled:opacity-60 ${
                      active
                        ? 'border-flame-500 bg-flame-500/[0.1] text-warm-900 dark:text-white'
                        : 'border-warm-200 dark:border-white/[0.08] hover:border-flame-500/40 text-warm-700 dark:text-warm-300'
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.title}</div>
                    <div className="text-[11px] opacity-75 mt-0.5">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live HUD Telemetry */}
          {progress && (
            <div className="rounded-xl border border-flame-500/30 bg-warm-950/[0.04] dark:bg-black/40 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-warm-900 dark:text-white">
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-flame-500" />
                  ) : progress.phase === 'done' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  ) : null}
                  <span>{progress.message}</span>
                </span>
                <span className="font-mono text-flame-700 dark:text-flame-300 tabular-nums shrink-0">
                  {progress.percent}%{progress.detail ? ` · ${progress.detail}` : ''}
                </span>
              </div>
              <div className="h-2 rounded-full overflow-hidden bg-warm-200 dark:bg-white/[0.08]">
                <div
                  className="h-full rounded-full transition-all duration-300 bg-gradient-to-r from-flame-500 to-cyan-400"
                  style={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }}
                />
              </div>
              {progress.coverageLabel && (
                <div className="text-[11px] font-mono font-semibold text-cyan-700 dark:text-cyan-300">
                  Охват: {progress.coverageLabel}
                </div>
              )}
              {progress.plannedLessons && progress.plannedLessons.length > 0 && (
                <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1 font-mono text-[11px]">
                  {progress.plannedLessons.map((pl) => {
                    const icon = pl.status === 'done' ? '[✓]' : pl.status === 'generating' ? '[⟳]' : pl.status === 'error' ? '[✗]' : '[ ]';
                    const cls = pl.status === 'done'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : pl.status === 'generating'
                        ? 'text-flame-600 dark:text-flame-300 font-semibold'
                        : pl.status === 'error'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-warm-500 dark:text-warm-400';
                    return (
                      <div key={pl.order} className={`${cls} truncate`} title={pl.title}>
                        {icon} {pl.title}
                        {pl.status === 'done' && (pl.cardsCount || pl.quizCount)
                          ? ` (${pl.cardsCount ?? 0}к/${pl.quizCount ?? 0}т)`
                          : ''}
                      </div>
                    );
                  })}
                </div>
              )}
              {progress.logs && progress.logs.length > 0 && (
                <div className="max-h-36 overflow-y-auto space-y-1 pt-1 font-mono text-[11px] border-t border-warm-200/70 dark:border-white/[0.06]">
                  {progress.logs.slice(-10).map((line, i) => {
                    const isErr = /\[ERROR\]|HTTP\s+\d{3}|ошибка|сбой|не прошёл/i.test(line);
                    const isWarn = !isErr && /⚠|↻|пропущ|остановлен|пауза/i.test(line);
                    const isOk = !isErr && !isWarn && /^✓/.test(line);
                    return (
                      <div
                        key={`${i}-${line}`}
                        className={
                          isErr
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : isWarn
                              ? 'text-amber-600 dark:text-amber-400'
                              : isOk
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-warm-600 dark:text-warm-400'
                        }
                      >
                        › {line}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold">{error}</p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            {busy && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="px-4 py-2.5 text-xs font-semibold rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
              >
                {progress?.phase === 'lessons' ? 'Пауза / Стоп' : 'Остановить'}
              </button>
            )}
            {!busy && remainingLessonsCount > 0 && partialSource && (
              <button
                type="button"
                onClick={() => void handleResumePartial()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-cyan-600 hover:bg-cyan-500 dark:bg-cyan-500 dark:text-[color:var(--ng-console)] dark:hover:bg-cyan-400 rounded-xl shadow-[0_0_22px_-6px_rgba(6,182,212,0.55)] cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>Догенерировать оставшиеся ({remainingLessonsCount})</span>
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStartAi()}
              className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl cursor-pointer disabled:opacity-60 ${
                !busy && remainingLessonsCount > 0
                  ? 'border border-warm-300 dark:border-white/[0.14] text-warm-800 dark:text-warm-100 hover:border-flame-500/50'
                  : 'text-white bg-flame-600 hover:bg-flame-500 dark:bg-flame-400 dark:text-[color:var(--ng-console)] dark:hover:bg-flame-300 shadow-[0_0_22px_-6px_color-mix(in_srgb,var(--ng-accent)_55%,transparent)]'
              }`}
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{busy ? 'Обработка AI…' : 'Запустить AI-разбор и создать уроки'}</span>
            </button>
          </div>
        </div>
      )}
    </ObsidianPanel>
  );
}
