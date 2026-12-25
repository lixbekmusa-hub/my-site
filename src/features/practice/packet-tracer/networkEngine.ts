import type {
  AclRule,
  InterfaceState,
  PacketProtocol,
  SimDevice,
  SimLink,
  SimPacketEvent,
  SimulationResult,
  TopologyData,
} from './types';

export function isValidIpv4(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim());
  if (!m) return false;
  return [m[1], m[2], m[3], m[4]].every((part) => {
    const n = Number(part);
    return n >= 0 && n <= 255;
  });
}

export function ipToInt(ip: string): number {
  const parts = ip.trim().split('.').map(Number);
  return (
    (((parts[0] ?? 0) << 24) >>> 0) +
    (((parts[1] ?? 0) << 16) >>> 0) +
    (((parts[2] ?? 0) << 8) >>> 0) +
    ((parts[3] ?? 0) >>> 0)
  ) >>> 0;
}

export function intToIp(val: number): string {
  return [
    (val >>> 24) & 255,
    (val >>> 16) & 255,
    (val >>> 8) & 255,
    val & 255,
  ].join('.');
}

export function prefixToMask(prefix: number): string {
  const p = Math.max(0, Math.min(32, prefix));
  if (p === 0) return '0.0.0.0';
  const maskInt = (0xffffffff << (32 - p)) >>> 0;
  return intToIp(maskInt);
}

export function maskToPrefix(mask: string): number {
  if (!isValidIpv4(mask)) return 24;
  const n = ipToInt(mask);
  let count = 0;
  for (let i = 31; i >= 0; i -= 1) {
    if ((n & (1 << i)) !== 0) count += 1;
    else break;
  }
  return count;
}

export function parseCidr(input: string): { ip: string; prefix: number; mask: string } | null {
  const [ipPart, prefPart] = input.trim().split('/');
  if (!ipPart || !isValidIpv4(ipPart)) return null;
  const prefix = prefPart !== undefined ? Number(prefPart) : 24;
  if (Number.isNaN(prefix) || prefix < 0 || prefix > 32) return null;
  return { ip: ipPart, prefix, mask: prefixToMask(prefix) };
}

export function networkInt(ip: string, mask: string): number {
  return (ipToInt(ip) & ipToInt(mask)) >>> 0;
}

export function networkCidr(ip: string, mask: string): string {
  return `${intToIp(networkInt(ip, mask))}/${maskToPrefix(mask)}`;
}

export function sameSubnet(ipA: string, mask: string, ipB: string): boolean {
  if (!isValidIpv4(ipA) || !isValidIpv4(mask) || !isValidIpv4(ipB)) return false;
  return networkInt(ipA, mask) === networkInt(ipB, mask);
}

export function ipMatchesTarget(ip: string, target: string): boolean {
  const t = target.trim().toLowerCase();
  if (t === 'any' || t === '0.0.0.0/0') return true;
  if (t.includes('/')) {
    const parsed = parseCidr(t);
    if (!parsed) return false;
    return sameSubnet(ip, parsed.mask, parsed.ip);
  }
  return ip === t;
}

export function getPrimaryIpInterface(device: SimDevice): InterfaceState | undefined {
  return device.interfaces.find((i) => Boolean(i.ip) && i.adminUp) ?? device.interfaces[0];
}

export function findDeviceByIp(
  devices: SimDevice[],
  ip: string
): { device: SimDevice; iface: InterfaceState } | null {
  for (const dev of devices) {
    for (const iface of dev.interfaces) {
      if (iface.ip === ip) return { device: dev, iface };
    }
  }
  return null;
}

export function getConnectedNeighbor(
  links: SimLink[],
  deviceId: string,
  ifaceName: string
): { neighborId: string; neighborIf: string } | null {
  for (const link of links) {
    if (link.aDeviceId === deviceId && link.aInterface === ifaceName) {
      return { neighborId: link.bDeviceId, neighborIf: link.bInterface };
    }
    if (link.bDeviceId === deviceId && link.bInterface === ifaceName) {
      return { neighborId: link.aDeviceId, neighborIf: link.aInterface };
    }
  }
  return null;
}

