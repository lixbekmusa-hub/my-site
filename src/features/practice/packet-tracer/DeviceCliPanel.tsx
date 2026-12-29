import { useEffect, useRef, useState } from 'react';
import { CornerDownLeft, Terminal } from 'lucide-react';
import { useSettings } from '../../../context/SettingsContext';
import { getAutocompleteCandidates, getDevicePrompt } from './cliEngine';
import type { RouterOsMode, SimDevice } from './types';

interface ConsoleEntry {
  prompt: string;
  command: string;
  output: string;
}

interface DeviceCliPanelProps {
  device: SimDevice | null;
  historyEntries: ConsoleEntry[];
  onRunCommand: (command: string) => void;
  onSwitchRouterOs: (deviceId: string, mode: RouterOsMode) => void;
}

export function DeviceCliPanel({
  device,
  historyEntries,
  onRunCommand,
  onSwitchRouterOs,
}: DeviceCliPanelProps) {
  const { playSound } = useSettings();
  const [input, setInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [tabHint, setTabHint] = useState<string>('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [historyEntries, device?.id]);

  if (!device) {
    return (
      <div className="rounded-2xl border border-warm-200 dark:border-white/[0.08] bg-[color:var(--ng-console)] p-6 text-xs text-warm-400">
        Кликните по любому устройству на схеме, чтобы открыть его консоль CLI.
      </div>
    );
  }

  const prompt = getDevicePrompt(device);
  const candidates = getAutocompleteCandidates(device);

  const submit = (cmd: string) => {
    const trimmed = cmd.trim();
    if (!trimmed) return;
    playSound('terminal');
    setCmdHistory((prev) => [trimmed, ...prev.slice(0, 49)]);
    setHistoryCursor(-1);
    setTabHint('');
    onRunCommand(trimmed);
    setInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      playSound('terminal');
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      submit(input);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdHistory.length === 0) return;
      const next = Math.min(cmdHistory.length - 1, historyCursor + 1);
      setHistoryCursor(next);
      setInput(cmdHistory[next] ?? '');
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyCursor <= 0) {
        setHistoryCursor(-1);
        setInput('');
        return;
      }
      const next = historyCursor - 1;
      setHistoryCursor(next);
      setInput(cmdHistory[next] ?? '');
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const q = input.toLowerCase();
      const matches = candidates.filter((c) => c.toLowerCase().startsWith(q));
      if (matches.length === 1) {
        setInput(matches[0]);
        setTabHint('');
      } else if (matches.length > 1) {
        setTabHint(matches.slice(0, 4).join('  |  '));
      }
    }
  };

  const quickCommands =
    device.kind === 'router' && device.routerOs === 'routeros'
      ? ['/ip address print', '/ip route print', '/ip firewall filter print', '/export']
      : device.kind === 'router'
        ? ['show ip int br', 'show ip route', 'show access-lists', 'show run']
        : device.kind === 'switch'
          ? ['show vlan brief', 'show mac address-table', 'show run']
          : ['ip a', 'arp -a', 'ping 10.20.30.50', 'curl http://10.20.30.50'];

  return (
    <div className="rounded-2xl border border-warm-200 dark:border-white/[0.08] bg-[color:var(--ng-console)] overflow-hidden flex flex-col h-full min-h-[370px] max-h-[500px] shadow-[0_14px_40px_-14px_color-mix(in_srgb,var(--ng-ink)_65%,transparent)]">
      {/* Console chrome */}
      <div className="px-4 py-2.5 bg-[color:var(--ng-console-raised)] border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 text-flame-400 shrink-0" />
          <span className="font-mono text-xs font-semibold text-warm-100 truncate">
            {device.name} · {device.kind.toUpperCase()} CLI
          </span>
        </div>

        {device.kind === 'router' && (
          <div className="inline-flex items-center p-0.5 rounded-lg bg-warm-900 border border-white/[0.08]">
            {(['ios', 'routeros'] as const).map((os) => (
              <button
                key={os}
                type="button"
                onClick={() => onSwitchRouterOs(device.id, os)}
                className={`px-2 py-0.5 text-[10.5px] font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                  (device.routerOs ?? 'ios') === os
                    ? 'bg-flame-500/20 text-flame-300'
                    : 'text-warm-400 hover:text-warm-200'
                }`}
              >
                {os === 'ios' ? 'Cisco IOS' : 'MikroTik'}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Output scrollback */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-3.5 space-y-2.5 font-mono text-[11.5px] leading-relaxed"
      >
        <div className="text-warm-500">
          Введите <span className="text-flame-400">help</span> для списка команд. Работают ↑/↓ (история) и Tab (дополнение).
        </div>
        {historyEntries.map((entry, idx) => (
          <div key={`${entry.command}-${idx}`} className="space-y-1">
            <div>
              <span className="text-emerald-400 mr-2">{entry.prompt}</span>
              <span className="text-warm-100">{entry.command}</span>
            </div>
            {entry.output && (
              <pre className="text-warm-300 whitespace-pre-wrap break-words pl-1">
                {entry.output}
              </pre>
            )}
          </div>
        ))}
      </div>

      {tabHint && (
        <div className="px-3.5 py-1.5 bg-flame-500/[0.08] border-t border-flame-500/20 font-mono text-[10.5px] text-flame-300 truncate">
          Tab: {tabHint}
        </div>
      )}

      {/* Quick chips */}
      <div className="px-3 py-2 border-t border-white/[0.06] bg-[color:var(--ng-console-raised)] flex flex-wrap gap-1.5 shrink-0">
        {quickCommands.map((qc) => (
          <button
            key={qc}
            type="button"
            onClick={() => submit(qc)}
            className="px-2 py-1 text-[10.5px] font-mono rounded-md border border-white/[0.09] bg-white/[0.03] text-warm-300 hover:border-flame-400/50 hover:text-flame-300 transition-colors cursor-pointer"
          >
            {qc}
          </button>
        ))}
      </div>

      {/* Input prompt */}
      <div className="px-3.5 py-2.5 border-t border-white/[0.08] bg-[color:var(--ng-console)] flex items-center gap-2 shrink-0">
        <span className="font-mono text-xs text-emerald-400 whitespace-nowrap shrink-0">
          {prompt}
        </span>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="введите команду…"
          spellCheck={false}
          autoComplete="off"
          className="flex-1 min-w-0 bg-transparent font-mono text-xs text-warm-100 placeholder:text-warm-600 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => submit(input)}
          aria-label="Выполнить команду"
          className="p-1.5 rounded-lg bg-flame-500/15 text-flame-300 hover:bg-flame-500/25 cursor-pointer shrink-0"
        >
          <CornerDownLeft className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
