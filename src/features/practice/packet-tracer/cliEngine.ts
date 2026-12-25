import {
  isValidIpv4,
  maskToPrefix,
  networkCidr,
  parseCidr,
  prefixToMask,
  simulatePacket,
} from './networkEngine';
import type {
  PacketProtocol,
  SimDevice,
  SimulationResult,
  TopologyData,
} from './types';

export interface CliResult {
  output: string;
  topology: TopologyData;
  simulation?: SimulationResult;
  clear?: boolean;
}

export function getDevicePrompt(device: SimDevice): string {
  if (device.kind === 'router' && device.routerOs === 'routeros') {
    return `[admin@${device.name}] >`;
  }
  if (device.kind === 'router' || device.kind === 'switch') {
    const mode = device.cliPromptMode ?? 'priv';
    if (mode === 'user') return `${device.name}>`;
    if (mode === 'config') return `${device.name}(config)#`;
    if (mode === 'config-if') return `${device.name}(config-if)#`;
    if (mode === 'config-vlan') return `${device.name}(config-vlan)#`;
    return `${device.name}#`;
  }
  return `${device.name.toLowerCase()}@host:~$`;
}

export function getAutocompleteCandidates(device: SimDevice): string[] {
  if (device.kind === 'router' && device.routerOs === 'routeros') {
    return [
      '/ip address print',
      '/ip address add address=192.168.10.1/24 interface=ether2',
      '/ip route print',
      '/ip route add dst-address=0.0.0.0/0 gateway=203.0.113.1',
      '/ip firewall filter print',
      '/ip firewall filter add chain=forward action=drop protocol=tcp dst-port=80 dst-address=198.51.100.10',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
      '/export',
      '/ping ',
      '/tool traceroute ',
      'help',
      'clear',
    ];
  }
  if (device.kind === 'switch') {
    return [
      'enable',
      'configure terminal',
      'interface Fa0/1',
      'interface Fa0/2',
      'interface Gi0/1',
      'switchport mode access',
      'switchport mode trunk',
      'switchport access vlan 10',
      'vlan 10',
      'name OFFICE',
      'no shutdown',
      'shutdown',
      'show vlan brief',
      'show mac address-table',
      'show ip interface brief',
      'show running-config',
      'exit',
      'end',
      'help',
      'clear',
    ];
  }
  if (device.kind === 'router') {
    return [
      'enable',
      'configure terminal',
      'interface Gi0/0',
      'interface Gi0/1',
      'ip address ',
      'ip route ',
      'ip nat inside',
      'ip nat outside',
      'access-list 101 deny tcp any any eq 80',
      'access-list 101 permit any any any',
      'no shutdown',
      'shutdown',
      'show ip interface brief',
      'show ip route',
      'show running-config',
      'show access-lists',
      'ping ',
      'traceroute ',
      'exit',
      'end',
      'help',
      'clear',
    ];
  }
  return [
    'ip a',
    'ipconfig',
    'set ip 192.168.10.20/24 gw 192.168.10.1',
    'arp -a',
    'ping ',
    'curl http://10.20.30.50',
    'help',
    'clear',
  ];
}

function formatSimulationLines(sim: SimulationResult, protocol: PacketProtocol): string {
  const lines: string[] = [];
  if (protocol === 'ICMP') {
    lines.push(sim.ok ? 'Reply from destination: bytes=32 TTL=63 time=2ms' : 'Request failed.');
  }
  for (const ev of sim.events) {
    const tag = ev.status === 'ok' ? 'OK  ' : 'DROP';
    lines.push(`[${tag}] Hop ${ev.hop}: ${ev.fromLabel} -> ${ev.toLabel} (${ev.reason})`);
    if (ev.natNote) lines.push(`       ${ev.natNote}`);
  }
  lines.push(sim.summary);
  return lines.join('\n');
}

function formatShowIpIntBrief(device: SimDevice): string {
  const header = 'Interface        IP-Address       OK?  Status';
  const rows = device.interfaces.map((i) => {
    const ip = i.ip ?? 'unassigned';
    const status = i.adminUp ? 'up / up' : 'admin down';
    return `${i.name.padEnd(16)} ${ip.padEnd(16)} YES  ${status}`;
  });
  return [header, ...rows].join('\n');
}

