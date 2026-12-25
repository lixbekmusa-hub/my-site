import { useEffect, useRef, useState } from 'react';
import {
  Cable,
  Download,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Send,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
} from 'lucide-react';
import { executeDeviceCommand, getDevicePrompt } from './cliEngine';
import { DeviceCliPanel } from './DeviceCliPanel';
import { simulatePacket } from './networkEngine';
import { PacketTracerCanvas } from './PacketTracerCanvas';
import { clonePreset, TOPOLOGY_PRESETS } from './presets';
import type {
  DeviceKind,
  PacketProtocol,
  RouterOsMode,
  SimDevice,
  SimulationResult,
  TopologyData,
} from './types';
import { ObsidianPanel } from '../../../components/ui/ObsidianUI';

interface LogEntry {
  prompt: string;
  command: string;
  output: string;
}

function makeNewDevice(kind: DeviceKind, index: number): SimDevice {
  const macHex = String(index).padStart(2, '0');
  if (kind === 'router') {
    return {
      id: `r-${Date.now()}-${index}`,
      name: `R${index}`,
      kind: 'router',
      x: 380,
      y: 120 + (index % 3) * 70,
      routerOs: 'ios',
      cliPromptMode: 'priv',
      interfaces: [
        { name: 'Gi0/0', mac: `BB:00:00:00:01:${macHex}`, adminUp: true },
        { name: 'Gi0/1', mac: `BB:00:00:00:02:${macHex}`, adminUp: true },
        { name: 'Gi0/2', mac: `BB:00:00:00:03:${macHex}`, adminUp: true },
      ],
      routes: [],
      acls: [],
      natRules: [],
      vlans: [],
      macTable: [],
      arpTable: [],
    };
  }
  if (kind === 'switch') {
    return {
      id: `sw-${Date.now()}-${index}`,
      name: `SW${index}`,
      kind: 'switch',
      x: 260,
      y: 120 + (index % 3) * 70,
      cliPromptMode: 'priv',
      interfaces: [
        { name: 'Fa0/1', mac: `CC:00:00:00:01:${macHex}`, adminUp: true, mode: 'access', vlan: 1 },
        { name: 'Fa0/2', mac: `CC:00:00:00:02:${macHex}`, adminUp: true, mode: 'access', vlan: 1 },
        { name: 'Fa0/3', mac: `CC:00:00:00:03:${macHex}`, adminUp: true, mode: 'access', vlan: 1 },
        { name: 'Gi0/1', mac: `CC:00:00:00:24:${macHex}`, adminUp: true, mode: 'trunk', vlan: 1 },
      ],
      routes: [],
      acls: [],
      natRules: [],
      vlans: [{ id: 1, name: 'default' }],
      macTable: [],
      arpTable: [],
    };
  }
  if (kind === 'server') {
    return {
      id: `srv-${Date.now()}-${index}`,
      name: `SRV${index}`,
      kind: 'server',
      x: 560,
      y: 120 + (index % 3) * 70,
      httpServerEnabled: true,
      interfaces: [
        { name: 'eth0', mac: `DD:00:00:00:00:${macHex}`, adminUp: true, vlan: 1 },
      ],
      routes: [],
      acls: [],
      natRules: [],
      vlans: [],
      macTable: [],
      arpTable: [],
    };
  }
  return {
    id: `pc-${Date.now()}-${index}`,
    name: `PC${index}`,
    kind: 'pc',
    x: 120,
    y: 120 + (index % 3) * 70,
    interfaces: [
      { name: 'eth0', mac: `AA:00:00:00:00:${macHex}`, adminUp: true, vlan: 1 },
    ],
    routes: [],
    acls: [],
    natRules: [],
    vlans: [],
    macTable: [],
    arpTable: [],
  };
}

