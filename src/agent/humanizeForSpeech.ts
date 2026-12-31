/**
 * Pure Russian speech humanizer & smart paragraph chunker for natural neural TTS.
 *
 * Goals:
 * - Remove markdown/URLs/tags and convert dry bullet lists into smooth spoken clauses.
 * - Restore the letter "ё" in common words that TTS engines often mispronounce with "е".
 * - Expand frequent health/nutrition numbers & units ("1500 мл" -> "полтора литра",
 *   "5.3/10" -> "пять и три из десяти", "ккал/день" -> "килокалорий в день").
 * - Group text into fast first clause (<=180 chars for snappy TTFA) followed by large
 *   semantic paragraphs (350-500 chars) so the neural voice keeps continuous intonation.
 */

const YO_REPLACEMENTS: Array<[RegExp, string]> = [
  [/(?<![а-яё])всё(?![а-яё])/gi, 'всё'],
  [/(?<![а-яё])все(?=\s+(?:ли|же|ещ[её]|время|равно|хорошо|отлично|в\s+порядке|норм|получится|будет|идет|идёт|работает|супер|классно|готово))/gi, 'всё'],
  [/(?<![а-яё])еще(?![а-яё])/gi, 'ещё'],
  [/(?<![а-яё])идет(?![а-яё])/gi, 'идёт'],
  [/(?<![а-яё])дает(?![а-яё])/gi, 'даёт'],
  [/(?<![а-яё])даем(?![а-яё])/gi, 'даём'],
  [/(?<![а-яё])пьет(?![а-яё])/gi, 'пьёт'],
  [/(?<![а-яё])пьешь(?![а-яё])/gi, 'пьёшь'],
  [/(?<![а-яё])живет(?![а-яё])/gi, 'живёт'],
  [/(?<![а-яё])ждет(?![а-яё])/gi, 'ждёт'],
  [/(?<![а-яё])зовет(?![а-яё])/gi, 'зовёт'],
  [/(?<![а-яё])поет(?![а-яё])/gi, 'поёт'],
  [/(?<![а-яё])берем(?![а-яё])/gi, 'берём'],
  [/(?<![а-яё])берешь(?![а-яё])/gi, 'берёшь'],
  [/(?<![а-яё])начнем(?![а-яё])/gi, 'начнём'],
  [/(?<![а-яё])начнешь(?![а-яё])/gi, 'начнёшь'],
  [/(?<![а-яё])перейдем(?![а-яё])/gi, 'перейдём'],
  [/(?<![а-яё])вернемся(?![а-яё])/gi, 'вернёмся'],
  [/(?<![а-яё])разберем(?![а-яё])/gi, 'разберём'],
  [/(?<![а-яё])соберем(?![а-яё])/gi, 'соберём'],
  [/(?<![а-яё])пройдем(?![а-яё])/gi, 'пройдём'],
  [/(?<![а-яё])найдешь(?![а-яё])/gi, 'найдёшь'],
  [/(?<![а-яё])придешь(?![а-яё])/gi, 'придёшь'],
  [/(?<![а-яё])учтем(?![а-яё])/gi, 'учтём'],
  [/(?<![а-яё])проснешься(?![а-яё])/gi, 'проснёшься'],
  [/(?<![а-яё])отечность(?![а-яё])/gi, 'отёчность'],
  [/(?<![а-яё])отечности(?![а-яё])/gi, 'отёчности'],
  [/(?<![а-яё])отек([ауеиов]?|ами|ах)?(?![а-яё])/gi, 'отёк$1'],
  [/(?<![а-яё])слез([ауеы]?)(?![а-яё])/gi, 'слёз$1'],
  [/(?<![а-яё])легк(ий|ая|ое|ие|ого|ому|им|ом|ой|ую|их|ими)(?![а-яё])/gi, 'лёгк$1'],
  [/(?<![а-яё])зелен(ый|ая|ое|ые|ого|ому|ым|ом|ой|ую|ых|ыми)(?![а-яё])/gi, 'зелён$1'],
  [/(?<![а-яё])тепл(ый|ая|ое|ые|ого|ому|ым|ом|ой|ую|ых|ыми|о)(?![а-яё])/gi, 'тёпл$1'],
  [/(?<![а-яё])прием([ауеом]?|ов|ам|ами|ах)?(?![а-яё])/gi, 'приём$1'],
  [/(?<![а-яё])расчет([ауеом]?|ов|ам|ами|ах|ы)?(?![а-яё])/gi, 'расчёт$1'],
  [/(?<![а-яё])подъем([ауеом]?|ов|ы)?(?![а-яё])/gi, 'подъём$1'],
  [/(?<![а-яё])объем([ауеом]?|ов|ы)?(?![а-яё])/gi, 'объём$1'],
  [/(?<![а-яё])четк(ий|ая|ое|ие|о|ого|ой)(?![а-яё])/gi, 'чётк$1'],
  [/(?<![а-яё])черн(ый|ая|ое|ые|ого|ой)(?![а-яё])/gi, 'чёрн$1'],
  [/(?<![а-яё])желт(ый|ая|ое|ые|ого|ой)(?![а-яё])/gi, 'жёлт$1'],
  [/(?<![а-яё])щек(и|а|у|ой|ам|ами|ах)?(?![а-яё])/gi, 'щёк$1'],
  [/(?<![а-яё])ребен(ок|ка|ку|ком|ке)(?![а-яё])/gi, 'ребён$1'],
  [/(?<![а-яё])ушел(?![а-яё])/gi, 'ушёл'],
  [/(?<![а-яё])пришел(?![а-яё])/gi, 'пришёл'],
  [/(?<![а-яё])нашел(?![а-яё])/gi, 'нашёл'],
  [/(?<![а-яё])мое(?![а-яё])/gi, 'моё'],
  [/(?<![а-яё])твое(?![а-яё])/gi, 'твоё'],
  [/(?<![а-яё])свое(?![а-яё])/gi, 'своё'],
  [/(?<![а-яё])вдвоем(?![а-яё])/gi, 'вдвоём'],
  [/(?<![а-яё])непросто(?![а-яё])/gi, 'непросто'],
  [/(?<![а-яё])ничего\s+себе(?![а-яё])/gi, 'ничего себе'],
  [/(?<![а-яё])ее(?=\s+(?:голос|тембр|состояние|цвет|форму|уровень|цель|норм|кожа|лицо))/gi, 'её'],
  [/(?<![а-яё])нее(?![а-яё])/gi, 'неё'],
];