function checkAclRules(
  acls: AclRule[],
  protocol: PacketProtocol,
  srcIp: string,
  dstIp: string
): { allowed: boolean; ruleText?: string } {
  if (acls.length === 0) return { allowed: true };
  const protoLower = protocol === 'ICMP' ? 'icmp' : protocol === 'TCP-80' ? 'tcp' : 'any';
  const dstPort = protocol === 'TCP-80' ? 80 : undefined;

  for (const rule of acls) {
    const protoOk = rule.protocol === 'any' || rule.protocol === protoLower;
    const srcOk = ipMatchesTarget(srcIp, rule.src);
    const dstOk = ipMatchesTarget(dstIp, rule.dst);
    const portOk =
      rule.dstPort === undefined || (dstPort !== undefined && rule.dstPort === dstPort);

    if (protoOk && srcOk && dstOk && portOk) {
      const ruleText = `ACL #${rule.id} ${rule.action.toUpperCase()} ${rule.protocol} ${rule.src} → ${rule.dst}${rule.dstPort ? `:${rule.dstPort}` : ''}`;
      return { allowed: rule.action === 'permit', ruleText };
    }
  }
  return { allowed: true };
}

function matchRoute(
  router: SimDevice,
  dstIp: string
): { outIf: InterfaceState; label: string; nextHop?: string } | null {
  let bestPrefix = -1;
  let bestResult: { outIf: InterfaceState; label: string; nextHop?: string } | null = null;

  // Connected routes
  for (const iface of router.interfaces) {
    if (!iface.adminUp || !iface.ip || !iface.mask) continue;
    if (sameSubnet(iface.ip, iface.mask, dstIp)) {
      const pref = maskToPrefix(iface.mask);
      if (pref > bestPrefix) {
        bestPrefix = pref;
        bestResult = {
          outIf: iface,
          label: `C ${networkCidr(iface.ip, iface.mask)} → ${iface.name}`,
        };
      }
    }
  }

  // Static routes
  for (const route of router.routes) {
    const parsed = parseCidr(route.prefix);
    if (!parsed) continue;
    if (sameSubnet(parsed.ip, parsed.mask, dstIp) && parsed.prefix > bestPrefix) {
      const egress = router.interfaces.find(
        (i) => i.adminUp && i.ip && i.mask && sameSubnet(i.ip, i.mask, route.nextHop)
      );
      if (egress) {
        bestPrefix = parsed.prefix;
        bestResult = {
          outIf: egress,
          nextHop: route.nextHop,
          label: `S ${route.prefix} via ${route.nextHop} (${egress.name})`,
        };
      }
    }
  }

  return bestResult;
}

interface BfsStep {
  deviceId: string;
  viaIngressIf?: string;
  viaEgressIf?: string;
  prevDeviceId?: string;
  vlan: number;
}

function findPath(
  topology: TopologyData,
  srcId: string,
  dstId: string
): BfsStep[] | null {
  const queue: BfsStep[][] = [[{ deviceId: srcId, vlan: 1 }]];
  const visited = new Set<string>([srcId]);
  const devMap = new Map(topology.devices.map((d) => [d.id, d]));

  while (queue.length > 0) {
    const path = queue.shift()!;
    const current = path[path.length - 1];
    if (current.deviceId === dstId) return path;

    const dev = devMap.get(current.deviceId);
    if (!dev) continue;

    for (const iface of dev.interfaces) {
      if (!iface.adminUp) continue;
      const nb = getConnectedNeighbor(topology.links, dev.id, iface.name);
      if (!nb || visited.has(nb.neighborId)) continue;
      const nbDev = devMap.get(nb.neighborId);
      const nbIf = nbDev?.interfaces.find((i) => i.name === nb.neighborIf);
      if (!nbDev || !nbIf) continue;

      visited.add(nb.neighborId);
      queue.push([
        ...path,
        {
          deviceId: nb.neighborId,
          prevDeviceId: dev.id,
          viaEgressIf: iface.name,
          viaIngressIf: nbIf.name,
          vlan: iface.vlan ?? current.vlan,
        },
      ]);
    }
  }

  return null;
}