export function MiniPacketTracer() {
  const [topology, setTopology] = useState<TopologyData>(() => clonePreset('basic'));
  const [selectedId, setSelectedId] = useState<string | null>('pc1');
  const [linkMode, setLinkMode] = useState(false);
  const [pendingLinkId, setPendingLinkId] = useState<string | null>(null);
  const [consoleLogs, setConsoleLogs] = useState<Record<string, LogEntry[]>>({});

  // Packet sender & simulation playback
  const [srcId, setSrcId] = useState<string>('pc1');
  const [dstIp, setDstIp] = useState<string>('10.20.30.50');
  const [protocol, setProtocol] = useState<PacketProtocol>('ICMP');
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [hopIdx, setHopIdx] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedDevice = topology.devices.find((d) => d.id === selectedId) ?? null;

  useEffect(() => {
    if (!playing || !simResult || simResult.events.length <= 1) return;
    const id = window.setInterval(() => {
      setHopIdx((prev) => {
        if (prev + 1 >= simResult.events.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1300);
    return () => window.clearInterval(id);
  }, [playing, simResult]);

  const notify = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => setStatusNotice((cur) => (cur === msg ? '' : cur)), 3000);
  };

  const handleLoadPreset = (presetId: string) => {
    const next = clonePreset(presetId);
    setTopology(next);
    setConsoleLogs({});
    setSimResult(null);
    setHopIdx(0);
    setPlaying(false);
    setLinkMode(false);
    setPendingLinkId(null);

    const firstHost = next.devices.find((d) => d.kind === 'pc') ?? next.devices[0];
    const lastHost =
      next.devices.find((d) => d.kind === 'server') ?? next.devices[next.devices.length - 1];
    setSelectedId(firstHost?.id ?? null);
    setSrcId(firstHost?.id ?? '');
    setDstIp(lastHost?.interfaces.find((i) => i.ip)?.ip ?? '10.20.30.50');
    notify(`Загружен пресет: ${next.name}`);
  };

  const handleAddDevice = (kind: DeviceKind) => {
    const nextIndex = topology.devices.length + 1;
    const dev = makeNewDevice(kind, nextIndex);
    setTopology((prev) => ({ ...prev, devices: [...prev.devices, dev] }));
    setSelectedId(dev.id);
    notify(`Добавлено устройство ${dev.name}. Настройте IP в CLI или соедините кабелем.`);
  };

  const handleDeleteSelected = () => {
    if (!selectedId) return;
    setTopology((prev) => ({
      ...prev,
      devices: prev.devices.filter((d) => d.id !== selectedId),
      links: prev.links.filter(
        (l) => l.aDeviceId !== selectedId && l.bDeviceId !== selectedId
      ),
    }));
    setSelectedId(null);
  };

  const handleMoveDevice = (id: string, x: number, y: number) => {
    setTopology((prev) => ({
      ...prev,
      devices: prev.devices.map((d) => (d.id === id ? { ...d, x, y } : d)),
    }));
  };

  const getFreeInterface = (dev: SimDevice): string | null => {
    const used = new Set<string>();
    for (const l of topology.links) {
      if (l.aDeviceId === dev.id) used.add(l.aInterface);
      if (l.bDeviceId === dev.id) used.add(l.bInterface);
    }
    return dev.interfaces.find((i) => !used.has(i.name))?.name ?? null;
  };

  const handleSelectDevice = (id: string) => {
    setSelectedId(id);
    if (!linkMode) return;

    if (!pendingLinkId) {
      setPendingLinkId(id);
      return;
    }
    if (pendingLinkId === id) {
      setPendingLinkId(null);
      return;
    }
    const devA = topology.devices.find((d) => d.id === pendingLinkId);
    const devB = topology.devices.find((d) => d.id === id);
    if (!devA || !devB) {
      setPendingLinkId(null);
      return;
    }
    const ifA = getFreeInterface(devA);
    const ifB = getFreeInterface(devB);
    if (!ifA || !ifB) {
      notify('Нет свободных интерфейсов на одном из устройств.');
      setPendingLinkId(null);
      return;
    }
    setTopology((prev) => ({
      ...prev,
      links: [
        ...prev.links,
        {
          id: `link-${Date.now()}`,
          aDeviceId: devA.id,
          aInterface: ifA,
          bDeviceId: devB.id,
          bInterface: ifB,
        },
      ],
    }));
    notify(`Кабель: ${devA.name} (${ifA}) ↔ ${devB.name} (${ifB})`);
    setPendingLinkId(null);
  };

  const handleRemoveLink = (linkId: string) => {
    setTopology((prev) => ({
      ...prev,
      links: prev.links.filter((l) => l.id !== linkId),
    }));
    notify('Кабель удалён.');
  };

  const handleRunCliCommand = (command: string) => {
    if (!selectedDevice) return;
    const prompt = getDevicePrompt(selectedDevice);
    const res = executeDeviceCommand(topology, selectedDevice.id, command);
    setTopology(res.topology);

    if (res.clear) {
      setConsoleLogs((prev) => ({ ...prev, [selectedDevice.id]: [] }));
      return;
    }

    setConsoleLogs((prev) => ({
      ...prev,
      [selectedDevice.id]: [
        ...(prev[selectedDevice.id] ?? []),
        { prompt, command, output: res.output },
      ],
    }));

    if (res.simulation) {
      setSimResult(res.simulation);
      setHopIdx(0);
      setPlaying(res.simulation.events.length > 1);
    }
  };

  const handleSwitchRouterOs = (deviceId: string, mode: RouterOsMode) => {
    setTopology((prev) => ({
      ...prev,
      devices: prev.devices.map((d) =>
        d.id === deviceId ? { ...d, routerOs: mode } : d
      ),
    }));
  };

  const handleLaunchPacket = () => {
    const nextTopo: TopologyData = JSON.parse(JSON.stringify(topology)) as TopologyData;
    const res = simulatePacket(nextTopo, srcId, dstIp.trim(), protocol);
    setTopology(nextTopo);
    setSimResult(res);
    setHopIdx(0);
    setPlaying(res.events.length > 1);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(topology, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `netguard-topology-${topology.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as TopologyData;
        if (Array.isArray(parsed.devices) && Array.isArray(parsed.links)) {
          setTopology(parsed);
          setSelectedId(parsed.devices[0]?.id ?? null);
          setSimResult(null);
          notify(`Топология «${parsed.name ?? file.name}» загружена.`);
        } else {
          notify('Неверный формат JSON топологии.');
        }
      } catch {
        notify('Ошибка чтения JSON файла.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const activeEvent =
    simResult && simResult.events.length > 0
      ? simResult.events[Math.min(hopIdx, simResult.events.length - 1)]
      : null;

  return (
    <div className="space-y-5">
      {/* Presets & Topology Actions */}
      <ObsidianPanel padding="sm" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {TOPOLOGY_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleLoadPreset(p.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                  topology.id === p.id
                    ? 'bg-cyan-600 text-white border-cyan-600 dark:bg-cyan-400/15 dark:text-cyan-200 dark:border-cyan-400/45'
                    : 'border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 hover:border-cyan-500/40'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 hover:border-cyan-500/40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>JSON</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 hover:border-cyan-500/40 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Импорт</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleImportJson}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => handleLoadPreset(topology.id)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Сброс</span>
            </button>
          </div>
        </div>

        {/* Add nodes + link toggle */}
        <div className="pt-2.5 border-t border-slate-200/80 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { kind: 'pc', label: 'ПК' },
              { kind: 'switch', label: 'Свитч' },
              { kind: 'router', label: 'Роутер' },
              { kind: 'server', label: 'Сервер' },
            ] as const).map((item) => (
              <button
                key={item.kind}
                type="button"
                onClick={() => handleAddDevice(item.kind)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white/70 dark:bg-white/[0.04] text-slate-800 dark:text-slate-200 hover:border-cyan-500/45 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                <span>{item.label}</span>
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                setLinkMode((m) => !m);
                setPendingLinkId(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                linkMode
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 dark:border-white/[0.1] bg-white/70 dark:bg-white/[0.04] text-slate-800 dark:text-slate-200 hover:border-cyan-500/45'
              }`}
            >
              <Cable className="w-3.5 h-3.5" />
              <span>{linkMode ? 'Отменить кабель' : 'Соединить кабелем'}</span>
            </button>
          </div>

          <button
            type="button"
            disabled={!selectedId}
            onClick={handleDeleteSelected}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Удалить узел</span>
          </button>
        </div>

        {statusNotice && (
          <div className="text-xs text-cyan-700 dark:text-cyan-300 font-medium">
            {statusNotice}
          </div>
        )}
      </ObsidianPanel>

      {/* Main Split Workspace: Topology Canvas + Device CLI */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-7 space-y-4">
          <PacketTracerCanvas
            devices={topology.devices}
            links={topology.links}
            selectedDeviceId={selectedId}
            linkMode={linkMode}
            pendingLinkDeviceId={pendingLinkId}
            activeEvent={activeEvent}
            onSelectDevice={handleSelectDevice}
            onMoveDevice={handleMoveDevice}
            onClickLink={handleRemoveLink}
          />

          {/* Packet Simulation Launcher */}
          <ObsidianPanel padding="sm" className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Устройство-источник"
                value={srcId}
                onChange={(e) => setSrcId(e.target.value)}
                className="px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 dark:border-white/[0.1] bg-white dark:bg-slate-950/80 text-slate-900 dark:text-slate-100"
              >
                {topology.devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.interfaces.find((i) => i.ip)?.ip ?? 'no IP'})
                  </option>
                ))}
              </select>

              <span className="text-xs text-slate-400 font-mono">→</span>

              <input
                type="text"
                aria-label="IP назначения"
                value={dstIp}
                onChange={(e) => setDstIp(e.target.value)}
                placeholder="IP назначения"
                className="w-36 px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 dark:border-white/[0.1] bg-white dark:bg-slate-950/80 text-slate-900 dark:text-slate-100"
              />

              <select
                aria-label="Протокол"
                value={protocol}
                onChange={(e) => setProtocol(e.target.value as PacketProtocol)}
                className="px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 dark:border-white/[0.1] bg-white dark:bg-slate-950/80 text-slate-900 dark:text-slate-100"
              >
                <option value="ICMP">ICMP (ping)</option>
                <option value="ARP">ARP</option>
                <option value="TCP-80">TCP / 80 (HTTP)</option>
              </select>

              <button
                type="button"
                onClick={handleLaunchPacket}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-cyan-600 text-white hover:bg-cyan-500 dark:bg-cyan-400 dark:text-[#080B11] dark:hover:bg-cyan-300 cursor-pointer whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Отправить пакет</span>
              </button>
            </div>

            {simResult && (
              <div className="pt-2.5 border-t border-slate-200/80 dark:border-white/[0.06] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span
                    className={`font-semibold ${
                      simResult.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {simResult.summary}
                  </span>

                  {simResult.events.length > 0 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Предыдущий хоп"
                        onClick={() => {
                          setPlaying(false);
                          setHopIdx((h) => Math.max(0, h - 1));
                        }}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-white/[0.1] cursor-pointer"
                      >
                        <SkipBack className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={playing ? 'Пауза' : 'Воспроизвести'}
                        onClick={() => setPlaying((p) => !p)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-white/[0.1] cursor-pointer"
                      >
                        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        aria-label="Следующий хоп"
                        onClick={() => {
                          setPlaying(false);
                          setHopIdx((h) => Math.min(simResult.events.length - 1, h + 1));
                        }}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-white/[0.1] cursor-pointer"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {activeEvent && (
                  <div
                    className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                      activeEvent.status === 'drop'
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-950 dark:text-rose-100'
                        : 'border-cyan-500/35 bg-cyan-500/[0.07] text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <div className="font-mono text-[11px] flex flex-wrap gap-x-4 gap-y-1 opacity-90">
                      <span>Hop {activeEvent.hop}: {activeEvent.fromLabel} → {activeEvent.toLabel}</span>
                      <span>L2: {activeEvent.srcMac} → {activeEvent.dstMac}</span>
                      <span>L3: {activeEvent.srcIp} → {activeEvent.dstIp}</span>
                      <span>TTL: {activeEvent.ttl}</span>
                    </div>
                    {activeEvent.matchedRule && (
                      <div className="font-mono text-[11px] text-cyan-700 dark:text-cyan-300">
                        Правило / маршрут: {activeEvent.matchedRule}
                      </div>
                    )}
                    {activeEvent.natNote && (
                      <div className="font-mono text-[11px] text-violet-700 dark:text-violet-300">
                        {activeEvent.natNote}
                      </div>
                    )}
                    <div className="font-medium">{activeEvent.reason}</div>
                  </div>
                )}
              </div>
            )}
          </ObsidianPanel>
        </div>

        {/* Side CLI Console */}
        <div className="xl:col-span-5">
          <DeviceCliPanel
            device={selectedDevice}
            historyEntries={selectedId ? (consoleLogs[selectedId] ?? []) : []}
            onRunCommand={handleRunCliCommand}
            onSwitchRouterOs={handleSwitchRouterOs}
          />
        </div>
      </div>
    </div>
  );
}
