import type { NoteRecord } from './notesTypes';

export const wikiPattern = /^\[\[([^\[\]\r\n]+)\]\]/u;

export const titleKey = (title: string) => title.trim().normalize('NFC').toLocaleLowerCase('ru');

interface Token {
  kind: 'link' | 'tag' | 'task';
  start: number;
  end: number;
  value: string;
}

/** Collect editable markup ranges. Code examples and escaped delimiters are literal. */
export function scanNoteMarkup(body: string): Token[] {
  const tokens: Token[] = [];
  const lines = body.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let offset = 0;
  let fence: { character: string; length: number } | undefined;
  let inlineTicks = 0;
  let listOpen = false;
  for (const line of lines) {
    const start = offset;
    offset += line.length;
    const quote = /^(?: {0,3}>[ \t]?)+/.exec(line)?.[0] ?? '';
    const content = line.slice(quote.length);
    if (fence) {
      const close = /^[ \t]*(`{3,}|~{3,})[ \t\r\n]*$/.exec(content);
      if (close?.[1][0] === fence.character && close[1].length >= fence.length) fence = undefined;
      continue;
    }
    const indented = /^( {4}|\t)/.test(content);
    const bullet = /^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+/.test(content);
    if (bullet && !indented) listOpen = true;
    else if (content.trim() && /^\S/u.test(content)) listOpen = false;
    if (indented && !listOpen && !inlineTicks) continue;
    const open = /^[ \t]*(`{3,}(?!`)|~{3,}(?!~))[^\r\n]*/.exec(content);
    if (open && !inlineTicks) {
      fence = { character: open[1][0], length: open[1].length };
      continue;
    }
    const task = /^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+\[([ xX])\](?=\s|$)/.exec(content);
    if (task && !inlineTicks) {
      const marker = start + quote.length + task[0].lastIndexOf('[') + 1;
      tokens.push({ kind: 'task', start: marker, end: marker + 1, value: task[1] });
    }
    for (let index = 0; index < line.length; index += 1) {
      if (!inlineTicks && line[index] === '\\') {
        index += 1;
        continue;
      }
      if (line[index] === '`') {
        const count = /^`+/.exec(line.slice(index))?.[0].length ?? 1;
        if (count === inlineTicks) inlineTicks = 0;
        else if (!inlineTicks && body.indexOf('`'.repeat(count), start + index + count) >= 0) inlineTicks = count;
        index += count - 1;
        continue;
      }
      if (inlineTicks) continue;
      if (line[index] === '[') {
        const match = wikiPattern.exec(line.slice(index));
        if (match) {
          tokens.push({ kind: 'link', start: start + index, end: start + index + match[0].length, value: match[1].trim() });
          index += match[0].length - 1;
          continue;
        }
      }
      if (line[index] === '#' && (index === 0 || /[\s(«“]/u.test(line[index - 1]))) {
        const match = /^#([\p{L}\p{N}_][\p{L}\p{N}_-]*)/u.exec(line.slice(index));
        if (match) {
          tokens.push({ kind: 'tag', start: start + index, end: start + index + match[0].length, value: match[1] });
          index += match[0].length - 1;
        }
      }
    }
  }
  return tokens;
}

export function rewriteWikiLinks(body: string, replacements: ReadonlyMap<string, string>): string {
  let cursor = 0;
  let result = '';
  for (const token of scanNoteMarkup(body)) {
    if (token.kind !== 'link') continue;
    const title = replacements.get(titleKey(token.value));
    if (!title || title === token.value) continue;
    result += body.slice(cursor, token.start) + `[[${title}]]`;
    cursor = token.end;
  }
  return result + body.slice(cursor);
}

export function noteMarkup(body: string) {
  const unique = (values: string[]) => [...new Map(values.map((value) => [titleKey(value), value])).values()];
  const tokens = scanNoteMarkup(body);
  return {
    links: unique(tokens.filter(({ kind }) => kind === 'link').map(({ value }) => value)),
    tags: unique(tokens.filter(({ kind }) => kind === 'tag').map(({ value }) => value)),
  };
}

export function toggleTask(body: string, index: number): string {
  const token = scanNoteMarkup(body).filter(({ kind }) => kind === 'task')[index];
  if (!token) return body;
  return body.slice(0, token.start) + (token.value === ' ' ? 'x' : ' ') + body.slice(token.end);
}

export function validateTitle(value: string): string {
  const title = value.trim().normalize('NFC');
  if (!title || title.length > 120 || /[\[\]\n\r\u0000-\u001f]/u.test(title)) {
    throw new Error('Введите название длиной от 1 до 120 символов без квадратных скобок.');
  }
  return title;
}

export function uniqueNoteTitle(title: string, notes: readonly NoteRecord[], except?: string): string {
  const occupied = new Set(notes.filter((note) => !note.deleteToken && note.id !== except).map((note) => titleKey(note.title)));
  if (!occupied.has(titleKey(title))) return title;
  for (let number = 2; ; number += 1) {
    const suffix = ` (${number})`;
    const candidate = title.slice(0, 120 - suffix.length) + suffix;
    if (!occupied.has(titleKey(candidate))) return candidate;
  }
}
