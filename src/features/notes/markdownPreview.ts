import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import javascript from 'highlight.js/lib/languages/javascript';
import python from 'highlight.js/lib/languages/python';
import typescript from 'highlight.js/lib/languages/typescript';
import json from 'highlight.js/lib/languages/json';
import yaml from 'highlight.js/lib/languages/yaml';
import { Marked, Renderer } from 'marked';
import { titleKey, wikiPattern } from './wikiLinks';

for (const [language, definition] of Object.entries({ bash, javascript, python, typescript, json, yaml })) {
  hljs.registerLanguage(language, definition);
}

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => escapes[character]);

export function renderNoteMarkdown(body: string, links: ReadonlyMap<string, string>) {
  let task = 0;
  const renderer = new Renderer();
  renderer.html = () => '';
  renderer.checkbox = ({ checked }) =>
    `<input type="checkbox" data-task="${task++}" aria-label="Отметка задачи"${checked ? ' checked' : ''}>`;
  renderer.code = ({ text, lang }) => {
    const language = lang?.trim().split(/\s+/, 1)[0];
    const content = language && hljs.getLanguage(language)
      ? hljs.highlight(text, { language, ignoreIllegals: true }).value
      : escapeHtml(text);
    return `<pre><code class="hljs">${content}</code></pre>\n`;
  };

  const parser = new Marked({ renderer, async: false, gfm: true });
  parser.use({
    extensions: [{
      name: 'wiki',
      level: 'inline',
      start: (input) => {
        const found = input.indexOf('[[');
        return found < 0 ? undefined : found;
      },
      tokenizer(input) {
        const match = wikiPattern.exec(input);
        if (!match) return;
        return { type: 'wiki', raw: match[0], name: match[1].trim() };
      },
      renderer(token) {
        const name = typeof token.name === 'string' ? token.name : '';
        const id = links.get(titleKey(name));
        const label = escapeHtml(name);
        if (!id) return `<span class="ng-unresolved-link">${label}</span>`;
        const encoded = encodeURIComponent(id);
        return `<a href="/notes/${escapeHtml(id)}" data-note-id="${encoded}">${label}</a>`;
      },
    }],
  });

  return DOMPurify.sanitize(parser.parse(body, { async: false }), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['form', 'button', 'img', 'video', 'audio', 'style'],
    FORBID_ATTR: ['style'],
  });
}
