import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  PORT_CATALOG,
  generateStandaloneHtmlReport,
  validatePrivateCidr,
  type SimulatedDevice,
  type SimulatedEvent,
} from '../utils/reportGenerator';
import { downloadTextFile } from '../utils/zipExporter';

const AVAILABLE_PORTS = [21, 22, 23, 53, 80, 443, 445, 3306, 3389, 5900, 8080];
const RISKY_SET = new Set([21, 23, 445, 3306, 3389, 5900]);

const INITIAL_DEVICES: SimulatedDevice[] = [
  {
    key: '50:FF:20:11:22:33',
    ip: '192.168.1.1',
    mac: '50:FF:20:11:22:33',
    vendor: 'Keenetic',
    hostname: 'router.lan',
    deviceType: 'router',
    isTrusted: true,
    isOnline: true,
    openPorts: [53, 80, 443],
  },
  {
    key: 'D8:3A:DD:41:02:18',
    ip: '192.168.1.12',
    mac: 'D8:3A:DD:41:02:18',
    vendor: 'Raspberry Pi Trading',
    hostname: 'netguard-pi.lan',
    deviceType: 'server',
    isTrusted: true,
    isOnline: true,
    openPorts: [22],
  },
  {
    key: 'A4:5E:60:77:B2:09',
    ip: '192.168.1.24',
    mac: 'A4:5E:60:77:B2:09',
    vendor: 'Apple',
    hostname: 'macbook-dev.lan',
    deviceType: 'laptop',
    isTrusted: true,
    isOnline: true,
    openPorts: [],
  },
  {
    key: '3C:D9:2B:90:14:55',
    ip: '192.168.1.40',
    mac: '3C:D9:2B:90:14:55',
    vendor: 'HP',
    hostname: 'office-printer.lan',
    deviceType: 'printer',
    isTrusted: true,
    isOnline: true,
    openPorts: [80, 445],
  },
];

function nowTimeLabel(): string {
  return new Date().toTimeString().slice(0, 8);
}

