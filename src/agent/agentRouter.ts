/**
 * Three-Tier Adaptive Latency Router for the NetGuard AI Agent:
 * - Tier 0 (0–150 ms, ZERO LLM): Learned Intent Cache + deterministic Russian parser
 *   (compound navigation + exact dictation mode + water/UI/summary shortcuts).
 * - Tier 1 (thinking_level: 'low'): Compact Fast Mode with smart context pruning.
 * - Tier 2 (thinking_level: 'high', SSE): Deep calculations, planning, BMR/TDEE math,
 *   full BodyPassport + 7–30 day trends.
 */
import type { AgentConfig, AgentMood, AgentSpeedMode } from './agentConfig';
import {
  matchLearnedShortcut,
  normalizePhrase,
} from './learningMemory';
import type { AgentAction } from './siteActions';
import {
  computeDailyTargets,
  getTodayLog,
  sumDailyMacros,
  type HealthState,
} from '../components/health/healthStorage';
import { todayIsoDate } from '../components/profile/profileStorage';

export type AgentTier = 0 | 1 | 2;
export type AgentThinkingLevel = 'low' | 'medium' | 'high';
export type ContextModule = 'nutrition' | 'body' | 'face' | 'notes' | 'settings';

export interface RouteDecision {
  tier: AgentTier;
  thinkingLevel: AgentThinkingLevel;
  contextModules: ContextModule[];
  reason: string;
  // Populated when tier === 0
  instantReply?: string;
  instantMood?: AgentMood;
  instantActions?: AgentAction[];
  fromLearnedShortcut?: boolean;
}

/**
 * Formats dictated text accurately without LLM rewriting:
 * preserves every word, capitalizes the first character, ensures ending punctuation.
 */
export function formatDictationText(raw: string): string {
  const trimmed = raw
    .replace(/^[\s,:;\-—]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!trimmed) return '';
  const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  if (/[.!?…]$/.test(capitalized)) return capitalized;
  return `${capitalized}.`;
}

function makeNoteTitle(body: string): string {
  const clean = body.replace(/[.!?…]+$/g, '').trim();
  if (clean.length <= 42) return clean || `Заметка ${todayIsoDate()}`;
  const cut = clean.slice(0, 42);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 16 ? cut.slice(0, lastSpace) : cut).trim();
}

/**
 * Determines which context modules are relevant to the prompt (saves 60-80% tokens on Tier 1).
 */
export function selectRelevantContextModules(message: string): ContextModule[] {
  const norm = normalizePhrase(message);
  const modules = new Set<ContextModule>();

  if (/(вод|мл|литр|стакан|еда|едамер|калор|ккал|бжу|белк|жир|углевод|натри|солен|диет|рацион|поесть|съел|завтрак|обед|ужин|перекус)/.test(norm)) {
    modules.add('nutrition');
  }
  if (/(вес|рост|возраст|паспорт|тело|масс|похуд|сушк|набор|деблоут|bmr|tdee|норм|активност|замер|тали|бицепс|тренир|осанк)/.test(norm)) {
    modules.add('body');
    modules.add('nutrition');
  }
  if (/(лиц|аудит|оценк|отек|отёк|челюст|кантус|глаз|кож|3d|сканер|ar|до и после)/.test(norm)) {
    modules.add('face');
  }
  if (/(заметк|база знан|дикт|список|запиш|напиш|поиск)/.test(norm)) {
    modules.add('notes');
  }
  if (/(тем[ауы]|звук|sfx|оформл|темн|светл|настройк|голос|анимац|бэкап)/.test(norm)) {
    modules.add('settings');
  }

  if (modules.size === 0) {
    // Keep minimal nutrition snapshot for general casual check-ins
    modules.add('nutrition');
  }
  return Array.from(modules);
}

/**
 * Detects whether a query requires Tier 2 deep math, multi-day planning, or diagnostic reasoning.
 */
