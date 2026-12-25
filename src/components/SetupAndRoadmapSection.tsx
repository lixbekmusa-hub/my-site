import { useState } from 'react';
import { Check, CheckSquare, Code2, Copy, Download, Square } from 'lucide-react';
import {
  CLOUDFLARE_STEPS,
  LINUX_SETUP_STEPS,
  ROADMAP_ITEMS,
  type ChecklistItem,
} from '../data/learningContent';
import { ObsidianPanel } from './ui/ObsidianUI';

interface SetupAndRoadmapSectionProps {
  checkedIds: string[];
  onToggleCheck: (id: string) => void;
  onDownloadZip: () => void;
  zipBusy: boolean;
  onOpenCode: () => void;
}

type GuideTab = 'linux' | 'desktop' | 'telegram' | 'cloudflare' | 'roadmap';

const TABS: Array<{ id: GuideTab; label: string }> = [
  { id: 'linux', label: 'Linux и systemd' },
  { id: 'desktop', label: 'Windows / macOS' },
  { id: 'telegram', label: 'Telegram-бот' },
  { id: 'cloudflare', label: 'GitHub → Cloudflare' },
  { id: 'roadmap', label: 'Как улучшить проект' },
];

function CommandBlock({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mt-3 flex items-start justify-between gap-3 p-3 rounded-lg bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
      <code className="whitespace-pre-wrap break-all leading-relaxed">{command}</code>
      <button
        type="button"
        onClick={handleCopy}
        aria-label="Скопировать команду"
        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 shrink-0 cursor-pointer"
      >
        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
        <span>{copied ? 'Ок' : 'Коп.'}</span>
      </button>
    </div>
  );
}