export function simulatePacket(
  topology: TopologyData,
  srcDeviceId: string,
  dstIp: string,
  protocol: PacketProtocol
): SimulationResult {
  const devMap = new Map(topology.devices.map((d) => [d.id, d]));
  const srcDev = devMap.get(srcDeviceId);

  if (!srcDev) {
    return {
      ok: false,
      protocol,
      events: [],
      summary: 'Устройство-источник не найдено.',
    };
  }

  const srcIf = getPrimaryIpInterface(srcDev);
  if (!srcIf || !srcIf.ip || !srcIf.mask) {
    return {
      ok: false,
      protocol,
      events: [
        {
          hop: 1,
          fromDeviceId: srcDev.id,
          toDeviceId: srcDev.id,
          fromLabel: srcDev.name,
          toLabel: srcDev.name,
          protocol,
          srcMac: srcIf?.mac ?? '00:00:00:00:00:00',
          dstMac: 'FF:FF:FF:FF:FF:FF',
          srcIp: '0.0.0.0',
          dstIp,
          ttl: 64,
          status: 'drop',
          reason: `На ${srcDev.name} не задан IP-адрес или интерфейс выключен (shutdown).`,
        },
      ],
      summary: `Сбой на ${srcDev.name}: нет активного IP-интерфейса.`,
    };
  }

  if (!isValidIpv4(dstIp)) {
    return {
      ok: false,
      protocol,
      events: [],
      summary: `Некорректный IP-адрес назначения: ${dstIp}`,
    };
  }

  const dstTarget = findDeviceByIp(topology.devices, dstIp);
  if (!dstTarget) {
    return {
      ok: false,
      protocol,
      events: [
        {
          hop: 1,
          fromDeviceId: srcDev.id,
          toDeviceId: srcDev.id,
          fromLabel: srcDev.name,
          toLabel: dstIp,
          protocol,
          srcMac: srcIf.mac,
          dstMac: 'FF:FF:FF:FF:FF:FF',
          srcIp: srcIf.ip,
          dstIp,
          ttl: 64,
          status: 'drop',
          reason: `Узел с IP ${dstIp} не найден в топологии (ARP/ICMP timeout).`,
        },
      ],
      summary: `Request timed out: адрес ${dstIp} отсутствует в схеме.`,
    };
  }

  const isLocal = sameSubnet(srcIf.ip, srcIf.mask, dstIp);
  if (!isLocal && srcDev.kind !== 'router' && !srcDev.gateway) {
    return {
      ok: false,
      protocol,
      events: [
        {
          hop: 1,
          fromDeviceId: srcDev.id,
          toDeviceId: srcDev.id,
          fromLabel: srcDev.name,
          toLabel: dstTarget.device.name,
          protocol,
          srcMac: srcIf.mac,
          dstMac: '00:00:00:00:00:00',
          srcIp: srcIf.ip,
          dstIp,
          ttl: 64,
          status: 'drop',
          reason: `${dstIp} в другой подсети, но на ${srcDev.name} не настроен шлюз по умолчанию (gateway).`,
        },
      ],
      summary: `Unreachable: на ${srcDev.name} не задан default gateway.`,
    };
  }

  const path = findPath(topology, srcDev.id, dstTarget.device.id);
  if (!path || path.length < 2) {
    return {
      ok: false,
      protocol,
      events: [
        {
          hop: 1,
          fromDeviceId: srcDev.id,
          toDeviceId: dstTarget.device.id,
          fromLabel: srcDev.name,
          toLabel: dstTarget.device.name,
          protocol,
          srcMac: srcIf.mac,
          dstMac: dstTarget.iface.mac,
          srcIp: srcIf.ip,
          dstIp,
          ttl: 64,
          status: 'drop',
          reason: `Нет физического маршрута (кабеля или включённого интерфейса) между ${srcDev.name} и ${dstTarget.device.name}.`,
        },
      ],
      summary: `Нет линка до ${dstTarget.device.name} (${dstIp}).`,
    };
  }

  const events: SimPacketEvent[] = [];
  let ttl = 64;
  let currentSrcIp = srcIf.ip;
  let currentSrcMac = srcIf.mac;
  let activeVlan = srcIf.vlan ?? 1;

  for (let i = 1; i < path.length; i += 1) {
    const prevStep = path[i - 1];
    const currStep = path[i];
    const fromDev = devMap.get(prevStep.deviceId)!;
    const toDev = devMap.get(currStep.deviceId)!;
    const outIf = fromDev.interfaces.find((x) => x.name === currStep.viaEgressIf);
    const inIf = toDev.interfaces.find((x) => x.name === currStep.viaIngressIf);

    if (!outIf || !outIf.adminUp) {
      events.push({
        hop: i,
        fromDeviceId: fromDev.id,
        toDeviceId: toDev.id,
        fromLabel: fromDev.name,
        toLabel: toDev.name,
        egressIf: currStep.viaEgressIf,
        ingressIf: currStep.viaIngressIf,
        protocol,
        srcMac: currentSrcMac,
        dstMac: inIf?.mac ?? 'FF:FF:FF:FF:FF:FF',
        srcIp: currentSrcIp,
        dstIp,
        ttl,
        status: 'drop',
        reason: `Исходящий интерфейс ${fromDev.name} ${currStep.viaEgressIf} выключен (administratively down).`,
      });
      return { ok: false, protocol, events, summary: `Пакет сброшен на ${fromDev.name}.` };
    }

    if (!inIf || !inIf.adminUp) {
      events.push({
        hop: i,
        fromDeviceId: fromDev.id,
        toDeviceId: toDev.id,
        fromLabel: fromDev.name,
        toLabel: toDev.name,
        egressIf: outIf.name,
        ingressIf: currStep.viaIngressIf,
        protocol,
        srcMac: currentSrcMac,
        dstMac: inIf?.mac ?? 'FF:FF:FF:FF:FF:FF',
        srcIp: currentSrcIp,
        dstIp,
        ttl,
        status: 'drop',
        reason: `Входящий интерфейс ${toDev.name} ${currStep.viaIngressIf} выключен (shutdown).`,
      });
      return { ok: false, protocol, events, summary: `Пакет сброшен на входе ${toDev.name}.` };
    }

    // Check VLAN isolation on switches
    if (toDev.kind === 'switch') {
      if (inIf.mode === 'access') {
        const portVlan = inIf.vlan ?? 1;
        if (fromDev.kind === 'switch' && outIf.mode === 'access' && (outIf.vlan ?? 1) !== portVlan) {
          events.push({
            hop: i,
            fromDeviceId: fromDev.id,
            toDeviceId: toDev.id,
            fromLabel: fromDev.name,
            toLabel: toDev.name,
            egressIf: outIf.name,
            ingressIf: inIf.name,
            protocol,
            srcMac: currentSrcMac,
            dstMac: inIf.mac,
            srcIp: currentSrcIp,
            dstIp,
            ttl,
            status: 'drop',
            reason: `Несовпадение VLAN между access-портами (${outIf.vlan ?? 1} ≠ ${portVlan}). Используйте Trunk.`,
          });
          return { ok: false, protocol, events, summary: `Блокировка VLAN на ${toDev.name}.` };
        }
        activeVlan = portVlan;
      }

      // Dynamic MAC learning note
      const hasMac = toDev.macTable.some((m) => m.mac === currentSrcMac && m.interfaceName === inIf.name);
      if (!hasMac) {
        toDev.macTable.push({ mac: currentSrcMac, interfaceName: inIf.name, vlan: activeVlan });
      }
    }

    // If passing from switch into access port of destination host, ensure VLAN matches
    if (fromDev.kind === 'switch' && outIf.mode === 'access' && toDev.kind !== 'switch') {
      const egressVlan = outIf.vlan ?? 1;
      if (activeVlan !== egressVlan) {
        events.push({
          hop: i,
          fromDeviceId: fromDev.id,
          toDeviceId: toDev.id,
          fromLabel: fromDev.name,
          toLabel: toDev.name,
          egressIf: outIf.name,
          ingressIf: inIf.name,
          protocol,
          srcMac: currentSrcMac,
          dstMac: inIf.mac,
          srcIp: currentSrcIp,
          dstIp,
          ttl,
          status: 'drop',
          reason: `VLAN mismatch: пакет из VLAN ${activeVlan} не может выйти в access-порт VLAN ${egressVlan} (${fromDev.name} ${outIf.name}).`,
        });
        return { ok: false, protocol, events, summary: `Изоляция VLAN на ${fromDev.name}.` };
      }
    }

    let matchedRule: string | undefined;
    let natNote: string | undefined;

    // Router L3 check: TTL, ACL, routing table, NAT
    if (toDev.kind === 'router' && toDev.id !== dstTarget.device.id) {
      const aclRes = checkAclRules(toDev.acls, protocol, currentSrcIp, dstIp);
      if (!aclRes.allowed) {
        events.push({
          hop: i,
          fromDeviceId: fromDev.id,
          toDeviceId: toDev.id,
          fromLabel: fromDev.name,
          toLabel: toDev.name,
          egressIf: outIf.name,
          ingressIf: inIf.name,
          protocol,
          srcMac: currentSrcMac,
          dstMac: inIf.mac,
          srcIp: currentSrcIp,
          dstIp,
          ttl,
          matchedRule: aclRes.ruleText,
          status: 'drop',
          reason: `Заблокировано правилом Firewall/ACL на ${toDev.name}: ${aclRes.ruleText}.`,
        });
        return { ok: false, protocol, events, summary: `DROP по ACL на ${toDev.name}.` };
      }
      matchedRule = aclRes.ruleText;

      const routeRes = matchRoute(toDev, dstIp);
      if (!routeRes) {
        events.push({
          hop: i,
          fromDeviceId: fromDev.id,
          toDeviceId: toDev.id,
          fromLabel: fromDev.name,
          toLabel: toDev.name,
          egressIf: outIf.name,
          ingressIf: inIf.name,
          protocol,
          srcMac: currentSrcMac,
          dstMac: inIf.mac,
          srcIp: currentSrcIp,
          dstIp,
          ttl,
          status: 'drop',
          reason: `В таблице маршрутизации ${toDev.name} нет маршрута до ${dstIp}. Добавьте ip route.`,
        });
        return { ok: false, protocol, events, summary: `No route to host ${dstIp} на ${toDev.name}.` };
      }

      matchedRule = matchedRule ? `${matchedRule} · ${routeRes.label}` : routeRes.label;
      ttl = Math.max(0, ttl - 1);

      // NAT masquerade check
      const natMatch = toDev.natRules.find(
        (n) => n.action === 'masquerade' && n.outInterface === routeRes.outIf.name
      );
      if (natMatch && routeRes.outIf.ip && currentSrcIp !== routeRes.outIf.ip) {
        natNote = `NAT src: ${currentSrcIp} → ${routeRes.outIf.ip} (${routeRes.outIf.name})`;
        currentSrcIp = routeRes.outIf.ip;
      }

      // ARP record
      const arpSeen = toDev.arpTable.some((a) => a.ip === srcIf.ip);
      if (!arpSeen) {
        toDev.arpTable.push({ ip: srcIf.ip, mac: srcIf.mac, interfaceName: inIf.name });
      }
    }

    const isRouterRewritingL2 = fromDev.kind === 'router';
    const hopSrcMac = isRouterRewritingL2 ? outIf.mac : currentSrcMac;
    if (isRouterRewritingL2) {
      currentSrcMac = outIf.mac;
    }

    const dstMacForHop = protocol === 'ARP' && i === 1 ? 'FF:FF:FF:FF:FF:FF' : inIf.mac;
    const isFinalHop = toDev.id === dstTarget.device.id;

    // Check HTTP service on final hop for TCP-80
    if (isFinalHop && protocol === 'TCP-80' && toDev.httpServerEnabled === false) {
      events.push({
        hop: i,
        fromDeviceId: fromDev.id,
        toDeviceId: toDev.id,
        fromLabel: fromDev.name,
        toLabel: toDev.name,
        egressIf: outIf.name,
        ingressIf: inIf.name,
        protocol,
        srcMac: hopSrcMac,
        dstMac: dstMacForHop,
        srcIp: currentSrcIp,
        dstIp,
        ttl,
        natNote,
        matchedRule,
        status: 'drop',
        reason: `Порт TCP/80 закрыт на ${toDev.name} (Connection refused).`,
      });
      return { ok: false, protocol, events, summary: `Порт 80 закрыт на ${toDev.name}.` };
    }

    events.push({
      hop: i,
      fromDeviceId: fromDev.id,
      toDeviceId: toDev.id,
      fromLabel: fromDev.name,
      toLabel: toDev.name,
      egressIf: outIf.name,
      ingressIf: inIf.name,
      protocol,
      srcMac: hopSrcMac,
      dstMac: dstMacForHop,
      srcIp: currentSrcIp,
      dstIp,
      ttl,
      natNote,
      matchedRule,
      status: 'ok',
      reason: isFinalHop
        ? protocol === 'TCP-80'
          ? `TCP/80 доставлен на ${toDev.name} — ответ 200 OK.`
          : protocol === 'ARP'
            ? `ARP Reply: ${dstIp} находится на MAC ${dstTarget.iface.mac}.`
            : `ICMP Echo Request доставлен на ${toDev.name} (${dstIp}) — Reply OK.`
        : toDev.kind === 'switch'
          ? `Свитч ${toDev.name} пересылает кадр на L2 (VLAN ${activeVlan}).`
          : `Роутер ${toDev.name} снял старый L2-кадр, проверил ACL/маршрут и снизил TTL → ${ttl}.`,
    });
  }

  return {
    ok: true,
    protocol,
    events,
    summary: `Успешно: ${protocol} ${srcDev.name} → ${dstTarget.device.name} (${dstIp}), ${events.length} хоп(а).`,
  };
}