function isDeepAnalyticalQuery(norm: string): boolean {
  const strongPatterns = [
    /сколько.*нужно.*есть/,
    /рассчита(й|ть).*норм/,
    /расчет|расчёт/,
    /набра(ть|ли).*масс/,
    /похуде(ть|ние)|дефицит.*калор|профицит/,
    /план.*(сушк|набор|деблоут|питан|тренир|недел|месяц)/,
    /на\s+\d+\s*(дн|недел|месяц)/,
    /в\s+течени(е|и)\s*(месяц|недел)/,
    /почему.*падает.*оценк/,
    /что\s+поменять\s+в\s+рацион/,
    /\bbmr\b|\btdee\b|миффлин|прогресси/,
    /анализ.*(рацион|прогресс|лиц|метрик)/,
  ];
  return strongPatterns.some((re) => re.test(norm));
}

function parseWaterMl(norm: string): number | null {
  if (/пол[\s-]?литр|поллитр/.test(norm)) return 500;
  const literMatch = norm.match(/(\d+(?:[.,]\d+)?)\s*(л|литр\p{L}*)\b/u);
  if (literMatch) {
    const val = Number.parseFloat(literMatch[1].replace(',', '.'));
    if (Number.isFinite(val) && val > 0 && val <= 5) return Math.round(val * 1000);
  }
  const mlMatch = norm.match(/(\d{2,4})\s*(мл|миллилитр\p{L}*)/u);
  if (mlMatch) {
    const val = Number.parseInt(mlMatch[1], 10);
    if (Number.isFinite(val) && val > 0 && val <= 4000) return val;
  }
  if (/стакан\p{L}*\s+вод|вод\p{L}*\s+стакан/u.test(norm) || /добав\p{L}*\s+стакан/u.test(norm)) {
    return 250;
  }
  if (/(выпил|добав|запиш|закинь)\p{L}*\s+вод/u.test(norm)) {
    return 250;
  }
  return null;
}

function parseNavigationTarget(norm: string): { section: string; tab?: string; label: string } | null {
  if (/(едамер|сканер\s+еды|фото\s+еды)/.test(norm)) {
    return { section: 'health', tab: 'scanner', label: 'AI-Едамер' };
  }
  if (/(аудит\s+лица|лицо|сканер\s+лица|морфолог|cyber\s*oracle)/.test(norm)) {
    return { section: 'health', tab: 'face', label: 'Лицо и AI-Аудит' };
  }
  if (/(паспорт\s+тела|тело\s+и\s+метрик|метрики\s+тела)/.test(norm)) {
    return { section: 'health', tab: 'body', label: 'Тело и Метрики' };
  }
  if (/(тренировк|протокол\s+тренир)/.test(norm)) {
    return { section: 'health', tab: 'training', label: 'Техника и Тренировки' };
  }
  if (/(продукты\s+и\s+бжу|дневник\s+питан|здоровь)/.test(norm)) {
    return { section: 'health', tab: 'food', label: 'Здоровье и БЖУ' };
  }
  if (/(заметк|баз[уаы]\s+знан)/.test(norm)) {
    return { section: 'notes', label: 'Заметки' };
  }
  if (/(настройк|конфиг)/.test(norm)) {
    if (/(агент|голос|компаньон|памят|самообуч)/.test(norm)) {
      return { section: 'settings', tab: 'ai', label: 'Настройки → ИИ Агенты' };
    }
    if (/(звук|sfx)/.test(norm)) {
      return { section: 'settings', tab: 'audio', label: 'Настройки → Звуки' };
    }
    if (/(оформлен|тем[уа])/.test(norm)) {
      return { section: 'settings', tab: 'theme', label: 'Настройки → Оформление' };
    }
    return { section: 'settings', label: 'Настройки' };
  }
  if (/(мониторинг\s+дня|чекин\s+дня|мой\s+день)/.test(norm)) {
    return { section: 'daily', label: 'Мониторинг дня' };
  }
  if (/(учеб|учёб|урок|курс)/.test(norm)) {
    if (/linux|линукс/.test(norm)) return { section: 'study', tab: 'linux', label: 'Учёба → Linux' };
    if (/сет(и|ей)/.test(norm)) return { section: 'study', tab: 'networks', label: 'Учёба → Сети' };
    if (/devops|девопс/.test(norm)) return { section: 'study', tab: 'devops', label: 'Учёба → DevOps' };
    if (/кибер|безопасн|sec/.test(norm)) return { section: 'study', tab: 'cybersec', label: 'Учёба → Кибербезопасность' };
    if (/код|code|python/.test(norm)) return { section: 'study', tab: 'code', label: 'Учёба → Код' };
    if (/github|гитхаб/.test(norm)) return { section: 'study', tab: 'github', label: 'Учёба → GitHub' };
    return { section: 'study', tab: 'networks', label: 'Учёба' };
  }
  if (/(практик|симулятор|лаборатор)/.test(norm)) return { section: 'practice', label: 'Практикум' };
  if (/(профил|характеристик|уровень)/.test(norm)) return { section: 'profile', label: 'Профиль' };
  if (/(цел[иь]|график)/.test(norm)) return { section: 'goals', label: 'Цели' };
  if (/(собеседован|интервью)/.test(norm)) return { section: 'interview', label: 'Собеседование' };
  if (/(главн|обзор|домой)/.test(norm)) return { section: 'overview', label: 'Главная' };
  if (/(установк|роадмап)/.test(norm)) return { section: 'setup', label: 'Установка' };
  return null;
}

