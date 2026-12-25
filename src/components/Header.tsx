import { useState } from 'react';
import { Github, Menu, X } from 'lucide-react';

export type NavSection = 'overview' | 'study' | 'practice' | 'setup' | 'interview';

interface HeaderProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  onOpenCode: () => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string }> = [
  { id: 'overview', label: 'Обзор' },
  { id: 'study', label: 'Учеба' },
  { id: 'practice', label: 'Практика' },
  { id: 'setup', label: 'Установка' },
  { id: 'interview', label: 'Собеседование' },
];

export function Header({
  activeSection,
  onNavigate,
  onOpenCode,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSelect = (id: NavSection) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-200/80 dark:border-white/[0.08] bg-white/90 dark:bg-[#080B11]/88 backdrop-blur-xl">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single wordmark */}
        <button
          type="button"
          onClick={() => handleSelect('overview')}
          className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded-md"
        >
          NetGuard
        </button>

        {/* Zone 2: Exactly 5 single-line nav links */}
        <nav
          aria-label="Основная навигация"
          className="hidden md:flex items-center gap-6 lg:gap-7 text-sm font-medium h-full min-w-0"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`relative h-full inline-flex items-center whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:text-cyan-400 ${
                  isActive
                    ? 'text-cyan-700 dark:text-cyan-300'
                    : 'text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <span>{item.label}</span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 bottom-0 h-[2px] rounded-full bg-gradient-to-r from-cyan-500 to-sky-400 shadow-[0_0_12px_rgba(6,182,212,0.75)]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: One compact GitHub button */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenCode}
            aria-label="Открыть исходный код NetGuard (GitHub)"
            className="inline-flex items-center justify-center gap-2 px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-white/[0.12] bg-white/80 dark:bg-white/[0.05] hover:border-cyan-500/50 hover:text-cyan-700 dark:hover:text-cyan-300 rounded-xl transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            <Github className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">GitHub</span>
          </button>

          <button
            type="button"
            aria-label={mobileOpen ? 'Закрыть меню' : 'Открыть меню'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer shrink-0"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <nav
          aria-label="Мобильная навигация"
          className="md:hidden border-t border-slate-200 dark:border-white/[0.08] bg-white/95 dark:bg-[#080B11]/95 backdrop-blur-xl px-4 py-3 grid gap-1"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`text-left px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-cyan-500/10 text-cyan-700 dark:bg-cyan-400/15 dark:text-cyan-300'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.05]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
}
