export type FoodTier = 'S' | 'A' | 'B' | 'C' | 'F';
export type EdemaRisk = 'low' | 'medium' | 'high';

export interface FoodItem {
  id: string;
  name: string;
  tier: FoodTier;
  servingGrams: number;
  servingLabel: string;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  gi: number;
  edemaRisk: EdemaRisk;
  category: string;
  note: string;
}

export interface TierMeta {
  id: FoodTier;
  title: string;
  subtitle: string;
  accent: string;
}

export const FOOD_TIERS: readonly TierMeta[] = [
  { id: 'S', title: 'S-Tier · Элита', subtitle: 'Чистый белок, минимум воды под кожей, острые скулы', accent: '#10B981' },
  { id: 'A', title: 'A-Tier · База', subtitle: 'Надёжный фундамент силы, кожи и восстановления', accent: '#34D399' },
  { id: 'B', title: 'B-Tier · Умеренно', subtitle: 'Рабочее топливо в первой половине дня и вокруг тренировок', accent: '#F59E0B' },
  { id: 'C', title: 'C-Tier · Скрытые отёки', subtitle: 'Задерживает натрий и воду под кожей, следить за порциями', accent: '#FB923C' },
  { id: 'F', title: 'F-Tier · Токсичный яд', subtitle: 'Прямая причина пастозности, воспалений и потери рельефа', accent: '#FB7185' },
];