/**
 * Extracts exact verbatim dictated note content after triggers like:
 * - "Открой заметки и напиши туда: купить курицу и рис"
 * - "Запиши в заметки сегодня тренировка спины в 19:00"
 * - "Создай заметку список покупок: творог, гречка"
 */
function parseDictationNote(rawMessage: string): { openNotesToo: boolean; title: string; body: string } | null {
  const openRe = /(открой|перейди|зайди)\s+(в\s+)?(вкладку\s+|раздел\s+)?заметк\p{L}*/iu;
  const openNotesToo = openRe.test(rawMessage);

  const patterns = [
    /(?:напиш\p{L}*|запиш\p{L}*|добав\p{L}*|сохран\p{L}*|встав\p{L}*)\s+(?:в\s+заметк\p{L}*\s*)?(?:туда|в\s+не[её]|там|текст)?\s*[:\-—]?\s*(.+)$/iu,
    /создай\s+заметк\p{L}*\s*[:\-—]?\s*(.+)$/iu,
    /новая\s+заметка\s*[:\-—]?\s*(.+)$/iu,
    /заметка\s*[:\-—]\s*(.+)$/iu,
  ];

  for (const re of patterns) {
    const m = rawMessage.match(re);
    if (m && m[1]) {
      const candidate = m[1].trim();
      // Reject if user wrote only "туда" or didn't actually dictate text
      if (candidate.length < 3) continue;
      if (/^(поиск|найди|удали)/i.test(candidate)) continue;
      // Avoid hijacking "запиши в заметки" inside non-note phrases
      if (!/заметк/i.test(rawMessage)) continue;

      const colonSplit = candidate.split(/:\s+/);
      if (colonSplit.length >= 2 && colonSplit[0].length <= 45) {
        const title = formatDictationText(colonSplit[0]).replace(/\.$/, '');
        const body = formatDictationText(colonSplit.slice(1).join(': '));
        return { openNotesToo, title, body };
      }

      const body = formatDictationText(candidate);
      return { openNotesToo, title: makeNoteTitle(body), body };
    }
  }
  return null;
}