function formatShowIpRoute(device: SimDevice): string {
  const lines: string[] = ['Codes: C - connected, S - static'];
  for (const i of device.interfaces) {
    if (i.adminUp && i.ip && i.mask) {
      lines.push(`C    ${networkCidr(i.ip, i.mask).padEnd(20)} is directly connected, ${i.name}`);
    }
  }
  for (const r of device.routes) {
    lines.push(`S    ${r.prefix.padEnd(20)} [1/0] via ${r.nextHop}`);
  }
  if (lines.length === 1) lines.push('(таблица маршрутизации пуста)');
  return lines.join('\n');
}

function formatRunningConfig(device: SimDevice): string {
  const lines: string[] = [`hostname ${device.name}`, '!'];
  for (const v of device.vlans) {
    lines.push(`vlan ${v.id}`);
    lines.push(` name ${v.name}`);
  }
  if (device.vlans.length > 0) lines.push('!');
  for (const i of device.interfaces) {
    lines.push(`interface ${i.name}`);
    if (i.ip && i.mask) lines.push(` ip address ${i.ip} ${i.mask}`);
    if (i.mode) lines.push(` switchport mode ${i.mode}`);
    if (i.mode === 'access' && i.vlan) lines.push(` switchport access vlan ${i.vlan}`);
    if (i.natRole) lines.push(` ip nat ${i.natRole}`);
    lines.push(i.adminUp ? ' no shutdown' : ' shutdown');
    lines.push('!');
  }
  for (const r of device.routes) {
    const parsed = parseCidr(r.prefix);
    if (parsed) lines.push(`ip route ${parsed.ip} ${parsed.mask} ${r.nextHop}`);
  }
  for (const a of device.acls) {
    lines.push(
      `access-list ${a.id} ${a.action} ${a.protocol} ${a.src} ${a.dst}${a.dstPort ? ` eq ${a.dstPort}` : ''}`
    );
  }
  lines.push('end');
  return lines.join('\n');
}