export const FOOD_CATALOG: readonly FoodItem[] = [
  // S-Tier
  {
    id: 'turkey-breast',
    name: 'Грудка индейки',
    tier: 'S',
    servingGrams: 150,
    servingLabel: '150 г (готов.)',
    kcal: 165,
    protein: 34,
    fat: 2,
    carbs: 0,
    gi: 0,
    edemaRisk: 'low',
    category: 'Белок',
    note: 'Эталонный сухой белок: максимум сытости и ноль задержки жидкости.',
  },
  {
    id: 'chicken-breast',
    name: 'Куриная грудка',
    tier: 'S',
    servingGrams: 150,
    servingLabel: '150 г (готов.)',
    kcal: 175,
    protein: 33,
    fat: 4,
    carbs: 0,
    gi: 0,
    edemaRisk: 'low',
    category: 'Белок',
    note: 'Базовый строительный материал для рельефа без лишнего натрия.',
  },
  {
    id: 'eggs',
    name: 'Яйца куриные (2 шт.)',
    tier: 'S',
    servingGrams: 110,
    servingLabel: '2 крупных',
    kcal: 156,
    protein: 13,
    fat: 11,
    carbs: 1,
    gi: 0,
    edemaRisk: 'low',
    category: 'Белок',
    note: 'Идеальный аминокислотный профиль, холин для мозга и кожи.',
  },
  {
    id: 'salmon',
    name: 'Лосось / форель',
    tier: 'S',
    servingGrams: 140,
    servingLabel: '140 г филе',
    kcal: 280,
    protein: 28,
    fat: 18,
    carbs: 0,
    gi: 0,
    edemaRisk: 'low',
    category: 'Омега-3',
    note: 'Снижает системное воспаление и улучшает плотность кожи лица.',
  },
  {
    id: 'tuna',
    name: 'Тунец (стейк / в соб. соку)',
    tier: 'S',
    servingGrams: 130,
    servingLabel: '130 г',
    kcal: 150,
    protein: 32,
    fat: 2,
    carbs: 0,
    gi: 0,
    edemaRisk: 'low',
    category: 'Белок',
    note: 'Ультра-чистый белок для сушки; проверяй соль в консервах.',
  },
  {
    id: 'wild-rice',
    name: 'Дикий рис',
    tier: 'S',
    servingGrams: 180,
    servingLabel: '180 г (готов.)',
    kcal: 182,
    protein: 7,
    fat: 1,
    carbs: 38,
    gi: 45,
    edemaRisk: 'low',
    category: 'Углеводы',
    note: 'Медленная энергия без резких скачков инсулина и отёков.',
  },
  {
    id: 'broccoli',
    name: 'Брокколи',
    tier: 'S',
    servingGrams: 150,
    servingLabel: '150 г',
    kcal: 51,
    protein: 4,
    fat: 0.5,
    carbs: 10,
    gi: 15,
    edemaRisk: 'low',
    category: 'Овощи',
    note: 'Калий и клетчатка — естественный дренаж и детокс кожи.',
  },
  {
    id: 'buckwheat',
    name: 'Гречка',
    tier: 'S',
    servingGrams: 180,
    servingLabel: '180 г (готов.)',
    kcal: 198,
    protein: 7,
    fat: 2,
    carbs: 39,
    gi: 50,
    edemaRisk: 'low',
    category: 'Углеводы',
    note: 'Магний, рутин и ровная гликемия — чистый выбор на обед.',
  },
  {
    id: 'berries',
    name: 'Ягоды (черника, малина)',
    tier: 'S',
    servingGrams: 120,
    servingLabel: '120 г',
    kcal: 64,
    protein: 1,
    fat: 0.5,
    carbs: 14,
    gi: 25,
    edemaRisk: 'low',
    category: 'Антиоксиданты',
    note: 'Минимум сахара и мощная защита коллагена кожи.',
  },
  {
    id: 'pure-water',
    name: 'Чистая вода',
    tier: 'S',
    servingGrams: 500,
    servingLabel: '500 мл',
    kcal: 0,
    protein: 0,
    fat: 0,
    carbs: 0,
    gi: 0,
    edemaRisk: 'low',
    category: 'Гидратация',
    note: 'Смывает лишний натрий и запускает лимфодренаж лица.',
  },

  // A-Tier
  {
    id: 'lean-beef',
    name: 'Говядина постная',
    tier: 'A',
    servingGrams: 150,
    servingLabel: '150 г (готов.)',
    kcal: 245,
    protein: 32,
    fat: 12,
    carbs: 0,
    gi: 0,
    edemaRisk: 'low',
    category: 'Белок',
    note: 'Цинк, железо и креатин для силы и здорового тонуса.',
  },
  {
    id: 'oatmeal',
    name: 'Овсянка (долгой варки)',
    tier: 'A',
    servingGrams: 180,
    servingLabel: '180 г (на воде)',
    kcal: 158,
    protein: 6,
    fat: 3,
    carbs: 27,
    gi: 55,
    edemaRisk: 'low',
    category: 'Углеводы',
    note: 'Ровная энергия на утро и бета-глюкан для ЖКТ.',
  },
  {
    id: 'cottage-cheese',
    name: 'Творог 2–5%',
    tier: 'A',
    servingGrams: 150,
    servingLabel: '150 г',
    kcal: 170,
    protein: 24,
    fat: 6,
    carbs: 4,
    gi: 30,
    edemaRisk: 'medium',
    category: 'Белок',
    note: 'Отличный казеин, но у части людей молочка на ночь даёт лёгкую пастозность.',
  },
  {
    id: 'avocado',
    name: 'Авокадо',
    tier: 'A',
    servingGrams: 100,
    servingLabel: '100 г (половина)',
    kcal: 160,
    protein: 2,
    fat: 15,
    carbs: 9,
    gi: 15,
    edemaRisk: 'low',
    category: 'Жиры',
    note: 'Чемпион по калию: активно выводит воду, которую держит соль.',
  },
  {
    id: 'nuts',
    name: 'Грецкие орехи / миндаль',
    tier: 'A',
    servingGrams: 30,
    servingLabel: '30 г (горсть)',
    kcal: 185,
    protein: 6,
    fat: 16,
    carbs: 5,
    gi: 15,
    edemaRisk: 'low',
    category: 'Жиры',
    note: 'Бери без соли и жарки; контролируй порцию по калориям.',
  },
  {
    id: 'olive-oil',
    name: 'Оливковое масло EV',
    tier: 'A',
    servingGrams: 14,
    servingLabel: '1 ст. ложка',
    kcal: 120,
    protein: 0,
    fat: 14,
    carbs: 0,
    gi: 0,
    edemaRisk: 'low',
    category: 'Жиры',
    note: 'Мононенасыщенные жиры и полифенолы для гормонального фона.',
  },

  // B-Tier
  {
    id: 'pasta-durum',
    name: 'Макароны твёрдых сортов',
    tier: 'B',
    servingGrams: 180,
    servingLabel: '180 г (готов.)',
    kcal: 225,
    protein: 8,
    fat: 1,
    carbs: 45,
    gi: 55,
    edemaRisk: 'medium',
    category: 'Углеводы',
    note: 'Хорошо до/после тренировки; вечером избыток гликогена держит воду.',
  },
  {
    id: 'banana',
    name: 'Банан',
    tier: 'B',
    servingGrams: 120,
    servingLabel: '1 средний',
    kcal: 107,
    protein: 1.3,
    fat: 0.4,
    carbs: 27,
    gi: 58,
    edemaRisk: 'low',
    category: 'Углеводы',
    note: 'Богат калием, удобный предтрен. Не перебарщивай на сушке.',
  },
  {
    id: 'hard-cheese',
    name: 'Сыр твёрдый',
    tier: 'B',
    servingGrams: 40,
    servingLabel: '40 г',
    kcal: 145,
    protein: 10,
    fat: 11,
    carbs: 1,
    gi: 0,
    edemaRisk: 'medium',
    category: 'Молочка',
    note: 'Много натрия и насыщенных жиров — держи в дневном лимите.',
  },
  {
    id: 'potato',
    name: 'Картофель запечённый',
    tier: 'B',
    servingGrams: 200,
    servingLabel: '200 г',
    kcal: 165,
    protein: 4,
    fat: 0.3,
    carbs: 37,
    gi: 70,
    edemaRisk: 'low',
    category: 'Углеводы',
    note: 'Отличный источник калия, но не солить на ночь и без масла фри.',
  },

  // C-Tier
  {
    id: 'sauces',
    name: 'Соусы (майонез, соевый, кетчуп)',
    tier: 'C',
    servingGrams: 35,
    servingLabel: '2 ст. ложки',
    kcal: 95,
    protein: 1,
    fat: 7,
    carbs: 7,
    gi: 65,
    edemaRisk: 'high',
    category: 'Натрий',
    note: 'Скрытая соль + сахар = гарантированная задержка воды на лице утром.',
  },
  {
    id: 'canned-food',
    name: 'Консервы в рассоле',
    tier: 'C',
    servingGrams: 150,
    servingLabel: '150 г',
    kcal: 190,
    protein: 18,
    fat: 11,
    carbs: 4,
    gi: 0,
    edemaRisk: 'high',
    category: 'Натрий',
    note: 'Концентрат соли заливает веки и сглаживает угол челюсти.',
  },
  {
    id: 'pickles',
    name: 'Соленья / маринады',
    tier: 'C',
    servingGrams: 100,
    servingLabel: '100 г',
    kcal: 24,
    protein: 1,
    fat: 0,
    carbs: 4,
    gi: 15,
    edemaRisk: 'high',
    category: 'Натрий',
    note: 'Один приём вечером добавляет +0.5–1 кг воды на весах к утру.',
  },
  {
    id: 'excess-dairy',
    name: 'Избыток молочки (сладкий йогурт / молоко)',
    tier: 'C',
    servingGrams: 250,
    servingLabel: '250 мл',
    kcal: 185,
    protein: 8,
    fat: 6,
    carbs: 24,
    gi: 60,
    edemaRisk: 'high',
    category: 'Молочка',
    note: 'Повышает инсулиновый отклик (IGF-1) — может провоцировать акне и отёчность.',
  },

  // F-Tier
  {
    id: 'sugar',
    name: 'Сахар / сладости',
    tier: 'F',
    servingGrams: 60,
    servingLabel: '60 г',
    kcal: 240,
    protein: 0,
    fat: 0,
    carbs: 60,
    gi: 85,
    edemaRisk: 'high',
    category: 'Токсин',
    note: 'Гликация коллагена, скачок инсулина, воспаления и «залитые» щёки.',
  },
  {
    id: 'fast-food',
    name: 'Фастфуд (бургеры, фри)',
    tier: 'F',
    servingGrams: 320,
    servingLabel: '1 комбо',
    kcal: 780,
    protein: 24,
    fat: 42,
    carbs: 76,
    gi: 82,
    edemaRisk: 'high',
    category: 'Токсин',
    note: 'Трансжиры + двойная доза натрия = потеря скул на 24–48 часов.',
  },
  {
    id: 'energy-drink',
    name: 'Сладкие энергетики',
    tier: 'F',
    servingGrams: 450,
    servingLabel: '1 банка 450 мл',
    kcal: 215,
    protein: 0,
    fat: 0,
    carbs: 52,
    gi: 88,
    edemaRisk: 'high',
    category: 'Токсин',
    note: 'Обезвоживание, удар по сну, высокий кортизол и мешки под глазами.',
  },
  {
    id: 'alcohol',
    name: 'Алкоголь',
    tier: 'F',
    servingGrams: 330,
    servingLabel: '1 порция',
    kcal: 220,
    protein: 0,
    fat: 0,
    carbs: 14,
    gi: 75,
    edemaRisk: 'high',
    category: 'Токсин',
    note: 'Блокирует лимфоотток, ломает фазу глубокого сна и сушит кожу.',
  },
  {
    id: 'chips',
    name: 'Чипсы / снеки',
    tier: 'F',
    servingGrams: 90,
    servingLabel: '1 пачка 90 г',
    kcal: 485,
    protein: 6,
    fat: 31,
    carbs: 46,
    gi: 85,
    edemaRisk: 'high',
    category: 'Токсин',
    note: 'Комбинация трансжиров, крахмала и соли — главный враг чистого лица.',
  },
];

