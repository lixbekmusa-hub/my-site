import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  Search,
} from 'lucide-react';
import {
  NETGUARD_ALL_FILES,
  README_EN,
  README_RU,
  type ProjectFile,
} from '../data/netguardProject';
import { downloadSingleFile } from '../utils/zipExporter';

interface CodeExplorerSectionProps {
  onDownloadZip: () => void;
  zipBusy: boolean;
}

const CATEGORY_LABELS: Record<ProjectFile['category'], string> = {
  core: 'Ядро (Python)',
  config: 'Конфигурация',
  tests: 'Тесты (pytest)',
  deploy: 'Запуск (systemd)',
  docs: 'Документация',
};

export function CodeExplorerSection({
  onDownloadZip,
  zipBusy,
}: CodeExplorerSectionProps) {
  const [selectedPath, setSelectedPath] = useState<string>('netguard/scanner.py');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProjectFile['category']>('all');
  const [readmeLang, setReadmeLang] = useState<'ru' | 'en'>('ru');
  const [copied, setCopied] = useState(false);

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return NETGUARD_ALL_FILES.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (!q) return true;
      return f.path.toLowerCase().includes(q) || f.summary.toLowerCase().includes(q);
    });
  }, [query, categoryFilter]);

  const activeFile = useMemo(
    () => NETGUARD_ALL_FILES.find((f) => f.path === selectedPath) ?? NETGUARD_ALL_FILES[0],
    [selectedPath]
  );

  const displayedContent = useMemo(() => {
    if (activeFile.path === 'README.md') {
      return readmeLang === 'ru' ? README_RU : README_EN;
    }
    return activeFile.content;
  }, [activeFile, readmeLang]);

  const lines = useMemo(() => displayedContent.split('\n'), [displayedContent]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(displayedContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div>
          <p className="text-xs font-medium text-sky-800 dark:text-sky-400">
            Полный репозиторий · {NETGUARD_ALL_FILES.length} файлов без заглушек
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-slate-900 dark:text-slate-100 text-balance">
            Исходный код проекта NetGuard
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-[68ch]">
            Выбирайте файлы в дереве слева, копируйте отдельные модули или скачайте готовый ZIP-архив
            с правильной структурой папок для загрузки на GitHub.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadZip}
          disabled={zipBusy}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          <Download className="w-4 h-4" />
          <span>{zipBusy ? 'Сборка ZIP…' : 'Скачать весь проект (.zip)'}</span>
        </button>
      </div>

      {/* Category Filter Buttons */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(['all', 'core', 'config', 'tests', 'deploy', 'docs'] as const).map((cat) => {
          const active = categoryFilter === cat;
          const label = cat === 'all' ? 'Все файлы' : CATEGORY_LABELS[cat];
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-sky-700 text-white border-sky-700 dark:bg-sky-500 dark:text-slate-950 dark:border-sky-500'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Explorer Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Tree */}
        <aside className="lg:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск по файлам…"
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
          </div>

          <div className="px-3 py-2 text-xs font-medium text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <FolderOpen className="w-3.5 h-3.5" />
            <span>netguard/</span>
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[580px] overflow-y-auto">
            {filteredFiles.map((file) => {
              const isSelected = activeFile.path === file.path;
              const lineCount = file.content.split('\n').length;
              return (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => setSelectedPath(file.path)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <FileCode2 className="w-4 h-4 shrink-0 mt-0.5 text-slate-400 dark:text-slate-500" />
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-xs font-medium truncate">
                        {file.path}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                        {file.summary}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0 mt-0.5">
                      {lineCount}L
                    </span>
                  </button>
                </li>
              );
            })}
            {filteredFiles.length === 0 && (
              <li className="px-4 py-8 text-center text-xs text-slate-500">
                По запросу «{query}» файлы не найдены.
              </li>
            )}
          </ul>
        </aside>

        {/* Right Code Viewer */}
        <section className="lg:col-span-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeFile.path}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {CATEGORY_LABELS[activeFile.category]} · <span className="tabular-nums">{lines.length} строк</span> · {activeFile.summary}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeFile.path === 'README.md' && (
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setReadmeLang('ru')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      readmeLang === 'ru'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    RU
                  </button>
                  <button
                    type="button"
                    onClick={() => setReadmeLang('en')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      readmeLang === 'en'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    EN
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Скопировано' : 'Копировать'}</span>
              </button>

              <button
                type="button"
                onClick={() => downloadSingleFile(activeFile)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Файл</span>
              </button>
            </div>
          </div>

          <div className="bg-slate-950 text-slate-100 overflow-x-auto max-h-[600px] overflow-y-auto">
            <pre className="p-4 text-[12.5px] leading-[1.6] font-mono">
              <code>
                {lines.map((line, idx) => (
                  <div key={idx} className="table-row">
                    <span className="table-cell pr-4 text-right select-none text-slate-500 tabular-nums w-10">
                      {idx + 1}
                    </span>
                    <span className="table-cell whitespace-pre">{line || ' '}</span>
                  </div>
                ))}
              </code>
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
}