const DECIMAL_WORDS = ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять'];

function preserveLeadingCase(original: string, replacement: string): string {
  if (!original || !replacement) return replacement;
  const first = original[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function restoreRussianYo(text: string): string {
  let out = text;
  for (const [re, rep] of YO_REPLACEMENTS) {
    out = out.replace(re, (match, ...args) => {
      // Substitute capture groups ($1, etc.) manually when preserving case
      let filled = rep;
      for (let i = 0; i < args.length - 2; i += 1) {
        const g = typeof args[i] === 'string' ? args[i] : '';
        filled = filled.replace(`$${i + 1}`, g);
      }
      return preserveLeadingCase(match, filled);
    });
  }
  return out;
}

function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.round(n)) % 100;
  const last = abs % 10;
  if (abs >= 11 && abs <= 19) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

function expandNumbersAndUnits(text: string): string {
  let out = text;

  // Strip dry editorial hints that sound robotic aloud
  out = out.replace(/\(\s*(?:см\.?\s*(?:ниже|выше|подробнее)|т\.?\s*е\.?|например\s*:?)\s*\)/gi, ' ');
  out = out.replace(/(?<![а-яё])см\.?\s*(?:ниже|выше|карточку|таблицу)(?![а-яё])/gi, ' ');

  // Friendly ratios like "5.3/10" -> "пять и три из десяти"
  out = out.replace(/(\d+)[.,](\d+)\s*\/\s*10(?![\d])/g, (_m, aStr: string, bStr: string) => {
    const a = Number(aStr);
    const b = Number(bStr);
    if (a <= 10 && b <= 9) {
      return `${DECIMAL_WORDS[a] ?? a} и ${DECIMAL_WORDS[b] ?? b} из десяти`;
    }
    return `${a} и ${b} из десяти`;
  });
  out = out.replace(/(\d+)\s*\/\s*10(?![\d])/g, (_m, aStr: string) => {
    const a = Number(aStr);
    return `${DECIMAL_WORDS[a] ?? a} из десяти`;
  });

  // Slash units
  out = out.replace(/ккал\s*\/\s*(?:день|сут\.?|сутки)(?![а-яё])/gi, 'килокалорий в день');
  out = out.replace(/г\s*\/\s*кг(?![а-яё])/gi, 'грамма на килограмм');
  out = out.replace(/мл\s*\/\s*(?:день|сут\.?|сутки)(?![а-яё])/gi, 'миллилитров в день');
  out = out.replace(/л\s*\/\s*(?:день|сут\.?|сутки)(?![а-яё])/gi, 'литра в день');
  out = out.replace(/(\d+)\s*[-–]\s*(\d+)\s*(мл|г|гр|кг|ккал|мин|сек|ч|л)(?![а-яё])/gi, '$1 — $2 $3');

  // Common water volumes -> super natural Russian phrasing
  out = out.replace(/(?<!\d)1\s?000\s*мл(?![а-яё])/gi, 'один литр');
  out = out.replace(/(?<!\d)1\s?500\s*мл(?![а-яё])/gi, 'полтора литра');
  out = out.replace(/(?<!\d)2\s?000\s*мл(?![а-яё])/gi, 'два литра');
  out = out.replace(/(?<!\d)2\s?500\s*мл(?![а-яё])/gi, 'два с половиной литра');
  out = out.replace(/(?<!\d)3\s?000\s*мл(?![а-яё])/gi, 'три литра');
  out = out.replace(/(?<!\d)500\s*мл(?![а-яё])/gi, 'пол-литра');

  // Remaining numbers + units (Cyrillic-safe lookahead)
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*мл(?![а-яё])/gi, (_m, num: string) => {
    const n = Number.parseFloat(num.replace(',', '.'));
    return `${num} ${pluralRu(n, 'миллилитр', 'миллилитра', 'миллилитров')}`;
  });
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*(?:гр|г)\b\.?(?![а-яё])/gi, (_m, num: string) => {
    const n = Number.parseFloat(num.replace(',', '.'));
    return `${num} ${pluralRu(n, 'грамм', 'грамма', 'граммов')}`;
  });
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*кг(?![а-яё])/gi, (_m, num: string) => {
    const n = Number.parseFloat(num.replace(',', '.'));
    return `${num} ${pluralRu(n, 'килограмм', 'килограмма', 'килограммов')}`;
  });
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*ккал(?![а-яё])/gi, (_m, num: string) => {
    const n = Number.parseFloat(num.replace(',', '.'));
    return `${num} ${pluralRu(n, 'килокалория', 'килокалории', 'килокалорий')}`;
  });
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*мин\.?(?![а-яё])/gi, (_m, num: string) => {
    const n = Number.parseFloat(num.replace(',', '.'));
    return `${num} ${pluralRu(n, 'минута', 'минуты', 'минут')}`;
  });
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*сек\.?(?![а-яё])/gi, (_m, num: string) => {
    const n = Number.parseFloat(num.replace(',', '.'));
    return `${num} ${pluralRu(n, 'секунда', 'секунды', 'секунд')}`;
  });
  out = out.replace(/(\d+)\s*%/g, '$1 процентов');

  // Common Russian abbreviations
  out = out.replace(/(?<![а-яё])Б\/Ж\/У(?![а-яё])/g, 'белки, жиры и углеводы');
  out = out.replace(/(?<![а-яё])БЖУ(?![а-яё])/g, 'белки, жиры и углеводы');
  out = out.replace(/(?<![а-яё])т\.?\s*д\./gi, 'и так далее');
  out = out.replace(/(?<![а-яё])т\.?\s*п\./gi, 'и тому подобное');
  out = out.replace(/(?<![а-яё])и\s*др\./gi, 'и другие');
  out = out.replace(/(?<![а-яё])в\s*т\.?\s*ч\./gi, 'в том числе');
  out = out.replace(/(?<![а-яё])ок\.(?=\s*\d)/gi, 'около');
  out = out.replace(/(?<![а-яё])ч\/з(?![а-яё])/gi, 'через');

  return out;
}