export interface ProtocolStep {
  id: string;
  title: string;
  durationSec: number;
  detail: string;
}

export interface DailyProtocol {
  id: 'morning' | 'evening';
  title: string;
  totalMinutes: number;
  subtitle: string;
  steps: readonly ProtocolStep[];
}

export const DAILY_PROTOCOLS: readonly DailyProtocol[] = [
  {
    id: 'morning',
    title: 'Утренний протокол «Де-паффинг и Запуск»',
    totalMinutes: 15,
    subtitle: 'Разгон лимфы, отток жидкости от лица и ровная осанка на весь день.',
    steps: [
      {
        id: 'm-water',
        title: '500 мл тёплой воды с лимоном',
        durationSec: 120,
        detail: 'Запуск ЖКТ и вымывание избытка натрия после сна.',
      },
      {
        id: 'm-jumps',
        title: 'Лимфодренажные прыжки / встряхивания (100 раз)',
        durationSec: 180,
        detail: 'Лёгкие отрывы пяток от пола — запускает вертикальный ток лимфы.',
      },
      {
        id: 'm-massage',
        title: 'Массаж апоневроза головы и шеи',
        durationSec: 300,
        detail: 'Сними спазм с затылка, трапеций и грудино-ключично-сосцевидной мышцы.',
      },
      {
        id: 'm-cold',
        title: 'Холодное умывание / контрастный душ',
        durationSec: 180,
        detail: 'Сужает сосуды, убирает утреннюю пастозность век и будит ЦНС.',
      },
    ],
  },
  {
    id: 'evening',
    title: 'Вечерний протокол «Восстановление и Анти-спазм»',
    totalMinutes: 20,
    subtitle: 'Снимает «текстовую шею» и не даёт проснуться с заплывшим лицом.',
    steps: [
      {
        id: 'e-stretch',
        title: 'Растяжка грудных мышц и шеи у стены',
        durationSec: 300,
        detail: 'Расправь плечи, убери зажатость спереди — овал лица сразу подтягивается.',
      },
      {
        id: 'e-nosalt',
        title: 'Стоп углеводам и соли за 3 часа до сна',
        durationSec: 60,
        detail: 'Подтверди, что на ночь нет соусов, солений и сладких напитков.',
      },
      {
        id: 'e-chintuck',
        title: 'Chin Tucks (3 подхода × 12 повторений)',
        durationSec: 240,
        detail: 'Мягко втяни подбородок назад, вытягивая макушку вверх без наклона головы.',
      },
      {
        id: 'e-sleep',
        title: 'Подготовка ко сну на спине (умеренная подушка)',
        durationSec: 120,
        detail: 'Профилактика заломов, утренней асимметрии и пережатия лимфоузлов.',
      },
    ],
  },
];

