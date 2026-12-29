import { Cpu, Gauge, NotebookPen, Sparkles, Zap, ZapOff } from 'lucide-react';
import {
  useSettings,
  type AnimationLevel,
  type CanvasFpsLimit,
} from '../../context/SettingsContext';

interface AnimationSettingsProps {
  reducedMotion: boolean;
  onSyncMotionOff: (off: boolean) => void;
}

const LEVELS: Array<{
  id: AnimationLevel;
  title: string;
  desc: string;
  icon: typeof Sparkles;
}> = [
  {
    id: 'max',
    title: 'Максимальный (Anime Cyberpunk)',
    desc: 'Свечение, частицы, дышащий шар заметок, переходы и салюты искр.',
    icon: Sparkles,
  },
  {
    id: 'balanced',
    title: 'Сбалансированный',
    desc: 'Плавные переходы разделов без тяжёлых вспышек и 3D-наклона карточек.',
    icon: Zap,
  },
  {
    id: 'performance',
    title: 'Энергосбережение (Performance Mode)',
    desc: 'Отключает фоновые циклы и эффекты, мгновенные переключения.',
    icon: ZapOff,
  },
];

const FPS_OPTIONS: Array<{ value: CanvasFpsLimit; label: string; desc: string }> = [
  { value: 30, label: '30 FPS', desc: 'Тише вентилятор и экономия заряда ноутбука.' },
  { value: 60, label: '60 FPS', desc: 'Максимальная плавность топологии и графиков.' },
];

export function AnimationSettings({ reducedMotion, onSyncMotionOff }: AnimationSettingsProps) {
  const {
    animationsLevel,
    setAnimationsLevel,
    showNoteBall,
    setShowNoteBall,
    canvasFps,
    setCanvasFps,
    playSound,
  } = useSettings();

  const handleSelectLevel = (level: AnimationLevel) => {
    setAnimationsLevel(level);
    onSyncMotionOff(level === 'performance');
    playSound('click');
  };

  return (
    <div className="space-y-5">
      <div className="obsidian-panel p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Cpu size={19} className="text-flame-500" aria-hidden="true" />
          <div>
            <h2 className="font-display text-lg font-extrabold text-warm-900 dark:text-amber-50">
              Режим анимаций и эффектов (FX)
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              Тонкий контроль визуальных циклов и нагрузки на GPU/CPU.
            </p>
          </div>
        </div>

        {reducedMotion && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-warm-900 dark:text-amber-100">
            В системе включён параметр <strong>prefers-reduced-motion</strong>. NetGuard автоматически удерживает щадящий режим движения независимо от выбора ниже.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {LEVELS.map((item) => {
            const Icon = item.icon;
            const active = animationsLevel === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectLevel(item.id)}
                className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-2 ${
                  active
                    ? 'border-[color:var(--ng-flame-hot)] bg-[color:var(--ng-display-shadow)] shadow-[0_0_20px_-6px_var(--ng-display-shadow)]'
                    : 'border-[color:var(--ng-border)] hover:border-[color:var(--ng-accent)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Icon size={18} className="text-flame-500" aria-hidden="true" />
                  {active && (
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[color:var(--ng-accent)] text-[#120E0A] font-bold">
                      ON
                    </span>
                  )}
                </div>
                <div className="font-display text-sm font-bold text-warm-900 dark:text-amber-50">
                  {item.title}
                </div>
                <p className="text-xs text-warm-600 dark:text-amber-200/70 leading-relaxed">
                  {item.desc}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="obsidian-panel p-5 space-y-3">
          <div className="flex items-center gap-2">
            <NotebookPen size={18} className="text-flame-500" aria-hidden="true" />
            <h3 className="font-display text-base font-extrabold text-warm-900 dark:text-amber-50">
              Плавающий шар заметок
            </h3>
          </div>
          <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-[color:var(--ng-border)] cursor-pointer hover:border-[color:var(--ng-accent)] transition-colors">
            <div>
              <div className="text-sm font-semibold text-warm-900 dark:text-amber-50">
                Показывать шар заметок на экране
              </div>
              <div className="text-xs text-warm-600 dark:text-amber-200/70 mt-0.5">
                Можно временно скрыть на небольших экранах ноутбука или телефона. Сами заметки остаются в безопасности.
              </div>
            </div>
            <input
              type="checkbox"
              checked={showNoteBall}
              onChange={(e) => {
                setShowNoteBall(e.target.checked);
                playSound('click');
              }}
              className="w-5 h-5 accent-amber-500 shrink-0 cursor-pointer"
            />
          </label>
        </div>

        <div className="obsidian-panel p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Gauge size={18} className="text-flame-500" aria-hidden="true" />
            <h3 className="font-display text-base font-extrabold text-warm-900 dark:text-amber-50">
              Лимит FPS фоновых Canvas
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {FPS_OPTIONS.map((opt) => {
              const active = canvasFps === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setCanvasFps(opt.value);
                    playSound('click');
                  }}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                    active
                      ? 'border-[color:var(--ng-flame-hot)] bg-[color:var(--ng-display-shadow)]'
                      : 'border-[color:var(--ng-border)] hover:border-[color:var(--ng-accent)]'
                  }`}
                >
                  <div className="font-mono text-base font-extrabold text-warm-900 dark:text-amber-50">
                    {opt.label}
                  </div>
                  <p className="text-xs text-warm-600 dark:text-amber-200/70 mt-1">{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