function ChecklistView({
  items,
  checkedIds,
  onToggleCheck,
}: {
  items: ChecklistItem[];
  checkedIds: string[];
  onToggleCheck: (id: string) => void;
}) {
  return (
    <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
      {items.map((item) => {
        const done = checkedIds.includes(item.id);
        return (
          <div key={item.id} className="py-5 flex items-start gap-4">
            <button
              type="button"
              onClick={() => onToggleCheck(item.id)}
              aria-label={done ? 'Снять отметку' : 'Отметить выполненным'}
              className="mt-0.5 text-sky-700 dark:text-sky-400 shrink-0 cursor-pointer"
            >
              {done ? (
                <CheckSquare className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              ) : (
                <Square className="w-5 h-5 text-slate-400" />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <h3
                className={`font-display text-base font-semibold ${
                  done
                    ? 'line-through text-slate-400 dark:text-slate-500'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {item.title}
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {item.detail}
              </p>
              {item.command && <CommandBlock command={item.command} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SetupAndRoadmapSection({
  checkedIds,
  onToggleCheck,
  onDownloadZip,
  zipBusy,
  onOpenCode,
}: SetupAndRoadmapSectionProps) {
  const [tab, setTab] = useState<GuideTab>('linux');

  return (
    <div className="space-y-8">
      <ObsidianPanel padding="lg" className="flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <p className="text-xs font-mono font-medium text-cyan-700 dark:text-cyan-400">
            Пошаговые инструкции с сохранением прогресса
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white text-balance">
            Установка, деплой и план развития
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-[66ch]">
            Скачайте полный архив Python-агента NetGuard (20 файлов), изучите код и отмечайте
            выполненные шаги — прогресс сохраняется в localStorage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCode}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white/80 dark:bg-white/[0.04] text-slate-800 dark:text-slate-100 hover:border-cyan-500/45 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Code2 className="w-4 h-4" />
            <span>Исходный код</span>
          </button>

          <button
            type="button"
            onClick={onDownloadZip}
            disabled={zipBusy}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl bg-cyan-600 hover:bg-cyan-500 dark:bg-cyan-400 dark:text-[#080B11] dark:hover:bg-cyan-300 text-white shadow-[0_0_24px_-6px_rgba(6,182,212,0.55)] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>{zipBusy ? 'Сборка ZIP…' : 'Скачать ZIP'}</span>
          </button>
        </div>
      </ObsidianPanel>

      {/* Interactive Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Active Guide Content */}
      <section className="max-w-[920px]">
        {tab === 'linux' && (
          <div className="space-y-6">
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              Оптимальный сценарий для дома или малого офиса — запустить NetGuard на старом ноутбуке,
              мини-ПК или Raspberry Pi с Ubuntu / Debian. Потребление памяти составляет около 25–40 МБ.
            </p>
            <ChecklistView
              items={LINUX_SETUP_STEPS}
              checkedIds={checkedIds}
              onToggleCheck={onToggleCheck}
            />
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Полезные команды для управления сервисом
              </h3>
              <CommandBlock command="sudo systemctl status netguard.service" />
              <CommandBlock command="journalctl -u netguard.service -n 50 --no-pager" />
              <CommandBlock command="sudo systemctl restart netguard.service" />
            </div>
          </div>
        )}

        {tab === 'desktop' && (
          <div className="space-y-6">
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Запуск на Windows 10 / 11 (PowerShell)
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Установите Python 3.10+ с python.org (отметьте галочку «Add Python to PATH»),
                распакуйте ZIP и выполните:
              </p>
              <CommandBlock command={'python -m venv .venv\n.venv\\Scripts\\Activate.ps1\npip install -r requirements.txt\ncopy .env.example .env\npytest -v\npython main.py --daemon'} />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                После запуска откройте в браузере <code className="font-mono">http://127.0.0.1:8765</code>.
              </p>
            </div>

            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Запуск на macOS
              </h2>
              <CommandBlock command={'python3 -m venv .venv\nsource .venv/bin/activate\npip install -r requirements.txt\ncp .env.example .env\npytest -v\npython main.py --daemon'} />
            </div>
          </div>
        )}

        {tab === 'telegram' && (
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Подключение уведомлений в Telegram за 3 минуты
            </h2>
            <ol className="list-decimal list-inside space-y-3">
              <li>
                Найдите в Telegram официального бота <strong>@BotFather</strong>, отправьте{' '}
                <code className="font-mono">/newbot</code> и скопируйте выданный токен.
              </li>
              <li>
                Откройте вашего нового бота и нажмите <strong>Start</strong> (иначе Telegram не разрешит боту писать первым).
              </li>
              <li>
                Узнайте свой числовой Chat ID через бота <strong>@userinfobot</strong> или откройте в браузере ссылку ниже, подставив токен:
              </li>
            </ol>
            <CommandBlock command="https://api.telegram.org/bot<ВАШ_ТОКЕН>/getUpdates" />
            <p>
              Впишите оба значения в файл <code className="font-mono">.env</code> (и никогда не отправляйте{' '}
              <code className="font-mono">.env</code> на GitHub!):
            </p>
            <CommandBlock command={'TELEGRAM_BOT_TOKEN=123456789:ABCDEF...\nTELEGRAM_CHAT_ID=987654321'} />
          </div>
        )}

        {tab === 'cloudflare' && (
          <div className="space-y-6">
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              Этот учебный сайт собран на <strong>React + Vite + TypeScript + Tailwind CSS</strong> без серверной
              зависимости. Это значит, что он идеально деплоится на бесплатный тариф{' '}
              <strong>Cloudflare Pages</strong> напрямую из вашего GitHub-репозитория.
            </p>
            <ChecklistView
              items={CLOUDFLARE_STEPS}
              checkedIds={checkedIds}
              onToggleCheck={onToggleCheck}
            />
          </div>
        )}

        {tab === 'roadmap' && (
          <div className="space-y-6">
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              Когда базовый NetGuard заработает, добавляйте эти улучшения по одному коммиту — так
              история GitHub покажет ваш рост как инженера.
            </p>
            <ChecklistView
              items={ROADMAP_ITEMS}
              checkedIds={checkedIds}
              onToggleCheck={onToggleCheck}
            />
          </div>
        )}
      </section>
    </div>
  );
}