function tryInstantLocalExecution(
  rawMessage: string,
  norm: string,
  config: AgentConfig,
  healthState: HealthState,
): { reply: string; mood: AgentMood; actions: AgentAction[] } | null {
  const actions: AgentAction[] = [];
  const replyParts: string[] = [];

  // 1. Exact Dictation Mode (compound "открой заметки и напиши туда: ...")
  const dict = parseDictationNote(rawMessage);
  if (dict) {
    if (dict.openNotesToo) {
      actions.push({
        id: crypto.randomUUID(),
        type: 'navigate',
        category: 'navigation',
        title: 'Открыть Заметки',
        description: 'Переход в раздел Заметки / База знаний.',
        section: 'notes',
        status: 'pending',
      });
    }
    actions.push({
      id: crypto.randomUUID(),
      type: 'notes_action',
      category: 'write_notes',
      title: `Записать заметку: «${dict.title}»`,
      description: dict.body,
      noteOp: 'create',
      noteTitle: dict.title,
      noteBody: dict.body,
      status: 'pending',
    });
    return {
      reply: dict.openNotesToo
        ? `Открыл Заметки и подготовил точную запись: «${dict.body}»`
        : `Записал в заметки: «${dict.body}»`,
      mood: 'happy',
      actions,
    };
  }

  // Reject Tier 0 shortcut if the sentence is a question/complex analytical prompt
  if (isDeepAnalyticalQuery(norm) || (norm.includes('почему') || norm.includes('объясни') || norm.includes('составь'))) {
    return null;
  }

  // 2. Quick water status question (zero latency answer from live state)
  if (/сколько\s+вод\p{L}*.*(осталось|выпил|сегодня)/u.test(norm)) {
    const today = getTodayLog(healthState, todayIsoDate());
    const target = healthState.passport.waterTargetMl;
    const left = Math.max(0, target - today.waterMl);
    const doneL = (today.waterMl / 1000).toFixed(2);
    const targetL = (target / 1000).toFixed(1);
    const leftL = (left / 1000).toFixed(2);
    return {
      reply: left > 0
        ? `Сегодня выпито ${doneL} л из ${targetL} л. Осталось ещё ${leftL} л.`
        : `Норма выполнена! Выпито ${doneL} л из ${targetL} л.`,
      mood: left > 0 ? 'caring' : 'happy',
      actions: [],
    };
  }

  // 3. Quick daily summary ("сводка здоровья", "что я сегодня ел")
  if (/(сводк\p{L}*\s+здоровь|что\s+я\s+сегодня\s+ел|мои\s+бжу\s+сегодня)/u.test(norm)) {
    const today = getTodayLog(healthState, todayIsoDate());
    const macros = sumDailyMacros(today);
    const targets = computeDailyTargets(healthState.passport);
    return {
      reply: `Сегодня: ${macros.kcal} из ${targets.targetKcal} ккал, белок ${macros.protein}г, жиры ${macros.fat}г, углеводы ${macros.carbs}г. Вода: ${(today.waterMl / 1000).toFixed(2)} л.`,
      mood: 'happy',
      actions: [{
        id: crypto.randomUUID(),
        type: 'health_summary',
        category: 'read_data',
        title: 'Сводка здоровья за сегодня',
        description: 'Показать актуальные цифры воды, БЖУ и аудита лица.',
        status: 'pending',
      }],
    };
  }

  // 4. Water logging ("выпил 500 мл воды", "закинь поллитра", "добавь стакан воды")
  const hasWaterVerb = /(выпил|добав|запиш|закинь|плюс|\+)/.test(norm);
  if (hasWaterVerb && /(вод|мл|литр|поллитр|пол литр|стакан)/.test(norm)) {
    const ml = parseWaterMl(norm);
    if (ml) {
      actions.push({
        id: crypto.randomUUID(),
        type: 'log_water',
        category: 'write_health',
        title: `Добавить +${ml} мл воды`,
        description: `Записать ${ml} мл воды в дневник сегодня.`,
        amountMl: ml,
        status: 'pending',
      });
      replyParts.push(`записал +${ml} мл воды`);
    }
  }

  // 5. Theme / Dark mode / SFX commands
  if (/(постав|включ|переключ|сделай)\p{L}*\s+(т[её]мн|ночн)/u.test(norm)) {
    actions.push({
      id: crypto.randomUUID(),
      type: 'ui_action',
      category: 'change_settings',
      title: 'Включить тёмную тему',
      description: 'Переключить интерфейс NetGuard в тёмный режим.',
      uiOp: 'toggle_dark',
      darkMode: true,
      status: 'pending',
    });
    replyParts.push('включаю тёмную тему');
  } else if (/(постав|включ|переключ|сделай)\p{L}*\s+(светл|дневн)/u.test(norm)) {
    actions.push({
      id: crypto.randomUUID(),
      type: 'ui_action',
      category: 'change_settings',
      title: 'Включить светлую тему',
      description: 'Переключить интерфейс NetGuard в светлый режим.',
      uiOp: 'toggle_dark',
      darkMode: false,
      status: 'pending',
    });
    replyParts.push('включаю светлую тему');
  }

  if (/(выключ|убер|отключ)\p{L}*\s+(звук|sfx|эффект)/u.test(norm)) {
    actions.push({
      id: crypto.randomUUID(),
      type: 'ui_action',
      category: 'change_settings',
      title: 'Выключить звуковые эффекты (SFX)',
      description: 'Отключить звуки кликов и терминала (голос агента продолжит работать).',
      uiOp: 'toggle_sfx',
      sfxEnabled: false,
      status: 'pending',
    });
    replyParts.push('выключаю звуки SFX');
  } else if (/(включ)\p{L}*\s+(звук|sfx|эффект)/u.test(norm)) {
    actions.push({
      id: crypto.randomUUID(),
      type: 'ui_action',
      category: 'change_settings',
      title: 'Включить звуковые эффекты (SFX)',
      description: 'Включить звуки интерфейса и терминала.',
      uiOp: 'toggle_sfx',
      sfxEnabled: true,
      status: 'pending',
    });
    replyParts.push('включаю звуки SFX');
  }

  // 6. Navigation commands (can combine with water/UI above!)
  const hasNavVerb = /^(открой|перейди|покажи|зайди|сверни в|включи)\b/.test(norm)
    || /(открой|перейди\s+в)\s+/.test(norm);
  // Only handle short, crisp navigation commands locally
  if (hasNavVerb && norm.split(' ').length <= 10) {
    const target = parseNavigationTarget(norm);
    if (target) {
      actions.unshift({
        id: crypto.randomUUID(),
        type: 'navigate',
        category: 'navigation',
        title: `Открыть «${target.label}»`,
        description: `Переход в раздел ${target.label}.`,
        section: target.section,
        tab: target.tab,
        status: 'pending',
      });
      replyParts.unshift(`открываю ${target.label}`);
    }
  }

  if (actions.length === 0) return null;

  const user = config.userName ? `${config.userName}, ` : '';
  const joined = replyParts.join(' и ');
  const reply = `${user}${joined.charAt(0).toUpperCase() + joined.slice(1)}!`;
  return { reply, mood: 'happy', actions };
}

