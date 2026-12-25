export type DeviceKind = 'pc' | 'switch' | 'router' | 'server';
export type RouterOsMode = 'ios' | 'routeros';
export type PacketProtocol = 'ICMP' | 'ARP' | 'TCP-80';

export interface InterfaceState {
  name: string;
  mac: string;
  ip?: string;
  mask?: string;
  adminUp: boolean;
  mode?: 'access' | 'trunk';
  vlan?: number;
  natRole?: 'inside' | 'outside';
}

export interface StaticRoute {
  prefix: string; // e.g. "10.0.0.0/24" or "0.0.0.0/0"
  nextHop: string;
}

export interface AclRule {
  id: number;
  action: 'permit' | 'deny';
  protocol: 'any' | 'icmp' | 'tcp' | 'udp';
  src: string; // "any" or IP/prefix
  dst: string; // "any" or IP/prefix
  dstPort?: number;
}

export interface NatRule {
  chain: 'srcnat';
  outInterface: string;
  action: 'masquerade';
}

export interface MacEntry {
  mac: string;
  interfaceName: string;
  vlan: number;
}

export interface VlanEntry {
  id: number;
  name: string;
}

export interface SimDevice {
  id: string;
  name: string;
  kind: DeviceKind;
  x: number;
  y: number;
  routerOs?: RouterOsMode;
  gateway?: string;
  interfaces: InterfaceState[];
  routes: StaticRoute[];
  acls: AclRule[];
  natRules: NatRule[];
  vlans: VlanEntry[];
  macTable: MacEntry[];
  arpTable: Array<{ ip: string; mac: string; interfaceName: string }>;
  httpServerEnabled?: boolean;
  cliPromptMode?: 'user' | 'priv' | 'config' | 'config-if' | 'config-vlan';
  cliActiveIf?: string;
  cliActiveVlan?: number;
}

export interface SimLink {
  id: string;
  aDeviceId: string;
  aInterface: string;
  bDeviceId: string;
  bInterface: string;
}

export interface TopologyData {
  id: string;
  name: string;
  description: string;
  devices: SimDevice[];
  links: SimLink[];
}

export interface SimPacketEvent {
  hop: number;
  fromDeviceId: string;
  toDeviceId: string;
  fromLabel: string;
  toLabel: string;
  ingressIf?: string;
  egressIf?: string;
  protocol: PacketProtocol;
  srcMac: string;
  dstMac: string;
  srcIp: string;
  dstIp: string;
  ttl: number;
  natNote?: string;
  matchedRule?: string;
  status: 'ok' | 'drop';
  reason: string;
}

export interface SimulationResult {
  ok: boolean;
  protocol: PacketProtocol;
  events: SimPacketEvent[];
  summary: string;
}
