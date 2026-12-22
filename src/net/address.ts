/**
 * Which IP addresses the inspector may never connect to.
 *
 * The rule is an allow-by-exception list: everything that is not ordinary
 * public unicast space is refused. IPv6 forms that smuggle an IPv4 address
 * (mapped, compatible, NAT64, 6to4) are unpacked and judged as IPv4.
 */
import { isIP } from 'node:net';

const V4_BLOCKS: [string, number][] = [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link local, includes cloud metadata services
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved and broadcast
];

const v4ToInt = (ip: string) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);

const BLOCKS = V4_BLOCKS.map(([base, bits]) => {
  const size = 2 ** (32 - bits);
  const start = v4ToInt(base);
  return [start, start + size - 1] as const;
});

function v4Blocked(ip: string): boolean {
  const n = v4ToInt(ip);
  return BLOCKS.some(([from, to]) => n >= from && n <= to);
}

/** Expand any textual IPv6 address to eight 16-bit groups. */
export function expandV6(input: string): number[] | null {
  let ip = input.split('%')[0].toLowerCase();
  const dotted = ip.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    if (isIP(dotted[2]) !== 4) return null;
    const n = v4ToInt(dotted[2]);
    ip = `${dotted[1]}${Math.floor(n / 65536).toString(16)}:${(n % 65536).toString(16)}`;
  }
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const parse = (half: string) => (half ? half.split(':').map((g) => parseInt(g, 16)) : []);
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 0) return null;
  const groups = [...head, ...Array(Math.max(0, missing)).fill(0), ...tail];
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

const groupsToV4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

export function isBlockedAddress(ip: string): boolean {
  const family = isIP(ip.split('%')[0]);
  if (family === 4) return v4Blocked(ip);
  if (family !== 6) return true;
  const g = expandV6(ip);
  if (!g) return true;
  const leadingZeros = g.slice(0, 5).every((x) => x === 0);
  if (leadingZeros && (g[5] === 0xffff || g[5] === 0)) return v4Blocked(groupsToV4(g[6], g[7])) || g[5] === 0; // mapped; compatible, :: and ::1 always refused
  if (g[0] === 0x64 && g[1] === 0xff9b) return true; // NAT64
  if (g[0] === 0x2002) return true; // 6to4
  if (g[0] === 0x2001 && g[1] < 0x0200) return true; // Teredo and friends
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  return (g[0] & 0xe000) !== 0x2000; // only 2000::/3 is global unicast
}