/**
 * Turn raw markdown/chat text into smooth, natural spoken Russian.
 */
export function humanizeForSpeech(raw: string): string {
  if (!raw) return '';
  let text = raw
    // Remove code blocks, links, URLs, HTML tags, interjection tags
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\[jp:\s*[^\]]*\]/gi, ' ')
    .replace(/\[\s*emotion\s*:\s*[^\]]*\]/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  // Convert list items into smooth spoken clauses with soft pause punctuation
  const lines = text.split(/\r?\n/);
  const normalizedLines: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const isList = /^(?:[-•*–—]|\d+[.)])\s+/.test(line);
    const cleaned = line
      .replace(/^(?:[-•*–—]|\d+[.)])\s+/, '')
      .replace(/[*_#~>|\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) continue;
    if (isList) {
      normalizedLines.push(/[.!?…:,;]$/.test(cleaned) ? cleaned : `${cleaned},`);
    } else {
      normalizedLines.push(cleaned);
    }
  }
  text = normalizedLines.join(' — ');

  // Clean stray list commas right before sentence-ending punctuation
  text = text.replace(/,\s*(?=—\s*|$)/g, '. ');
  text = text.replace(/([.!?…])\s*—\s*/g, '$1 ');

  // Strip editorial parentheticals FIRST, then soften remaining inline parentheses
  text = expandNumbersAndUnits(text);
  text = text.replace(/\(\s*([^()]{1,120})\s*\)/g, ', $1, ');
  text = restoreRussianYo(text);

  // Clean excessive punctuation and whitespace while preserving natural pauses ("…", "—")
  text = text
    .replace(/,\s*,+/g, ', ')
    .replace(/\s+,/g, ',')
    .replace(/,\s*\./g, '.')
    .replace(/\s+\./g, '.')
    .replace(/:\s*—\s*/g, ': ')
    .replace(/\.{2,}/g, '…')
    .replace(/—\s*—+/g, '—')
    .replace(/\s+/g, ' ')
    .trim();

  return text;
}

