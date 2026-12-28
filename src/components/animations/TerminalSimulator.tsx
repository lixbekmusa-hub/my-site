import { useState, type ReactNode } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';

interface TerminalSimulatorProps {
  title: string;
  code: string;
  output?: string;
  description?: string;
  promptLabel?: string;
}

const TOKEN_REGEX =
  /(#[^\n]*)|("[^"\n]*"|'[^'\n]*')|(\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b)|(\s--?[a-zA-Z][\w-]*)/g;

function highlightCommandLine(line: string, lineIdx: number): ReactNode {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('#')) {
    return (
      <span key={lineIdx} className="text-warm-500 italic">
        {line}
      </span>
    );
  }

  const parts: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null = null;
  let tokenIdx = 0;
  let commandHighlighted = false;

  const pushPlain = (segment: string) => {
    if (!segment) return;
    if (!commandHighlighted) {
      const m = /^(\s*)([^\s]+)/.exec(segment);
      if (m) {
        commandHighlighted = true;
        if (m[1]) parts.push(<span key={`${lineIdx}-sp-${tokenIdx}`}>{m[1]}</span>);
        parts.push(
          <span key={`${lineIdx}-cmd-${tokenIdx}`} className="text-emerald-400 font-medium">
            {m[2]}
          </span>
        );
        const rest = segment.slice(m[0].length);
        if (rest) parts.push(<span key={`${lineIdx}-rt-${tokenIdx}`}>{rest}</span>);
        tokenIdx += 1;
        return;
      }
    }
    parts.push(
      <span key={`${lineIdx}-pl-${tokenIdx}`} className="text-warm-200">
        {segment}
      </span>
    );
    tokenIdx += 1;
  };

  TOKEN_REGEX.lastIndex = 0;
  while ((match = TOKEN_REGEX.exec(line)) !== null) {
    if (match.index > cursor) {
      pushPlain(line.slice(cursor, match.index));
    }

    const [full, comment, str, ip, flag] = match;
    if (comment) {
      parts.push(
        <span key={`${lineIdx}-cm-${tokenIdx}`} className="text-warm-500 italic">
          {comment}
        </span>
      );
    } else if (str) {
      parts.push(
        <span key={`${lineIdx}-st-${tokenIdx}`} className="text-flame-300">
          {str}
        </span>
      );
    } else if (ip) {
      parts.push(
        <span key={`${lineIdx}-ip-${tokenIdx}`} className="text-flame-300">
          {ip}
        </span>
      );
    } else if (flag) {
      parts.push(
        <span key={`${lineIdx}-fl-${tokenIdx}`} className="text-flame-300">
          {flag}
        </span>
      );
    } else {
      parts.push(<span key={`${lineIdx}-raw-${tokenIdx}`}>{full}</span>);
    }
    tokenIdx += 1;
    cursor = match.index + full.length;
  }

  if (cursor < line.length) {
    pushPlain(line.slice(cursor));
  }

  return (
    <span key={lineIdx} className="block">
      {parts.length > 0 ? parts : '\u00A0'}
    </span>
  );
}

export function TerminalSimulator({
  title,
  code,
  output,
  description,
  promptLabel = 'netguard@lab:~$',
}: TerminalSimulatorProps) {
  const [tab, setTab] = useState<'cmd' | 'output'>('cmd');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copied = copyStatus === 'copied';

  const lines = code.split('\n');
  const hasOutput = Boolean(output && output.trim().length > 0);

  const handleCopy = async () => {
    const textToCopy = tab === 'output' && hasOutput ? (output ?? '') : code;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopyStatus('copied');
      window.setTimeout(() => setCopyStatus((status) => status === 'copied' ? 'idle' : status), 1600);
    } catch {
      setCopyStatus('failed');
    }
  };

  return (
    <div className="rounded-2xl border border-warm-200 dark:border-white/[0.08] bg-[color:var(--ng-console)] overflow-hidden shadow-[0_14px_40px_-14px_color-mix(in_srgb,var(--ng-ink)_65%,transparent)]">
      <span role="status" className={copyStatus === 'failed' ? 'block px-4 py-2 text-xs text-warm-100' : 'sr-only'}>
        {copyStatus === 'failed' ? 'Не удалось скопировать. Выделите текст и скопируйте вручную.' : copied ? 'Скопировано в буфер обмена.' : ''}
      </span>
      {/* Window chrome */}
      <div className="px-4 py-2.5 bg-[color:var(--ng-console-raised)] border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-flame-400/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
          </div>
          <div className="flex items-center gap-1.5 min-w-0 text-xs font-medium text-warm-200">
            <Terminal className="w-3.5 h-3.5 text-flame-400 shrink-0" aria-hidden="true" />
            <span className="truncate">{title}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasOutput && (
            <div className="inline-flex items-center p-0.5 rounded-lg bg-warm-900/90 border border-white/[0.07]">
              <button
                type="button"
                onClick={() => setTab('cmd')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'cmd'
                    ? 'bg-flame-500/20 text-flame-300'
                    : 'text-warm-400 hover:text-warm-200'
                }`}
              >
                Команда
              </button>
              <button
                type="button"
                onClick={() => setTab('output')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'output'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-warm-400 hover:text-warm-200'
                }`}
              >
                Вывод
              </button>
            </div>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Скопировать содержимое терминала"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-white/[0.1] bg-white/[0.04] text-warm-200 hover:bg-white/[0.09] transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-warm-300" />
              )}
              <span>{copied ? 'Готово' : 'Копировать'}</span>
            </button>
            {copied && (
              <span
                role="status"
                className="animate-ng-fade-up pointer-events-none absolute -top-8 right-0 px-2 py-0.5 rounded-md bg-emerald-500 text-warm-950 font-mono text-[10px] font-semibold whitespace-nowrap shadow-lg"
              >
                Copied to clipboard!
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Terminal body */}
      <div className="p-4 sm:p-5 overflow-x-auto">
        {tab === 'cmd' ? (
          <div className="space-y-2">
            <div className="font-mono text-[11px] text-warm-500 select-none">
              {promptLabel}
            </div>
            <pre className="font-mono text-xs sm:text-[13px] leading-relaxed">
              <code>{lines.map((line, i) => highlightCommandLine(line, i))}</code>
            </pre>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="font-mono text-[11px] text-emerald-400/80 select-none">
              # Ожидаемый вывод
            </div>
            <pre className="font-mono text-xs sm:text-[13px] text-warm-300 leading-relaxed whitespace-pre-wrap">
              <code>{output}</code>
            </pre>
          </div>
        )}
      </div>

      {description && (
        <div className="px-4 sm:px-5 py-3 bg-[color:var(--ng-console-raised)] border-t border-white/[0.06] text-xs text-warm-400 leading-relaxed">
          {description}
        </div>
      )}
    </div>
  );
}
