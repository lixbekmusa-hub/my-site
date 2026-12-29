import { Check, Grid3x3, LayoutGrid, MonitorSmartphone, Palette, Terminal } from 'lucide-react';
import {
  useSettings,
  type DensityMode,
  type MonoFontId,
  type ThemeId,
} from '../../context/SettingsContext';

interface ThemeOption {
  id: ThemeId;
  title: string;
  subtitle: string;
  swatches: [string, string, string];
  badge?: string;
}

const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'cyber-milk',
    title: 'Жёлто-молочный Киберпанк',
    subtitle: 'Тёплый обсидиан #120E0A, янтарное золото #F59E0B, молоко #FEF08A.',
    swatches: ['#1A130C', '#F59E0B', '#FEF08A'],
    badge: 'По умолчанию',
  },
  {
    id: 'cyber-obsidian',
    title: 'Cyber-Obsidian Deep',
    subtitle: 'Холодный графит #080B11, кибер-циан #06B6D4 и изумрудные акценты.',
    swatches: ['#080B11', '#06B6D4', '#34D399'],
  },
  {
    id: 'crimson-alert',
    title: 'Crimson Red Alert',
    subtitle: 'Тёмно-бордовый #14090A и боевой неоновый алый #EF4444.',
    swatches: ['#14090A', '#EF4444', '#FCA5A5'],
  },
  {
    id: 'oled-black',
    title: 'OLED Pure Black',
    subtitle: 'Абсолютно чёрный #000000 с контрастными янтарными рамками.',
    swatches: ['#000000', '#F59E0B', '#FFFBEB'],
  },
];

const DENSITY_OPTIONS: Array<{ id: DensityMode; title: string; desc: string }> = [
  {
    id: 'comfortable',
    title: 'Просторный',
    desc: 'Базовые отступы для комфортного чтения на широких экранах.',
  },
  {
    id: 'compact',
    title: 'Компактный',
    desc: 'Плотная сетка и уменьшенные отступы — удобно для ноутбуков.',
  },
];

const MONO_FONTS: Array<{ id: MonoFontId; note: string }> = [
  { id: 'JetBrains Mono', note: 'Высокая читаемость скобок и таблиц IP' },
  { id: 'Fira Code', note: 'Инженерные лигатуры и плотный ритм' },
  { id: 'Geist Mono', note: 'Строгий геометрический HUD-моноширинный' },
];

export function ThemeCustomizer() {
  const {
    theme,
    setTheme,
    showGrid,
    setShowGrid,
    density,
    setDensity,
    monoFont,
    setMonoFont,
    playSound,
  } = useSettings();

  return (
    <div className="space-y-6">
      <div className="obsidian-panel p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Palette size={19} className="text-flame-500" aria-hidden="true" />
          <div>
            <h2 className="font-display text-lg font-extrabold text-warm-900 dark:text-amber-50">
              Цветовая схема HUD
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              Переключение мгновенно применяет CSS-переменные на всём портале.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {THEME_OPTIONS.map((option) => {
            const active = theme === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setTheme(option.id);
                  playSound('click');
                }}
                className={`relative p-4 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[color:var(--ng-flame-hot)] bg-[color:var(--ng-display-shadow)] shadow-[0_0_20px_-6px_var(--ng-display-shadow)]'
                    : 'border-[color:var(--ng-border)] hover:border-[color:var(--ng-accent)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    {option.swatches.map((hex) => (
                      <span
                        key={hex}
                        className="w-6 h-6 rounded-md border border-white/25 shadow-sm"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                  {active ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded bg-[color:var(--ng-accent)] text-[#120E0A]">
                      <Check size={12} aria-hidden="true" />
                      Активна
                    </span>
                  ) : option.badge ? (
                    <span className="text-[11px] font-mono opacity-70">{option.badge}</span>
                  ) : null}
                </div>
                <div className="font-display text-sm font-bold text-warm-900 dark:text-amber-50">
                  {option.title}
                </div>
                <p className="text-xs text-warm-600 dark:text-amber-200/70 mt-1 leading-relaxed">
                  {option.subtitle}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="obsidian-panel p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Grid3x3 size={18} className="text-flame-500" aria-hidden="true" />
            <h3 className="font-display text-base font-extrabold text-warm-900 dark:text-amber-50">
              Сетка и плотность
            </h3>
          </div>

          <label className="flex items-center justify-between gap-4 p-3 rounded-xl border border-[color:var(--ng-border)] cursor-pointer hover:border-[color:var(--ng-accent)] transition-colors">
            <div>
              <div className="text-sm font-semibold text-warm-900 dark:text-amber-50">
                Фоновая кибер-сетка и свечение
              </div>
              <div className="text-xs text-warm-600 dark:text-amber-200/70">
                Тонкий радиальный ореол и матричная сетка на фоне HUD.
              </div>
            </div>
            <input
              type="checkbox"
              checked={showGrid}
              onChange={(e) => {
                setShowGrid(e.target.checked);
                playSound('click');
              }}
              className="w-5 h-5 accent-amber-500 shrink-0 cursor-pointer"
            />
          </label>

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-warm-600 dark:text-amber-200/70 inline-flex items-center gap-1.5">
              <LayoutGrid size={13} aria-hidden="true" />
              Плотность интерфейса
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {DENSITY_OPTIONS.map((item) => {
                const active = density === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setDensity(item.id);
                      playSound('click');
                    }}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                      active
                        ? 'border-[color:var(--ng-flame-hot)] bg-[color:var(--ng-display-shadow)]'
                        : 'border-[color:var(--ng-border)] hover:border-[color:var(--ng-accent)]'
                    }`}
                  >
                    <div className="text-sm font-bold text-warm-900 dark:text-amber-50 flex items-center gap-1.5">
                      <MonitorSmartphone size={14} aria-hidden="true" />
                      {item.title}
                    </div>
                    <p className="text-xs text-warm-600 dark:text-amber-200/70 mt-1">{item.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="obsidian-panel p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Terminal size={18} className="text-flame-500" aria-hidden="true" />
            <h3 className="font-display text-base font-extrabold text-warm-900 dark:text-amber-50">
              Шрифт кода и терминалов
            </h3>
          </div>

          <div className="space-y-2">
            {MONO_FONTS.map((item) => {
              const active = monoFont === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setMonoFont(item.id);
                    playSound('terminal');
                  }}
                  className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                    active
                      ? 'border-[color:var(--ng-flame-hot)] bg-[color:var(--ng-display-shadow)]'
                      : 'border-[color:var(--ng-border)] hover:border-[color:var(--ng-accent)]'
                  }`}
                >
                  <div>
                    <div
                      className="text-sm font-bold text-warm-900 dark:text-amber-50"
                      style={{ fontFamily: `"${item.id}", ui-monospace, monospace` }}
                    >
                      {item.id}
                    </div>
                    <div className="text-xs text-warm-600 dark:text-amber-200/70">{item.note}</div>
                  </div>
                  {active && <Check size={16} className="text-flame-500 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-[color:var(--ng-console)] border border-white/10 p-3.5 text-xs font-mono text-[color:var(--ng-console-text)] overflow-x-auto">
            <div className="text-[color:var(--ng-console-muted)]"># Предпросмотр терминала ({monoFont})</div>
            <div className="mt-1">$ nmap -sV -p 22,80,443 192.168.1.0/24</div>
            <div className="text-emerald-400">Host 192.168.1.12 is up (0.0021s latency).</div>
          </div>
        </div>
      </div>
    </div>
  );
}
