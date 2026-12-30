import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Droplets,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Utensils,
} from 'lucide-react';
import {
  FOOD_CATALOG,
  FOOD_TIERS,
  type EdemaRisk,
  type FoodItem,
  type FoodTier,
} from '../../data/foodCatalog';
import { todayIsoDate } from '../profile/profileStorage';
import { ObsidianPanel } from '../ui/ObsidianUI';
import {
  computeDailyTargets,
  getTodayLog,
  sumDailyMacros,
  type FoodLogEntry,
  type HealthState,
} from './healthStorage';

interface FoodTierListProps {
  state: HealthState;
  onUpdateState: (updater: (prev: HealthState) => HealthState) => void;
  onLogHealthAction?: (label: string) => void;
  onOpenScanner?: () => void;
}

type MacroFilter = 'all' | 'protein' | 'low-edema' | 'low-gi';

const EDEMA_META: Record<EdemaRisk, { label: string; cls: string }> = {
  low: { label: 'Низкий риск отёка', cls: 'text-emerald-700 dark:text-emerald-300' },
  medium: { label: 'Средний риск отёка', cls: 'text-amber-700 dark:text-amber-300' },
  high: { label: 'Высокий риск отёка', cls: 'text-rose-700 dark:text-rose-300' },
};

function BioRing({
  label,
  value,
  target,
  unit,
  color,
}: {
  label: string;
  value: number;
  target: number;
  unit: string;
  color: string;
}) {
  const pct = Math.max(0, Math.min(100, Math.round((value / Math.max(1, target)) * 100)));
  const size = 78;
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (pct / 100) * circumference;

  return (
    <div className="flex flex-col items-center gap-1.5 min-w-0">
      <div
        className="relative inline-flex items-center justify-center"
        style={{ width: size, height: size }}
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${label}: ${value} из ${target} ${unit}`}
      >
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={stroke}
            className="text-warm-200 dark:text-white/[0.08]"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{
              transition: 'stroke-dashoffset 380ms cubic-bezier(0.16, 1, 0.3, 1)',
              filter: pct > 0 ? `drop-shadow(0 0 6px ${color}66)` : undefined,
            }}
          />
        </svg>
        <div className="absolute text-center leading-tight">
          <div className="font-mono text-xs font-bold text-warm-900 dark:text-white tabular-nums">
            {pct}%
          </div>
        </div>
      </div>
      <div className="text-center leading-tight">
        <div className="text-[11px] font-semibold text-warm-800 dark:text-amber-100">{label}</div>
        <div className="font-mono text-[10px] text-warm-600 dark:text-emerald-200/75 tabular-nums">
          {Math.round(value)} / {Math.round(target)} {unit}
        </div>
      </div>
    </div>
  );
}

export function FoodTierList({ state, onUpdateState, onLogHealthAction, onOpenScanner }: FoodTierListProps) {
  const [activeTier, setActiveTier] = useState<FoodTier | 'ALL'>('ALL');
  const [query, setQuery] = useState('');
  const [macroFilter, setMacroFilter] = useState<MacroFilter>('all');

  const dateKey = todayIsoDate();
  const today = getTodayLog(state, dateKey);
  const macros = useMemo(() => sumDailyMacros(today), [today]);
  const targets = useMemo(() => computeDailyTargets(state.passport), [state.passport]);
  const waterPct = Math.min(100, Math.round((today.waterMl / Math.max(1, state.passport.waterTargetMl)) * 100));

  const filteredFoods = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FOOD_CATALOG.filter((item) => {
      if (activeTier !== 'ALL' && item.tier !== activeTier) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) return false;
      if (macroFilter === 'protein' && item.protein < 12) return false;
      if (macroFilter === 'low-edema' && item.edemaRisk !== 'low') return false;
      if (macroFilter === 'low-gi' && item.gi > 45) return false;
      return true;
    });
  }, [activeTier, query, macroFilter]);

  const mutateToday = (updater: (current: ReturnType<typeof getTodayLog>) => ReturnType<typeof getTodayLog>) => {
    onUpdateState((prev) => {
      const current = getTodayLog(prev, dateKey);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: updater(current),
        },
      };
    });
  };

  const eatFood = (food: FoodItem) => {
    const entry: FoodLogEntry = {
      id: crypto.randomUUID(),
      foodId: food.id,
      name: food.name,
      tier: food.tier,
      kcal: food.kcal,
      protein: food.protein,
      fat: food.fat,
      carbs: food.carbs,
      grams: food.servingGrams,
      timestamp: Date.now(),
    };
    mutateToday((cur) => ({ ...cur, foods: [entry, ...cur.foods] }));
    if (food.id === 'pure-water') {
      mutateToday((cur) => ({ ...cur, waterMl: cur.waterMl + food.servingGrams }));
    }
    onLogHealthAction?.(`Питание: ${food.name}`);
  };

  const removeEntry = (id: string) => {
    mutateToday((cur) => ({ ...cur, foods: cur.foods.filter((item) => item.id !== id) }));
  };

  const addWater = (ml: number) => {
    mutateToday((cur) => ({ ...cur, waterMl: Math.min(8000, cur.waterMl + ml) }));
    onLogHealthAction?.(`Вода: +${ml} мл`);
  };

  const resetWater = () => {
    mutateToday((cur) => ({ ...cur, waterMl: 0 }));
  };

  const toggleSaltyNight = () => {
    mutateToday((cur) => ({ ...cur, saltyNight: !cur.saltyNight }));
  };

  return (
    <div className="space-y-6">
      {onOpenScanner && (
        <ObsidianPanel padding="sm" className="border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0">
              <Camera size={18} className="text-amber-600 dark:text-amber-300" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold text-warm-900 dark:text-white inline-flex items-center gap-1.5">
                <span>AI-Едамер: сканер еды и БЖУ</span>
                <Sparkles size={13} className="text-amber-500 shrink-0" aria-hidden="true" />
              </div>
              <p className="text-xs text-warm-600 dark:text-amber-200/70 truncate">
                Сфоткайте тарелку или опишите словами — разбор по граммам, маслу, натрию и риску отёка.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenScanner}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#120E0A] font-display font-bold text-xs cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 shadow-[0_0_20px_-6px_rgba(245,158,11,0.65)] transition-colors"
          >
            <Camera size={14} aria-hidden="true" />
            Сканировать блюдо
          </button>
        </ObsidianPanel>
      )}

      {/* Daily Bio-Vital Rings + Water Tracker */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <ObsidianPanel padding="md" className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white">
                Дневная шкала БЖУ
              </h2>
              <p className="text-xs text-warm-600 dark:text-amber-200/70">
                Цель рассчитана из паспорта тела ({state.passport.currentWeightKg} кг).
              </p>
            </div>
            <div className="font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-300 font-semibold">
              {macros.fTierCount === 0 && today.foods.length > 0
                ? 'Чистый день · 0 F-Tier'
                : macros.fTierCount > 0
                  ? `Срывов F-Tier: ${macros.fTierCount}`
                  : 'Пока нет записей'}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-1">
            <BioRing label="Калории" value={macros.kcal} target={targets.targetKcal} unit="ккал" color="#F59E0B" />
            <BioRing label="Белки" value={macros.protein} target={targets.proteinG} unit="г" color="#10B981" />
            <BioRing label="Жиры" value={macros.fat} target={targets.fatG} unit="г" color="#FEF08A" />
            <BioRing label="Углеводы" value={macros.carbs} target={targets.carbsG} unit="г" color="#34D399" />
          </div>

          {/* Today's consumed log */}
          <div className="pt-3 border-t border-warm-200 dark:border-amber-500/20 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-warm-800 dark:text-amber-100 inline-flex items-center gap-1.5">
                <Utensils size={14} aria-hidden="true" />
                Съедено сегодня ({today.foods.length})
              </span>
              {today.foods.length > 0 && (
                <button
                  type="button"
                  onClick={() => mutateToday((cur) => ({ ...cur, foods: [] }))}
                  className="text-warm-500 hover:text-rose-500 dark:text-amber-200/60 dark:hover:text-rose-300 text-[11px] cursor-pointer"
                >
                  Очистить день
                </button>
              )}
            </div>
            {today.foods.length === 0 ? (
              <p className="text-xs text-warm-500 dark:text-amber-200/60">
                Нажмите «Съел» на карточке любого продукта ниже, чтобы добавить его в дневник.
              </p>
            ) : (
              <ul className="max-h-40 overflow-y-auto divide-y divide-warm-200/70 dark:divide-white/[0.06]">
                {today.foods.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                    <div className="min-w-0 flex items-center gap-2">
                      <span
                        className={`font-mono text-[10px] font-bold shrink-0 ${
                          entry.tier === 'S' || entry.tier === 'A'
                            ? 'text-emerald-600 dark:text-emerald-300'
                            : entry.tier === 'F'
                              ? 'text-rose-600 dark:text-rose-300'
                              : 'text-amber-600 dark:text-amber-300'
                        }`}
                      >
                        {entry.tier}
                      </span>
                      <span className="truncate text-warm-900 dark:text-amber-50">{entry.name}</span>
                      {entry.source === 'ai-scan' && (
                        <span className="font-mono text-[9px] font-bold text-amber-700 dark:text-amber-300 shrink-0">
                          AI
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0 font-mono text-[11px] text-warm-600 dark:text-amber-200/75 tabular-nums">
                      <span>{entry.kcal} ккал</span>
                      <span className="hidden sm:inline">Б{entry.protein} Ж{entry.fat} У{entry.carbs}</span>
                      <button
                        type="button"
                        aria-label={`Удалить ${entry.name}`}
                        onClick={() => removeEntry(entry.id)}
                        className="text-warm-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </ObsidianPanel>

        {/* Water & Sodium Control */}
        <ObsidianPanel padding="md" className="lg:col-span-5 flex flex-col justify-between gap-4 border-emerald-500/25">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-warm-900 dark:text-white inline-flex items-center gap-2">
              <Droplets className="w-5 h-5 text-emerald-500" aria-hidden="true" />
              Водный баланс и натрий
            </h2>
            <p className="text-xs text-warm-600 dark:text-emerald-200/70">
              Цель: {(state.passport.waterTargetMl / 1000).toFixed(1)} л чистой воды в сутки для оттока лимфы.
            </p>
          </div>

          <div className="flex items-center gap-5">
            {/* Animated glass */}
            <div
              className="ng-water-glass shrink-0"
              role="progressbar"
              aria-valuenow={waterPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Уровень выпитой воды"
            >
              <div className="ng-water-fill" style={{ height: `${waterPct}%` }} />
              <div className="ng-water-label font-mono tabular-nums">{waterPct}%</div>
            </div>

            <div className="space-y-3 flex-1 min-w-0">
              <div>
                <div className="font-display text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {(today.waterMl / 1000).toFixed(2)} л
                </div>
                <div className="text-xs text-warm-600 dark:text-amber-200/70 tabular-nums">
                  Осталось: {Math.max(0, state.passport.waterTargetMl - today.waterMl)} мл
                </div>
                {macros.sodiumMg > 0 && (
                  <div className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                    macros.sodiumMg >= 2300 ? 'text-rose-600 dark:text-rose-300 font-semibold' : 'text-warm-500 dark:text-amber-200/65'
                  }`}>
                    Натрий (AI-сканы): ~{macros.sodiumMg} мг
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => addWater(250)}
                  className="ng-bio-btn px-3 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                >
                  <Plus size={13} aria-hidden="true" />250 мл
                </button>
                <button
                  type="button"
                  onClick={() => addWater(500)}
                  className="ng-bio-btn px-3 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                >
                  <Plus size={13} aria-hidden="true" />500 мл
                </button>
                <button
                  type="button"
                  onClick={resetWater}
                  title="Сбросить воду за сегодня"
                  aria-label="Сбросить воду за сегодня"
                  className="ng-knowledge-button px-2.5 py-2 text-xs"
                >
                  <RotateCcw size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-warm-200 dark:border-emerald-500/20">
            <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
              <span className="font-medium text-warm-800 dark:text-amber-100">
                Ел солёное на ночь
              </span>
              <input
                type="checkbox"
                checked={today.saltyNight}
                onChange={toggleSaltyNight}
                className="w-4 h-4 accent-rose-500 cursor-pointer"
              />
            </label>
            {today.saltyNight && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-rose-500" aria-hidden="true" />
                <span>Утром высокий риск отёка! Предупреждение передано в модуль «Лицо и AI-Аудит».</span>
              </div>
            )}

            <label className="flex items-center justify-between gap-3 text-[11px] text-warm-600 dark:text-amber-200/70">
              <span>Суточная цель воды</span>
              <select
                value={state.passport.waterTargetMl}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  onUpdateState((prev) => ({
                    ...prev,
                    passport: { ...prev.passport, waterTargetMl: next },
                  }));
                }}
                className="ng-knowledge-input !w-auto !py-1 !px-2 text-xs font-mono"
              >
                <option value={2500}>2.5 л</option>
                <option value={3000}>3.0 л</option>
                <option value={3500}>3.5 л</option>
              </select>
            </label>
          </div>
        </ObsidianPanel>
      </div>

      {/* Tier Filter & Search Bar */}
      <ObsidianPanel padding="sm" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTier('ALL')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer transition-colors ${
              activeTier === 'ALL'
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-800 dark:text-emerald-200'
                : 'border-warm-300 dark:border-white/10 text-warm-700 dark:text-amber-200/75'
            }`}
          >
            Все ({FOOD_CATALOG.length})
          </button>
          {FOOD_TIERS.map((tier) => (
            <button
              key={tier.id}
              type="button"
              onClick={() => setActiveTier(tier.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer transition-colors ${
                activeTier === tier.id
                  ? 'bg-white/10 border-current font-bold'
                  : 'border-warm-300 dark:border-white/10 text-warm-700 dark:text-amber-200/75'
              }`}
              style={activeTier === tier.id ? { color: tier.accent, borderColor: tier.accent } : undefined}
            >
              {tier.id}-Tier
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <label className="ng-knowledge-search flex-1">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск продукта или категории…"
              aria-label="Поиск продукта"
            />
          </label>
          <select
            aria-label="Фильтр по БЖУ"
            value={macroFilter}
            onChange={(e) => setMacroFilter(e.target.value as MacroFilter)}
            className="ng-knowledge-input sm:!w-52 text-xs"
          >
            <option value="all">Все нутриенты</option>
            <option value="protein">Высокий белок (≥ 12 г)</option>
            <option value="low-edema">Низкий риск отёка</option>
            <option value="low-gi">Низкий ГИ (≤ 45)</option>
          </select>
        </div>
      </ObsidianPanel>

      {/* Food Cards Grid grouped cleanly by tier */}
      <div className="space-y-6">
        {FOOD_TIERS.filter((t) => activeTier === 'ALL' || t.id === activeTier).map((tier) => {
          const items = filteredFoods.filter((item) => item.tier === tier.id);
          if (!items.length) return null;
          return (
            <section key={tier.id} className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-warm-200 dark:border-white/10 pb-2">
                <h3 className="font-display text-lg font-extrabold" style={{ color: tier.accent }}>
                  {tier.title}
                </h3>
                <span className="text-xs text-warm-600 dark:text-amber-200/70">{tier.subtitle}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {items.map((food) => {
                  const edema = EDEMA_META[food.edemaRisk];
                  return (
                    <ObsidianPanel
                      key={food.id}
                      padding="sm"
                      className="flex flex-col justify-between gap-3 h-full"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="font-display text-sm font-bold text-warm-900 dark:text-amber-50">
                            {food.name}
                          </h4>
                          <span
                            className="font-mono text-xs font-extrabold shrink-0"
                            style={{ color: tier.accent }}
                          >
                            {food.tier}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono text-warm-600 dark:text-amber-200/75 tabular-nums">
                          <span>{food.servingLabel}</span>
                          <span>·</span>
                          <span>{food.kcal} ккал</span>
                          <span>·</span>
                          <span>ГИ {food.gi}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 pt-1 text-[11px] font-mono tabular-nums">
                          <div className="rounded-lg bg-emerald-500/10 px-2 py-1 text-center text-emerald-800 dark:text-emerald-300">
                            Б {food.protein} г
                          </div>
                          <div className="rounded-lg bg-amber-500/10 px-2 py-1 text-center text-amber-800 dark:text-amber-200">
                            Ж {food.fat} г
                          </div>
                          <div className="rounded-lg bg-warm-200/70 dark:bg-white/[0.06] px-2 py-1 text-center text-warm-800 dark:text-amber-100">
                            У {food.carbs} г
                          </div>
                        </div>
                        <p className="text-xs text-warm-600 dark:text-amber-100/75 leading-relaxed pt-0.5">
                          {food.note}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-warm-200/70 dark:border-white/[0.07]">
                        <span className={`text-[11px] font-medium ${edema.cls}`}>{edema.label}</span>
                        <button
                          type="button"
                          onClick={() => eatFood(food)}
                          className="ng-bio-btn px-3 py-1.5 text-xs font-semibold cursor-pointer shrink-0"
                        >
                          Съел
                        </button>
                      </div>
                    </ObsidianPanel>
                  );
                })}
              </div>
            </section>
          );
        })}

        {filteredFoods.length === 0 && (
          <ObsidianPanel padding="md" className="text-center text-sm text-warm-600 dark:text-amber-200/70">
            По вашему фильтру продукты не найдены.
          </ObsidianPanel>
        )}
      </div>
    </div>
  );
}