export function SimulatorSection() {
  const [subnetInput, setSubnetInput] = useState('192.168.1.0/24');
  const [selectedPorts, setSelectedPorts] = useState<number[]>([22, 23, 53, 80, 443, 445, 3389, 8080]);
  const [devices, setDevices] = useState<SimulatedDevice[]>(INITIAL_DEVICES);
  const [events, setEvents] = useState<SimulatedEvent[]>([
    {
      id: 'init-1',
      timestamp: nowTimeLabel(),
      type: 'scan_done',
      severity: 'info',
      message: 'Начальный снимок загружен: 4 устройства в 192.168.1.0/24.',
    },
  ]);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [guestAdded, setGuestAdded] = useState(false);
  const [telnetOpened, setTelnetOpened] = useState(false);

  const cidrStatus = useMemo(() => validatePrivateCidr(subnetInput), [subnetInput]);

  const telegramPreview = useMemo(() => {
    const important = events.filter((e) => e.severity === 'warning' || e.severity === 'critical');
    return important.slice(0, 4);
  }, [events]);

  const togglePort = (port: number) => {
    setSelectedPorts((prev) =>
      prev.includes(port) ? prev.filter((p) => p !== port) : [...prev, port].sort((a, b) => a - b)
    );
  };

  const pushEvent = (event: Omit<SimulatedEvent, 'id' | 'timestamp'>) => {
    setEvents((prev) => [
      {
        ...event,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: nowTimeLabel(),
      },
      ...prev,
    ].slice(0, 30));
  };

  const runSimulatedScan = () => {
    if (!cidrStatus.valid || scanning) return;
    setScanning(true);
    setScanProgress(15);

    window.setTimeout(() => setScanProgress(48), 220);
    window.setTimeout(() => setScanProgress(82), 480);
    window.setTimeout(() => {
      setScanProgress(100);
      setScanning(false);
      pushEvent({
        type: 'scan_done',
        severity: 'info',
        message: `Скан завершён (${subnetInput}): найдено ${devices.length} устройств, проверено ${selectedPorts.length} TCP-портов.`,
      });
    }, 760);
  };

  const handleAddUnknownDevice = () => {
    if (guestAdded) return;
    const guest: SimulatedDevice = {
      key: 'DA:A1:19:C3:4F:82',
      ip: '192.168.1.97',
      mac: 'DA:A1:19:C3:4F:82',
      vendor: 'Случайный MAC (приватный адрес)',
      hostname: '',
      deviceType: 'laptop',
      isTrusted: false,
      isOnline: true,
      openPorts: [8080],
    };
    setDevices((prev) => [...prev, guest]);
    setGuestAdded(true);
    pushEvent({
      type: 'new_device',
      severity: 'warning',
      message: `Новое недоверенное устройство: ${guest.ip} (${guest.mac}, ${guest.vendor})`,
    });
    if (selectedPorts.includes(8080)) {
      pushEvent({
        type: 'new_port',
        severity: 'warning',
        message: `Обнаружен новый открытый порт 8080/TCP на ${guest.ip}`,
      });
    }
  };

  const handleOpenTelnet = () => {
    if (telnetOpened) return;
    setDevices((prev) =>
      prev.map((d) =>
        d.key === '50:FF:20:11:22:33' && !d.openPorts.includes(23)
          ? { ...d, openPorts: [...d.openPorts, 23].sort((a, b) => a - b) }
          : d
      )
    );
    setTelnetOpened(true);
    pushEvent({
      type: 'new_port',
      severity: 'critical',
      message: 'Обнаружен новый открытый порт 23/TCP (Telnet) на 192.168.1.1 — высокий риск!',
    });
  };

  const handleToggleTrust = (key: string) => {
    setDevices((prev) =>
      prev.map((d) => {
        if (d.key !== key) return d;
        const nextTrusted = !d.isTrusted;
        pushEvent({
          type: 'trusted_change',
          severity: 'info',
          message: `${d.ip} (${d.mac}) помечено как ${nextTrusted ? 'доверенное' : 'недоверенное'}.`,
        });
        return { ...d, isTrusted: nextTrusted };
      })
    );
  };

  const handleReset = () => {
    setDevices(INITIAL_DEVICES);
    setGuestAdded(false);
    setTelnetOpened(false);
    setSubnetInput('192.168.1.0/24');
    setScanProgress(0);
    setEvents([
      {
        id: `reset-${Date.now()}`,
        timestamp: nowTimeLabel(),
        type: 'scan_done',
        severity: 'info',
        message: 'Симулятор сброшен к исходному состоянию офисной сети.',
      },
    ]);
  };

  const handleExportHtml = () => {
    const html = generateStandaloneHtmlReport(subnetInput, devices, events);
    downloadTextFile(html, 'netguard-demo-report.html', 'text/html;charset=utf-8');
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div>
          <p className="text-xs font-medium text-sky-800 dark:text-sky-400">
            Интерактивная песочница в браузере (учебная симуляция)
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-slate-900 dark:text-slate-100 text-balance">
            Симулятор работы NetGuard
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-[68ch]">
            Проверьте предохранитель частных подсетей, симулируйте появление неизвестного ноутбука или
            опасного порта 23 (Telnet) и скачайте настоящий HTML-отчёт с рекомендациями.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportHtml}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FileDown className="w-4 h-4" />
          <span>Скачать HTML-отчёт</span>
        </button>
      </div>

      {/* Two-zone educational sandbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Main Stage (8 cols) */}
        <div className="lg:col-span-8 space-y-6">
          {/* Subnet progress indicator while scanning */}
          {scanning && (
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                <span>Симуляция ping sweep → ARP-кэш → TCP connect_ex…</span>
                <span className="font-mono tabular-nums">{scanProgress}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-600 dark:bg-sky-400 transition-all duration-200"
                  style={{ width: `${scanProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Device Table */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Обнаруженные устройства ({devices.length})
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Доверенных: {devices.filter((d) => d.isTrusted).length} · Новых: {devices.filter((d) => !d.isTrusted).length}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="py-3 px-4">IP-адрес</th>
                    <th className="py-3 px-4">MAC и производитель</th>
                    <th className="py-3 px-4">Открытые порты</th>
                    <th className="py-3 px-4">Статус</th>
                    <th className="py-3 px-4 text-right">Действие</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {devices.map((dev) => {
                    const visiblePorts = dev.openPorts.filter((p) => selectedPorts.includes(p));
                    const hasRisk = visiblePorts.some((p) => RISKY_SET.has(p));
                    return (
                      <tr
                        key={dev.key}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <div className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                            {dev.ip}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {dev.hostname || 'без DNS-имени'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums">
                            {dev.mac}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {dev.vendor}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          {visiblePorts.length > 0 ? (
                            <div className="space-y-1">
                              <div className="font-mono text-xs text-slate-900 dark:text-slate-100 tabular-nums">
                                {visiblePorts.join(', ')}
                              </div>
                              {hasRisk && (
                                <div className="inline-flex items-center gap-1 text-xs font-medium text-red-700 dark:text-red-400">
                                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                  <span>Есть рисковый порт</span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-slate-500">закрыты</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          {dev.isTrusted ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              <span>Доверенное</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>Новое</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleToggleTrust(dev.key)}
                            className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            {dev.isTrusted ? 'Снять доверие' : 'Доверять'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* SQLite Event History Log */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Журнал событий (модель SQLite)
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Записей: {events.length}
              </span>
            </div>
            <ul className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[260px] overflow-y-auto">
              {events.map((ev) => {
                const levelText =
                  ev.severity === 'critical'
                    ? 'Критично'
                    : ev.severity === 'warning'
                      ? 'Внимание'
                      : 'Инфо';
                const levelColor =
                  ev.severity === 'critical'
                    ? 'text-red-700 dark:text-red-400'
                    : ev.severity === 'warning'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-500 dark:text-slate-400';
                return (
                  <li key={ev.id} className="px-5 py-3 text-sm flex flex-col sm:flex-row sm:items-baseline gap-2">
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {ev.timestamp}
                    </span>
                    <span className={`text-xs font-semibold shrink-0 ${levelColor}`}>
                      {levelText}
                    </span>
                    <span className="text-slate-700 dark:text-slate-300">{ev.message}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* Right Control & Concept Deck (4 cols) */}
        <div className="lg:col-span-4 space-y-5">
          {/* Subnet Guard Validator */}
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div>
              <label
                htmlFor="subnet-input"
                className="block font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Разрешённая подсеть (allowed_subnets)
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Попробуйте ввести публичный адрес, например <code className="font-mono">8.8.8.0/24</code>, чтобы увидеть работу защиты.
              </p>
            </div>

            <input
              id="subnet-input"
              type="text"
              value={subnetInput}
              onChange={(e) => setSubnetInput(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
              placeholder="192.168.1.0/24"
            />

            <div
              className={`flex items-start gap-2 text-xs leading-relaxed ${
                cidrStatus.valid
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {cidrStatus.valid ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{cidrStatus.message}</span>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={runSimulatedScan}
                disabled={!cidrStatus.valid || scanning}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{scanning ? 'Сканирую…' : 'Запустить скан'}</span>
              </button>
              <button
                type="button"
                onClick={handleReset}
                aria-label="Сбросить симулятор"
                className="inline-flex items-center justify-center px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Scenarios */}
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Учебные сценарии
            </h3>
            <button
              type="button"
              onClick={handleAddUnknownDevice}
              disabled={guestAdded}
              className="w-full inline-flex items-center justify-between px-3.5 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              <span>Подключить неизвестный ноутбук</span>
              <Plus className="w-4 h-4 shrink-0" />
            </button>
            <button
              type="button"
              onClick={handleOpenTelnet}
              disabled={telnetOpened}
              className="w-full inline-flex items-center justify-between px-3.5 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              <span>Открыть опасный порт 23 (Telnet)</span>
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            </button>
          </div>

          {/* Port Allowlist */}
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Список TCP-портов
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {selectedPorts.length} активн.
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {AVAILABLE_PORTS.map((port) => {
                const active = selectedPorts.includes(port);
                const info = PORT_CATALOG[port];
                return (
                  <button
                    key={port}
                    type="button"
                    title={`${info.service} — ${info.advice}`}
                    onClick={() => togglePort(port)}
                    className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer tabular-nums ${
                      active
                        ? 'bg-sky-700 text-white border-sky-700 dark:bg-sky-500 dark:text-slate-950 dark:border-sky-500'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-400 dark:bg-slate-950 dark:text-slate-400 dark:border-slate-800'
                    }`}
                  >
                    {port}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Telegram Alert Preview */}
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Предпросмотр уведомления Telegram
            </h3>
            {telegramPreview.length > 0 ? (
              <div className="p-3.5 rounded-lg bg-slate-100 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 space-y-1.5 leading-relaxed">
                <div className="font-semibold">NetGuard: обнаружены изменения в сети</div>
                {telegramPreview.map((ev) => (
                  <div key={ev.id}>
                    <strong>[{ev.severity === 'critical' ? 'ВЫСОКИЙ РИСК' : 'ВНИМАНИЕ'}]</strong>{' '}
                    {ev.message}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Важных изменений пока нет. Запустите один из учебных сценариев выше, чтобы увидеть формат алерта.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
