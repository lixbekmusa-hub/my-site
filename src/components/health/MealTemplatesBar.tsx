import { useState } from 'react';
import { Plus, Trash2, UtensilsCrossed } from 'lucide-react';
import { todayIsoDate } from '../profile/profileStorage';
import {
  getTodayLog,
  type HealthState,
  type MealTemplateItem,
} from './healthStorage';

const DEFAULT_MEAL_TEMPLATES: MealTemplateItem[] = [
  {
    id: 'preset-eggs-buckwheat',
    name: 'Завтрак: 4 яйца + гречка',
    kcal: 540,
    protein: 34,
    fat: 22,
    carbs: 48,
    sodiumMg: 360,
    grams: 380,
    tier: 'S',
  },
  {
    id: 'preset-chicken-rice',
    name: 'Обед: курица + рис + овощи',
    kcal: 610,
    protein: 48,
    fat: 12,
    carbs: 72,
    sodiumMg: 420,
    grams: 450,
    tier: 'S',
  },
  {
    id: 'preset-cottage-berries',
    name: 'Ужин: творог 5% + ягоды',
    kcal: 280,
    protein: 32,
    fat: 9,
    carbs: 16,
    sodiumMg: 140,
    grams: 260,
    tier: 'A',
  },
];

interface MealTemplatesBarProps {
  state: HealthState;
  onUpdateState: (updater: (prev: HealthState) => HealthState) => void;
  onLogHealthAction?: (label: string) => void;
}

export function MealTemplatesBar({
  state,
  onUpdateState,
  onLogHealthAction,
}: MealTemplatesBarProps) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [kcal, setKcal] = useState('450');
  const [protein, setProtein] = useState('35');
  const [fat, setFat] = useState('14');
  const [carbs, setCarbs] = useState('45');
  const [sodiumMg, setSodiumMg] = useState('350');

  const customTemplates = state.mealTemplates ?? [];
  const allTemplates = [...customTemplates, ...DEFAULT_MEAL_TEMPLATES];

  const logTemplate = (tpl: MealTemplateItem) => {
    const key = todayIsoDate();
    onUpdateState((prev) => {
      const cur = getTodayLog(prev, key);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [key]: {
            ...cur,
            foods: [
              {
                id: crypto.randomUUID(),
                foodId: tpl.id,
                name: tpl.name,
                tier: tpl.tier,
                kcal: tpl.kcal,
                protein: tpl.protein,
                fat: tpl.fat,
                carbs: tpl.carbs,
                sodiumMg: tpl.sodiumMg,
                grams: tpl.grams ?? 300,
                bloatRisk: (tpl.sodiumMg ?? 0) > 900 ? 'high' : (tpl.sodiumMg ?? 0) > 550 ? 'medium' : 'low',
                source: 'catalog',
                timestamp: Date.now(),
              },
              ...cur.foods,
            ],
          },
        },
      };
    });
    onLogHealthAction?.(`Питание: ${tpl.name} (${tpl.kcal} ккал)`);
  };

  const handleSaveCustom = () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const item: MealTemplateItem = {
      id: `tpl-${Date.now()}`,
      name: cleanName.slice(0, 64),
      kcal: Math.max(0, Math.round(Number(kcal) || 0)),
      protein: Math.max(0, Math.round(Number(protein) || 0)),
      fat: Math.max(0, Math.round(Number(fat) || 0)),
      carbs: Math.max(0, Math.round(Number(carbs) || 0)),
      sodiumMg: Math.max(0, Math.round(Number(sodiumMg) || 0)),
      grams: 300,
      tier: 'A',
    };
    onUpdateState((prev) => ({
      ...prev,
      mealTemplates: [item, ...(prev.mealTemplates ?? [])].slice(0, 20),
    }));
    setName('');
    setAdding(false);
  };

  const handleDeleteCustom = (id: string) => {
    onUpdateState((prev) => ({
      ...prev,
      mealTemplates: (prev.mealTemplates ?? []).filter((t) => t.id !== id),
    }));
  };

  return (
    <div className="obsidian-panel p-4 space-y-3 border-emerald-500/20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-xs font-bold text-warm-900 dark:text-amber-50">
          <UtensilsCrossed size={14} className="text-emerald-400" aria-hidden="true" />
          <span>Мои связки (1 клик)</span>
        </div>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
        >
          <Plus size={13} aria-hidden="true" />
          {adding ? 'Закрыть' : 'Сохранить свою'}
        </button>
      </div>

      {adding && (
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-1 text-xs">
          <input
            type="text"
            placeholder="Название блюда"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="col-span-2 ng-knowledge-input text-xs py-1.5"
          />
          <input type="number" min={0} placeholder="Ккал" value={kcal} onChange={(e) => setKcal(e.target.value)} className="ng-knowledge-input text-xs py-1.5" />
          <input type="number" min={0} placeholder="Белок" value={protein} onChange={(e) => setProtein(e.target.value)} className="ng-knowledge-input text-xs py-1.5" />
          <input type="number" min={0} placeholder="Натрий мг" value={sodiumMg} onChange={(e) => setSodiumMg(e.target.value)} className="ng-knowledge-input text-xs py-1.5" />
          <button type="button" onClick={handleSaveCustom} className="ng-primary px-3 py-1.5 text-xs font-bold cursor-pointer">
            Добавить
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {allTemplates.map((tpl) => {
          const isCustom = customTemplates.some((c) => c.id === tpl.id);
          return (
            <div key={tpl.id} className="inline-flex items-center rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] overflow-hidden">
              <button
                type="button"
                onClick={() => logTemplate(tpl)}
                className="px-3 py-1.5 text-left hover:bg-emerald-500/15 transition-colors cursor-pointer"
                title={`Добавить ${tpl.name} в дневник сегодня`}
              >
                <div className="text-[11px] font-semibold text-warm-900 dark:text-amber-50">{tpl.name}</div>
                <div className="text-[10px] font-mono text-emerald-700 dark:text-emerald-300/85 tabular-nums">
                  {tpl.kcal} ккал · Б{tpl.protein} Ж{tpl.fat} У{tpl.carbs}{tpl.sodiumMg ? ` · Na ${tpl.sodiumMg}мг` : ''}
                </div>
              </button>
              {isCustom && (
                <button
                  type="button"
                  aria-label={`Удалить шаблон ${tpl.name}`}
                  onClick={() => handleDeleteCustom(tpl.id)}
                  className="px-2 self-stretch text-warm-500 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