/**
 * Classifies any user prompt in < 5 ms into Tier 0 (local instant), Tier 1 (low), or Tier 2 (high).
 */
export function routeAgentRequest(
  rawMessage: string,
  config: AgentConfig,
  healthState: HealthState,
): RouteDecision {
  const norm = normalizePhrase(rawMessage);
  const speedMode: AgentSpeedMode = config.speedMode ?? 'auto';
  const contextModules = selectRelevantContextModules(rawMessage);

  // Step 1: ALWAYS check Learned Intent Cache (corrections & promoted Tier 0 shortcuts)
  const learned = matchLearnedShortcut(rawMessage);
  if (learned && learned.actions.length > 0) {
    const names = learned.actions.map((a) => a.title).join(', ');
    return {
      tier: 0,
      thinkingLevel: 'low',
      contextModules,
      reason: 'Выученное правило (Intent Cache)',
      instantReply: `Выполняю по запомненному правилу: ${names}.`,
      instantMood: 'happy',
      instantActions: learned.actions,
      fromLearnedShortcut: true,
    };
  }

  // Step 2: Try deterministic Tier 0 instant local executor
  const instant = tryInstantLocalExecution(rawMessage, norm, config, healthState);
  if (instant) {
    return {
      tier: 0,
      thinkingLevel: 'low',
      contextModules,
      reason: 'Мгновенная локальная команда',
      instantReply: instant.reply,
      instantMood: instant.mood,
      instantActions: instant.actions,
    };
  }

  // Step 3: Choose Tier 1 (fast) vs Tier 2 (deep analytical)
  if (speedMode === 'fast') {
    return {
      tier: 1,
      thinkingLevel: 'low',
      contextModules,
      reason: 'Режим «Всегда быстро»',
    };
  }

  if (speedMode === 'accurate' || isDeepAnalyticalQuery(norm)) {
    return {
      tier: 2,
      thinkingLevel: 'high',
      contextModules: ['body', 'nutrition', 'face', 'notes', 'settings'],
      reason: speedMode === 'accurate' ? 'Режим «Максимум точности»' : 'Глубокий расчёт / планирование',
    };
  }

  return {
    tier: 1,
    thinkingLevel: 'low',
    contextModules,
    reason: 'Быстрый ИИ-ответ',
  };
}
