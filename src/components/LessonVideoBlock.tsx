import { useEffect, useState } from 'react';
import { Film, Trash2, Upload, Youtube } from 'lucide-react';

interface SavedYouTubeEntry {
  videoId: string;
  title: string;
  author: string;
  startSec: string;
  endSec: string;
}

const VIDEO_STORAGE_PREFIX = 'netguard_lesson_video_v1_';

function parseYouTubeUrl(input: string): { id: string | null; start?: string } {
  const trimmed = input.trim();
  if (!trimmed) return { id: null };

  // Direct 11-char ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return { id: trimmed };
  }

  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    let id: string | null = null;
    if (host === 'youtu.be') {
      id = url.pathname.split('/').filter(Boolean)[0] ?? null;
    } else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      if (url.pathname.startsWith('/embed/')) {
        id = url.pathname.split('/embed/')[1]?.split('/')[0] ?? null;
      } else if (url.pathname.startsWith('/shorts/')) {
        id = url.pathname.split('/shorts/')[1]?.split('/')[0] ?? null;
      } else {
        id = url.searchParams.get('v');
      }
    }

    const t = url.searchParams.get('t') ?? url.searchParams.get('start');
    const cleanStart = t ? String(parseInt(t, 10) || '') : undefined;

    if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
      return { id, start: cleanStart };
    }
    return { id: null };
  } catch {
    return { id: null };
  }
}

interface LessonVideoBlockProps {
  lessonId: string;
  lessonTitle: string;
}

export function LessonVideoBlock({ lessonId, lessonTitle }: LessonVideoBlockProps) {
  const [mode, setMode] = useState<'youtube' | 'local'>('youtube');

  // YouTube state (persisted per lesson; never pre-filled with fake IDs)
  const [savedYt, setSavedYt] = useState<SavedYouTubeEntry | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [authorInput, setAuthorInput] = useState('');
  const [startInput, setStartInput] = useState('');
  const [endInput, setEndInput] = useState('');
  const [error, setError] = useState('');

  // Local video file state (never uploaded anywhere)
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [localFileName, setLocalFileName] = useState('');
  const [localAuthor, setLocalAuthor] = useState('');
  const [localLicense, setLocalLicense] = useState('');

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(VIDEO_STORAGE_PREFIX + lessonId);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedYouTubeEntry;
        setSavedYt(parsed);
      } else {
        setSavedYt(null);
      }
    } catch {
      setSavedYt(null);
    }
    setUrlInput('');
    setTitleInput('');
    setAuthorInput('');
    setStartInput('');
    setEndInput('');
    setError('');
  }, [lessonId]);

  useEffect(() => {
    return () => {
      if (localUrl) {
        URL.revokeObjectURL(localUrl);
      }
    };
  }, [localUrl]);

  const handleSaveYouTube = (e: React.FormEvent) => {
    e.preventDefault();
    const { id, start } = parseYouTubeUrl(urlInput);
    if (!id) {
      setError('Вставьте корректную ссылку YouTube (или 11-символьный ID видео).');
      return;
    }

    const entry: SavedYouTubeEntry = {
      videoId: id,
      title: titleInput.trim() || `Видео к уроку «${lessonTitle}»`,
      author: authorInput.trim() || 'Автор не указан',
      startSec: (startInput.trim() || start || '').replace(/[^\d]/g, ''),
      endSec: endInput.trim().replace(/[^\d]/g, ''),
    };

    setSavedYt(entry);
    setError('');
    try {
      window.localStorage.setItem(VIDEO_STORAGE_PREFIX + lessonId, JSON.stringify(entry));
    } catch {
      // Ignore storage quota
    }
  };

  const handleClearYouTube = () => {
    setSavedYt(null);
    try {
      window.localStorage.removeItem(VIDEO_STORAGE_PREFIX + lessonId);
    } catch {
      // Ignore
    }
  };

  const handleLocalFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (localUrl) URL.revokeObjectURL(localUrl);
    setLocalUrl(URL.createObjectURL(file));
    setLocalFileName(file.name);
  };

  const buildEmbedUrl = (entry: SavedYouTubeEntry) => {
    const params = new URLSearchParams();
    params.set('rel', '0');
    if (entry.startSec) params.set('start', entry.startSec);
    if (entry.endSec) params.set('end', entry.endSec);
    return `https://www.youtube-nocookie.com/embed/${entry.videoId}?${params.toString()}`;
  };

  return (
    <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
            Видео по теме
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Официальный плеер <code className="font-mono">youtube-nocookie.com</code> с параметрами <code className="font-mono">start</code>/<code className="font-mono">end</code> или ваш локальный файл. ID и таймкоды не выдумываются.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => setMode('youtube')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
              mode === 'youtube'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Youtube className="w-3.5 h-3.5" />
            <span>YouTube</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('local')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
              mode === 'local'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>Локальный файл</span>
          </button>
        </div>
      </div>

      {mode === 'youtube' ? (
        <div className="space-y-4">
          {savedYt ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-950">
              <div className="aspect-video w-full">
                <iframe
                  src={buildEmbedUrl(savedYt)}
                  title={savedYt.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="w-full h-full border-0"
                />
              </div>
              <div className="px-4 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {savedYt.title}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    Автор: {savedYt.author}
                    {savedYt.startSec ? ` · start: ${savedYt.startSec}s` : ''}
                    {savedYt.endSec ? ` · end: ${savedYt.endSec}s` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClearYouTube}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Заменить</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveYouTube} className="space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Непроверенные ссылки не подставляются заранее. Вставьте проверенную ссылку на YouTube — видео сохранится для этого урока в <code className="font-mono">localStorage</code> и откроется через официальный <code className="font-mono">youtube-nocookie.com/embed</code>.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Ссылка YouTube или ID (например, https://youtu.be/...)"
                  className="md:col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <input
                  type="text"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="Название видео"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <input
                  type="text"
                  value={authorInput}
                  onChange={(e) => setAuthorInput(e.target.value)}
                  placeholder="Автор / канал"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <input
                  type="number"
                  min={0}
                  value={startInput}
                  onChange={(e) => setStartInput(e.target.value)}
                  placeholder="start (сек, необязательно)"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <input
                  type="number"
                  min={0}
                  value={endInput}
                  onChange={(e) => setEndInput(e.target.value)}
                  placeholder="end (сек, необязательно)"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-sky-700 hover:bg-sky-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 text-white cursor-pointer"
              >
                Подключить видео
              </button>
            </form>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Для ваших собственных видео или роликов с лицензией, разрешающей переработку (например, CC-BY).
            Файл воспроизводится локально в браузере и никуда не загружается.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              value={localAuthor}
              onChange={(e) => setLocalAuthor(e.target.value)}
              placeholder="Автор видео"
              className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <input
              type="text"
              value={localLicense}
              onChange={(e) => setLocalLicense(e.target.value)}
              placeholder="Лицензия (например, CC BY 4.0 / своё видео)"
              className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <label className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>{localFileName ? `Выбрано: ${localFileName}` : 'Выбрать видеофайл (MP4/WebM)'}</span>
            <input type="file" accept="video/*" onChange={handleLocalFile} className="sr-only" />
          </label>

          {localUrl && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-950">
              <video controls src={localUrl} className="w-full max-h-[460px] block" />
              <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                Файл: <strong className="text-slate-900 dark:text-slate-100">{localFileName}</strong>
                {localAuthor ? ` · Автор: ${localAuthor}` : ''}
                {localLicense ? ` · Лицензия: ${localLicense}` : ''}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
