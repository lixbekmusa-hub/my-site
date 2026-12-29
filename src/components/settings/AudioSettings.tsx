import { AlertTriangle, Keyboard, MousePointerClick, Play, Trophy, Volume2, VolumeX } from 'lucide-react';
import { useRef } from 'react';
import { useSettings } from '../../context/SettingsContext';
import type { SoundEffectType, SoundTriggersConfig } from '../../services/soundService';

interface TriggerItem {
  key: keyof SoundTriggersConfig;
  soundType: SoundEffectType;
  title: string;
  desc: string;
  icon: typeof Keyboard;
}

const TRIGGERS: TriggerItem[] = [
  {
    key: 'terminal',
    soundType: 'terminal',
    title: 'Клавиатура терминала',
    desc: 'Глухой механический клик при вводе команд в Linux/Cisco.',
    icon: Keyboard,
  },
  {
    key: 'ui',
    soundType: 'click',
    title: 'Интерфейс',
    desc: 'Мягкий тактильный щелчок при переключении табов и кнопок.',
    icon: MousePointerClick,
  },
  {
    key: 'success',
    soundType: 'success',
    title: 'Триумф',
    desc: 'Победный кибер-аккорд при завершении урока или цели.',
    icon: Trophy,
  },
  {
    key: 'alert',
    soundType: 'alert',
    title: 'Алерт',
    desc: 'Низкочастотный сигнал при ошибке или опасном порте.',
    icon: AlertTriangle,
  },
];

export function AudioSettings() {
  const {
    soundEnabled,
    setSoundEnabled,
    soundVolume,
    setSoundVolume,
    soundTriggers,
    setSoundTrigger,
    playSound,
  } = useSettings();

  const lastPingRef = useRef(0);

  const handleVolumeChange = (next: number) => {
    setSoundVolume(next);
    const now = Date.now();
    if (now - lastPingRef.current > 110) {
      lastPingRef.current = now;
      playSound('click', true);
    }
  };

  return (
    <div className="space-y-5">
      <div className="obsidian-panel p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl border border-[color:var(--ng-border)] bg-[color:var(--ng-display-shadow)] grid place-items-center text-flame-500">
              {soundEnabled ? <Volume2 size={20} aria-hidden="true" /> : <VolumeX size={20} aria-hidden="true" />}
            </div>
            <div>
              <h2 className="font-display text-lg font-extrabold text-warm-900 dark:text-amber-50">
                Cyber-Audio SFX Engine
              </h2>
              <p className="text-xs text-warm-600 dark:text-amber-200/70">
                Лёгкий синтезатор Web Audio API (0 КБ внешних MP3-файлов).
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-pressed={soundEnabled}
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playSound('success', true);
            }}
            className={`px-4 py-2 text-xs font-bold cursor-pointer transition-all border rounded-lg ${
              soundEnabled
                ? 'ng-primary border-transparent'
                : 'border-[color:var(--ng-border)] text-warm-800 dark:text-amber-100 hover:border-[color:var(--ng-accent)]'
            }`}
          >
            {soundEnabled ? 'Звук включён (ON)' : 'Звук выключен (OFF)'}
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <label htmlFor="ng-sfx-volume" className="text-warm-800 dark:text-amber-100">
              Общая громкость SFX
            </label>
            <span className="font-mono tabular-nums text-flame-600 dark:text-flame-300">
              {soundVolume}%
            </span>
          </div>
          <input
            id="ng-sfx-volume"
            type="range"
            min={0}
            max={100}
            step={1}
            value={soundVolume}
            onChange={(e) => handleVolumeChange(Number(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />
          <div className="flex justify-between text-[11px] font-mono text-warm-500 dark:text-amber-200/55">
            <span>0% (тихо)</span>
            <span>Мгновенный тестовый пинг при перетаскивании</span>
            <span>100%</span>
          </div>
        </div>
      </div>

      <div className="obsidian-panel p-5 space-y-4">
        <h3 className="font-display text-base font-extrabold text-warm-900 dark:text-amber-50">
          Звуковые триггеры
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {TRIGGERS.map((item) => {
            const Icon = item.icon;
            const enabled = soundTriggers[item.key];
            return (
              <div
                key={item.key}
                className={`p-3.5 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
                  enabled
                    ? 'border-[color:var(--ng-border)] bg-[color:var(--ng-surface)]'
                    : 'border-[color:var(--ng-border)] opacity-65'
                }`}
              >
                <label className="flex items-start justify-between gap-3 cursor-pointer">
                  <div className="flex items-start gap-2.5">
                    <Icon size={18} className="text-flame-500 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <div className="text-sm font-bold text-warm-900 dark:text-amber-50">
                        {item.title}
                      </div>
                      <p className="text-xs text-warm-600 dark:text-amber-200/70 mt-0.5">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => {
                      setSoundTrigger(item.key, e.target.checked);
                      if (e.target.checked) playSound(item.soundType, true);
                    }}
                    className="w-4 h-4 mt-1 accent-amber-500 shrink-0 cursor-pointer"
                  />
                </label>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => playSound(item.soundType, true)}
                    className="ng-knowledge-button text-xs py-1 px-2.5 min-h-0"
                  >
                    <Play size={12} aria-hidden="true" />
                    Тест
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