/**
 * Smart prosody-friendly chunking:
 * - Chunk 1: first sentence (or tight pair <= 180 chars) for fast time-to-first-audio (TTFA).
 * - Chunks 2..N: large semantic paragraphs (350-480 chars) so the neural voice maintains
 *   continuous intonation and natural breathing across multiple sentences.
 */
export function smartChunkForSpeech(
  text: string,
  firstMaxChars = 90,
  bodyMaxChars = 320,
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= firstMaxChars) return [clean];

  // Protect decimal points like "1.8" so they don't split a sentence
  const sentences = clean.split(/(?<=[.!?…])(?<!\d\.)\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  const pushLongSentence = (sentence: string, limit: number) => {
    const words = sentence.split(/\s+/);
    let part = '';
    for (const w of words) {
      if ((part + ' ' + w).trim().length > limit) {
        if (part) chunks.push(part);
        part = w;
      } else {
        part = (part + ' ' + w).trim();
      }
    }
    if (part) chunks.push(part);
  };

  for (const rawS of sentences) {
    const s = rawS.trim();
    if (!s) continue;
    const isBuildingFirst = chunks.length === 0;
    const limit = isBuildingFirst ? firstMaxChars : bodyMaxChars;

    if (!current) {
      if (s.length > limit) {
        // Keep the very first chunk snappy (60-90 chars) at a natural clause boundary when possible
        if (isBuildingFirst) {
          const commaCut = s.slice(0, limit + 1).search(/[,;:—–]\s+(?=[^,;:—–]*$)/);
          if (commaCut >= 24) {
            const firstPart = s.slice(0, commaCut + 1).trim();
            const rest = s.slice(commaCut + 1).trim();
            if (firstPart) chunks.push(firstPart);
            if (rest.length > bodyMaxChars) {
              pushLongSentence(rest, bodyMaxChars);
            } else if (rest) {
              current = rest;
            }
          } else {
            pushLongSentence(s, limit);
          }
        } else if (s.length > bodyMaxChars) {
          pushLongSentence(s, bodyMaxChars);
        } else {
          current = s;
        }
      } else {
        current = s;
      }
      continue;
    }

    if ((current + ' ' + s).length <= limit) {
      current += ` ${s}`;
    } else {
      chunks.push(current);
      current = '';
      if (s.length > bodyMaxChars) {
        pushLongSentence(s, bodyMaxChars);
      } else {
        current = s;
      }
    }
  }

  if (current) chunks.push(current);
  return chunks;
}