export interface ExerciseTemplate {
  id: string;
  name: string;
  sets: string;
  restSec: number;
  defaultWeightKg: number;
  focus: string;
}

export interface WorkoutSplit {
  id: 'fullbody' | 'ppl-push' | 'ppl-pull' | 'ppl-legs';
  label: string;
  subtitle: string;
  exercises: readonly ExerciseTemplate[];
}

export const WORKOUT_SPLITS: readonly WorkoutSplit[] = [
  {
    id: 'fullbody',
    label: 'Фулбоди (3×/нед)',
    subtitle: 'Оптимально для рельефа, расхода калорий и осанки.',
    exercises: [
      { id: 'fb-squat', name: 'Приседания со штангой / в Смите', sets: '3 × 8–10', restSec: 120, defaultWeightKg: 60, focus: 'Ноги и кор' },
      { id: 'fb-press', name: 'Жим гантелей на наклонной скамье', sets: '3 × 10', restSec: 90, defaultWeightKg: 20, focus: 'Верх груди' },
      { id: 'fb-row', name: 'Тяга штанги / блока в наклоне', sets: '4 × 10–12', restSec: 90, defaultWeightKg: 50, focus: 'Спина и осанка' },
      { id: 'fb-facepull', name: 'Face Pull (тяга к лицу)', sets: '3 × 15', restSec: 60, defaultWeightKg: 15, focus: 'Задняя дельта, шея' },
      { id: 'fb-lateral', name: 'Махи гантелями в стороны', sets: '3 × 12–15', restSec: 60, defaultWeightKg: 8, focus: 'Ширина плеч' },
    ],
  },
  {
    id: 'ppl-push',
    label: 'PPL · Push',
    subtitle: 'Грудь, передняя/средняя дельта, трицепс.',
    exercises: [
      { id: 'p-bench', name: 'Жим лёжа', sets: '4 × 6–8', restSec: 120, defaultWeightKg: 65, focus: 'Грудь' },
      { id: 'p-ohp', name: 'Жим гантелей сидя', sets: '3 × 10', restSec: 90, defaultWeightKg: 18, focus: 'Плечи' },
      { id: 'p-dips', name: 'Отжимания на брусьях', sets: '3 × 10–12', restSec: 90, defaultWeightKg: 0, focus: 'Грудь/трицепс' },
      { id: 'p-lat', name: 'Махи в стороны (контроль)', sets: '4 × 15', restSec: 60, defaultWeightKg: 8, focus: 'Средняя дельта' },
    ],
  },
  {
    id: 'ppl-pull',
    label: 'PPL · Pull',
    subtitle: 'Ширина спины, ромбовидные и здоровая шея.',
    exercises: [
      { id: 'pl-pullup', name: 'Подтягивания широким хватом', sets: '4 × 8–10', restSec: 120, defaultWeightKg: 0, focus: 'Широчайшие' },
      { id: 'pl-row', name: 'Тяга гантели одной рукой', sets: '3 × 10–12', restSec: 90, defaultWeightKg: 22, focus: 'Толщина спины' },
      { id: 'pl-fp', name: 'Face Pull с задержкой', sets: '4 × 15', restSec: 60, defaultWeightKg: 15, focus: 'Осанка' },
      { id: 'pl-curl', name: 'Подъём гантелей на бицепс', sets: '3 × 12', restSec: 60, defaultWeightKg: 12, focus: 'Бицепс' },
    ],
  },
  {
    id: 'ppl-legs',
    label: 'PPL · Legs',
    subtitle: 'Метаболический отклик, пресс и устойчивость корпуса.',
    exercises: [
      { id: 'lg-rdl', name: 'Румынская тяга', sets: '4 × 8–10', restSec: 120, defaultWeightKg: 60, focus: 'Задняя цепь' },
      { id: 'lg-split', name: 'Болгарские выпады', sets: '3 × 10', restSec: 90, defaultWeightKg: 12, focus: 'Квадрицепс/ягодицы' },
      { id: 'lg-calf', name: 'Подъёмы на носки', sets: '4 × 15', restSec: 60, defaultWeightKg: 30, focus: 'Икры и лимфоотток' },
      { id: 'lg-plank', name: 'Планка с контролем таза', sets: '3 × 60 сек', restSec: 60, defaultWeightKg: 0, focus: 'Кор' },
    ],
  },
];

export const FACE_TECHNIQUES = [
  {
    id: 'mewing',
    title: 'Mewing (правильное положение языка)',
    cue: 'Корень языка прижат к нёбу, губы сомкнуты, зубы едва касаются, дыхание строго через нос.',
    avoid: 'Не дави языком в передние зубы и не стискивай челюсть со всей силой (это ведёт к спазму жевательных мышц).',
    holdSec: 60,
  },
  {
    id: 'chintuck',
    title: 'Chin Tuck (выравнивание шеи)',
    cue: 'Смотри прямо, мягко задвинь подбородок назад, будто делаешь «двойной подбородок», и вытяни затылок вверх.',
    avoid: 'Не задирай и не опускай нос. Держи 5 секунд, затем плавно отпускай — 12 повторений.',
    holdSec: 30,
  },
] as const;