export function executeDeviceCommand(
  inputTopology: TopologyData,
  deviceId: string,
  rawCommand: string
): CliResult {
  const topology: TopologyData = JSON.parse(JSON.stringify(inputTopology)) as TopologyData;
  const device = topology.devices.find((d) => d.id === deviceId);
  const cmd = rawCommand.trim();

  if (!device) {
    return { output: 'Устройство не выбрано.', topology };
  }
  if (!cmd) {
    return { output: '', topology };
  }
  if (cmd.toLowerCase() === 'clear' || cmd.toLowerCase() === 'cls') {
    return { output: '', topology, clear: true };
  }

  // --- Host (PC / Server) ---
  if (device.kind === 'pc' || device.kind === 'server') {
    const lower = cmd.toLowerCase();
    if (lower === 'help' || cmd === '?') {
      return {
        topology,
        output: [
          'Команды хоста:',
          '  ip a | ipconfig                     — показать IP, маску, MAC и шлюз',
          '  set ip <IP/CIDR> [gw <GW>]          — назначить IP и шлюз',
          '  arp -a                              — таблица ARP',
          '  ping <IP>                           — запустить ICMP-симуляцию по схеме',
          '  curl http://<IP>                    — проверить порт TCP/80',
          '  clear                               — очистить консоль',
        ].join('\n'),
      };
    }

    if (lower === 'ip a' || lower === 'ipconfig' || lower === 'ifconfig') {
      const i = device.interfaces[0];
      return {
        topology,
        output: [
          `${device.name} (${i?.name ?? 'eth0'})`,
          `  MAC:     ${i?.mac ?? 'n/a'}`,
          `  IPv4:    ${i?.ip ?? 'unassigned'}${i?.mask ? `/${maskToPrefix(i.mask)} (${i.mask})` : ''}`,
          `  Gateway: ${device.gateway ?? 'none'}`,
          `  Status:  ${i?.adminUp ? 'UP' : 'DOWN'}`,
          ...(device.kind === 'server'
            ? [`  HTTP:    ${device.httpServerEnabled !== false ? 'LISTENING :80' : 'STOPPED'}`]
            : []),
        ].join('\n'),
      };
    }

    if (lower === 'arp -a') {
      const rows = device.arpTable.map(
        (a) => `${a.ip.padEnd(16)} ${a.mac.padEnd(19)} ${a.interfaceName}`
      );
      return {
        topology,
        output: rows.length > 0 ? ['IP               MAC                 IFACE', ...rows].join('\n') : '(ARP-кэш пуст)',
      };
    }

    const setMatch = /^set\s+ip\s+(\S+)(?:\s+gw\s+(\S+))?$/i.exec(cmd);
    if (setMatch) {
      const parsed = parseCidr(setMatch[1]);
      if (!parsed || !device.interfaces[0]) {
        return { topology, output: 'Ошибка: укажите IP/CIDR, например: set ip 192.168.10.15/24 gw 192.168.10.1' };
      }
      device.interfaces[0].ip = parsed.ip;
      device.interfaces[0].mask = parsed.mask;
      if (setMatch[2] && isValidIpv4(setMatch[2])) {
        device.gateway = setMatch[2];
      }
      return {
        topology,
        output: `Назначено: ${parsed.ip}/${parsed.prefix}${device.gateway ? `, gateway ${device.gateway}` : ''}`,
      };
    }

    const pingMatch = /^ping\s+(\S+)$/i.exec(cmd);
    if (pingMatch) {
      const sim = simulatePacket(topology, device.id, pingMatch[1], 'ICMP');
      return { topology, simulation: sim, output: formatSimulationLines(sim, 'ICMP') };
    }

    const curlMatch = /^(?:curl|http)\s+(?:https?:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?/i.exec(cmd);
    if (curlMatch) {
      const sim = simulatePacket(topology, device.id, curlMatch[1], 'TCP-80');
      return { topology, simulation: sim, output: formatSimulationLines(sim, 'TCP-80') };
    }

    return { topology, output: `Неизвестная команда: "${cmd}". Введите help.` };
  }

  // --- RouterOS mode (MikroTik) ---
  if (device.kind === 'router' && device.routerOs === 'routeros') {
    const lower = cmd.toLowerCase();
    if (lower === 'help' || cmd === '?') {
      return {
        topology,
        output: [
          'Команды MikroTik RouterOS:',
          '  /ip address print',
          '  /ip address add address=192.168.88.1/24 interface=ether2',
          '  /ip route print',
          '  /ip route add dst-address=0.0.0.0/0 gateway=203.0.113.1',
          '  /ip firewall filter print',
          '  /ip firewall filter add chain=forward action=drop protocol=tcp dst-address=IP dst-port=80',
          '  /ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
          '  /export',
          '  /ping <IP>',
          '  /tool traceroute <IP>',
        ].join('\n'),
      };
    }

    if (lower === '/ip address print') {
      const lines = device.interfaces.map((i, idx) => {
        const cidr = i.ip && i.mask ? `${i.ip}/${maskToPrefix(i.mask)}` : 'unassigned';
        return `${idx} ${i.adminUp ? 'R' : 'X'} ${cidr.padEnd(20)} ${i.name}`;
      });
      return { topology, output: ['#   ADDRESS              INTERFACE', ...lines].join('\n') };
    }

    if (lower.startsWith('/ip address add')) {
      const addrM = /address=(\S+)/i.exec(cmd);
      const ifM = /interface=(\S+)/i.exec(cmd);
      const parsed = addrM ? parseCidr(addrM[1]) : null;
      const iface = ifM
        ? device.interfaces.find((x) => x.name.toLowerCase() === ifM[1].toLowerCase())
        : undefined;
      if (!parsed || !iface) {
        return { topology, output: 'bad command: укажите address=IP/CIDR и существующий interface=...' };
      }
      iface.ip = parsed.ip;
      iface.mask = parsed.mask;
      iface.adminUp = true;
      return { topology, output: `OK: ${parsed.ip}/${parsed.prefix} -> ${iface.name}` };
    }

    if (lower === '/ip route print') {
      return { topology, output: formatShowIpRoute(device) };
    }

    if (lower.startsWith('/ip route add')) {
      const dstM = /dst-address=(\S+)/i.exec(cmd);
      const gwM = /gateway=(\S+)/i.exec(cmd);
      if (!dstM || !gwM || !parseCidr(dstM[1]) || !isValidIpv4(gwM[1])) {
        return { topology, output: 'bad command: dst-address=CIDR gateway=IP' };
      }
      device.routes.push({ prefix: dstM[1], nextHop: gwM[1] });
      return { topology, output: `OK: маршрут ${dstM[1]} via ${gwM[1]} добавлен.` };
    }

    if (lower === '/ip firewall filter print') {
      if (device.acls.length === 0) return { topology, output: '(правил firewall нет)' };
      const lines = device.acls.map(
        (a) =>
          `${a.id} chain=forward action=${a.action === 'permit' ? 'accept' : 'drop'} protocol=${a.protocol} src=${a.src} dst=${a.dst}${a.dstPort ? ` dst-port=${a.dstPort}` : ''}`
      );
      return { topology, output: lines.join('\n') };
    }

    if (lower.startsWith('/ip firewall filter add')) {
      const actM = /action=(drop|accept)/i.exec(cmd);
      const protoM = /protocol=(icmp|tcp|udp|any)/i.exec(cmd);
      const dstM = /dst-address=(\S+)/i.exec(cmd);
      const portM = /dst-port=(\d+)/i.exec(cmd);
      const nextId = (device.acls[device.acls.length - 1]?.id ?? 100) + 1;
      device.acls.push({
        id: nextId,
        action: actM?.[1].toLowerCase() === 'accept' ? 'permit' : 'deny',
        protocol: (protoM?.[1].toLowerCase() as 'icmp' | 'tcp' | 'udp' | 'any') ?? 'any',
        src: 'any',
        dst: dstM?.[1] ?? 'any',
        dstPort: portM ? Number(portM[1]) : undefined,
      });
      return { topology, output: `OK: правило firewall #${nextId} добавлено.` };
    }

    if (lower.startsWith('/ip firewall nat add')) {
      const outM = /out-interface=(\S+)/i.exec(cmd);
      const iface = outM
        ? device.interfaces.find((x) => x.name.toLowerCase() === outM[1].toLowerCase())
        : undefined;
      if (!iface) {
        return { topology, output: 'bad command: укажите out-interface=ether1' };
      }
      device.natRules.push({ chain: 'srcnat', outInterface: iface.name, action: 'masquerade' });
      return { topology, output: `OK: masquerade NAT на ${iface.name} включён.` };
    }

    if (lower === '/export') {
      const lines = [
        `/system identity set name=${device.name}`,
        ...device.interfaces
          .filter((i) => i.ip && i.mask)
          .map((i) => `/ip address add address=${i.ip}/${maskToPrefix(i.mask!)} interface=${i.name}`),
        ...device.routes.map((r) => `/ip route add dst-address=${r.prefix} gateway=${r.nextHop}`),
        ...device.natRules.map(
          (n) => `/ip firewall nat add chain=srcnat out-interface=${n.outInterface} action=masquerade`
        ),
        ...device.acls.map(
          (a) =>
            `/ip firewall filter add chain=forward action=${a.action === 'permit' ? 'accept' : 'drop'} protocol=${a.protocol} dst-address=${a.dst}${a.dstPort ? ` dst-port=${a.dstPort}` : ''}`
        ),
      ];
      return { topology, output: lines.join('\n') };
    }

    const pingM = /^\/?(?:tool\s+)?(?:ping|traceroute)\s+(\S+)$/i.exec(cmd);
    if (pingM) {
      const sim = simulatePacket(topology, device.id, pingM[1], 'ICMP');
      return { topology, simulation: sim, output: formatSimulationLines(sim, 'ICMP') };
    }

    return { topology, output: `syntax error: "${cmd}". Введите help.` };
  }

  // --- Cisco IOS mode (Router & Switch) ---
  const lower = cmd.toLowerCase();
  const mode = device.cliPromptMode ?? 'priv';

  if (lower === 'help' || cmd === '?') {
    return {
      topology,
      output: [
        'Команды Cisco IOS:',
        '  enable | configure terminal | exit | end',
        '  interface <Gi0/0|Fa0/1>             — вход в настройку интерфейса',
        '  ip address <IP> <MASK>              — назначить IP на интерфейс',
        '  no shutdown | shutdown              — включить / выключить порт',
        '  ip route <NET> <MASK> <NEXT-HOP>    — статический маршрут',
        '  access-list <ID> permit|deny <proto> <src> <dst> [eq <port>]',
        '  vlan <ID> / name <NAME>             — создать VLAN на свитче',
        '  switchport mode access|trunk        — режим порта свитча',
        '  switchport access vlan <ID>         — VLAN access-порта',
        '  show ip interface brief | show ip route | show running-config',
        '  show vlan brief | show mac address-table | show access-lists',
        '  ping <IP> | traceroute <IP>',
      ].join('\n'),
    };
  }

  if (lower === 'enable' || lower === 'en') {
    device.cliPromptMode = 'priv';
    return { topology, output: '' };
  }
  if (lower === 'configure terminal' || lower === 'conf t') {
    device.cliPromptMode = 'config';
    return { topology, output: 'Enter configuration commands, one per line. End with end.' };
  }
  if (lower === 'end') {
    device.cliPromptMode = 'priv';
    device.cliActiveIf = undefined;
    device.cliActiveVlan = undefined;
    return { topology, output: '' };
  }
  if (lower === 'exit') {
    if (mode === 'config-if' || mode === 'config-vlan') {
      device.cliPromptMode = 'config';
      device.cliActiveIf = undefined;
      device.cliActiveVlan = undefined;
    } else if (mode === 'config') {
      device.cliPromptMode = 'priv';
    }
    return { topology, output: '' };
  }

  // Show commands (available in any mode for convenience)
  if (/^show\s+ip\s+int(?:erface)?\s+br(?:ief)?$/i.test(cmd)) {
    return { topology, output: formatShowIpIntBrief(device) };
  }
  if (/^show\s+ip\s+route$/i.test(cmd)) {
    return { topology, output: formatShowIpRoute(device) };
  }
  if (/^show\s+run(?:ning-config)?$/i.test(cmd)) {
    return { topology, output: formatRunningConfig(device) };
  }
  if (/^show\s+mac\s+address-table$/i.test(cmd)) {
    if (device.macTable.length === 0) return { topology, output: '(MAC-таблица пока пуста — отправьте ping)' };
    const lines = device.macTable.map(
      (m) => `${String(m.vlan).padEnd(5)} ${m.mac.padEnd(20)} DYNAMIC   ${m.interfaceName}`
    );
    return { topology, output: ['VLAN  MAC Address          Type      Port', ...lines].join('\n') };
  }
  if (/^show\s+vlan(?:\s+brief)?$/i.test(cmd)) {
    if (device.vlans.length === 0) return { topology, output: '(нет настроенных VLAN)' };
    const lines = device.vlans.map((v) => {
      const ports = device.interfaces
        .filter((i) => i.mode === 'access' && (i.vlan ?? 1) === v.id)
        .map((i) => i.name)
        .join(', ');
      return `${String(v.id).padEnd(5)} ${v.name.padEnd(14)} active   ${ports || '-'}`;
    });
    return { topology, output: ['VLAN  Name           Status   Ports', ...lines].join('\n') };
  }
  if (/^show\s+access-lists$/i.test(cmd)) {
    if (device.acls.length === 0) return { topology, output: '(ACL не настроены)' };
    return {
      topology,
      output: device.acls
        .map(
          (a) =>
            `ACL ${a.id}: ${a.action} ${a.protocol} ${a.src} ${a.dst}${a.dstPort ? ` eq ${a.dstPort}` : ''}`
        )
        .join('\n'),
    };
  }

  // Ping / Traceroute
  const pingM = /^(?:do\s+)?(?:ping|traceroute)\s+(\S+)$/i.exec(cmd);
  if (pingM) {
    const sim = simulatePacket(topology, device.id, pingM[1], 'ICMP');
    return { topology, simulation: sim, output: formatSimulationLines(sim, 'ICMP') };
  }

  // Interface selection
  const intM = /^int(?:erface)?\s+(\S+)$/i.exec(cmd);
  if (intM) {
    const iface = device.interfaces.find(
      (i) => i.name.toLowerCase() === intM[1].toLowerCase()
    );
    if (!iface) {
      return {
        topology,
        output: `Интерфейс ${intM[1]} не найден. Доступны: ${device.interfaces.map((i) => i.name).join(', ')}`,
      };
    }
    device.cliPromptMode = 'config-if';
    device.cliActiveIf = iface.name;
    return { topology, output: '' };
  }

  // VLAN creation
  const vlanM = /^vlan\s+(\d+)$/i.exec(cmd);
  if (vlanM) {
    const id = Number(vlanM[1]);
    if (!device.vlans.some((v) => v.id === id)) {
      device.vlans.push({ id, name: `VLAN${id}` });
    }
    device.cliPromptMode = 'config-vlan';
    device.cliActiveVlan = id;
    return { topology, output: '' };
  }
  const vlanNameM = /^name\s+(\S+)$/i.exec(cmd);
  if (vlanNameM && mode === 'config-vlan' && device.cliActiveVlan !== undefined) {
    const v = device.vlans.find((x) => x.id === device.cliActiveVlan);
    if (v) v.name = vlanNameM[1];
    return { topology, output: '' };
  }

  // Interface-level commands
  if (mode === 'config-if' && device.cliActiveIf) {
    const iface = device.interfaces.find((i) => i.name === device.cliActiveIf);
    if (iface) {
      const ipM = /^ip\s+address\s+(\S+)\s+(\S+)$/i.exec(cmd);
      if (ipM && isValidIpv4(ipM[1]) && isValidIpv4(ipM[2])) {
        iface.ip = ipM[1];
        iface.mask = ipM[2];
        return { topology, output: '' };
      }
      if (/^no\s+shut(?:down)?$/i.test(cmd)) {
        iface.adminUp = true;
        return { topology, output: `%LINK-3-UPDOWN: Interface ${iface.name}, changed state to up` };
      }
      if (/^shut(?:down)?$/i.test(cmd)) {
        iface.adminUp = false;
        return { topology, output: `%LINK-5-CHANGED: Interface ${iface.name}, administratively down` };
      }
      const swModeM = /^switchport\s+mode\s+(access|trunk)$/i.exec(cmd);
      if (swModeM) {
        iface.mode = swModeM[1].toLowerCase() as 'access' | 'trunk';
        return { topology, output: '' };
      }
      const swVlanM = /^switchport\s+access\s+vlan\s+(\d+)$/i.exec(cmd);
      if (swVlanM) {
        const vid = Number(swVlanM[1]);
        iface.mode = 'access';
        iface.vlan = vid;
        if (!device.vlans.some((v) => v.id === vid)) {
          device.vlans.push({ id: vid, name: `VLAN${vid}` });
        }
        return { topology, output: '' };
      }
      if (/^ip\s+nat\s+inside$/i.test(cmd)) {
        iface.natRole = 'inside';
        return { topology, output: '' };
      }
      if (/^ip\s+nat\s+outside$/i.test(cmd)) {
        iface.natRole = 'outside';
        if (!device.natRules.some((r) => r.outInterface === iface.name)) {
          device.natRules.push({ chain: 'srcnat', outInterface: iface.name, action: 'masquerade' });
        }
        return { topology, output: '' };
      }
    }
  }

  // Static route
  const routeM = /^ip\s+route\s+(\S+)\s+(\S+)\s+(\S+)$/i.exec(cmd);
  if (routeM && isValidIpv4(routeM[1]) && isValidIpv4(routeM[2]) && isValidIpv4(routeM[3])) {
    const prefix = `${routeM[1]}/${maskToPrefix(routeM[2])}`;
    device.routes.push({ prefix, nextHop: routeM[3] });
    return { topology, output: '' };
  }

  // ACL rule
  const aclM = /^access-list\s+(\d+)\s+(permit|deny)\s+(any|icmp|tcp|udp)\s+(\S+)\s+(\S+)(?:\s+eq\s+(\d+))?$/i.exec(cmd);
  if (aclM) {
    device.acls.push({
      id: Number(aclM[1]),
      action: aclM[2].toLowerCase() as 'permit' | 'deny',
      protocol: aclM[3].toLowerCase() as 'any' | 'icmp' | 'tcp' | 'udp',
      src: aclM[4],
      dst: aclM[5],
      dstPort: aclM[6] ? Number(aclM[6]) : undefined,
    });
    return { topology, output: '' };
  }

  // Fallback for prefix typo in ip address
  if (/^ip\s+address\s+(\d+\.\d+\.\d+\.\d+)\/(\d+)$/i.test(cmd) && mode === 'config-if' && device.cliActiveIf) {
    const m = /^ip\s+address\s+(\d+\.\d+\.\d+\.\d+)\/(\d+)$/i.exec(cmd)!;
    const iface = device.interfaces.find((i) => i.name === device.cliActiveIf);
    if (iface) {
      iface.ip = m[1];
      iface.mask = prefixToMask(Number(m[2]));
      return { topology, output: '' };
    }
  }

  return { topology, output: `% Invalid input detected: "${cmd}". Введите help.` };
}
