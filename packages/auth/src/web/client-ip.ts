// The client address a limit is counted under (POLY-174 R3, seceng O6, form B): the one reading of x-forwarded-for that web's
// rate limiter and the sign-in service share, on node:net alone, so web holds no BetterAuth code. client-ip.test.ts pins it equal
// to BetterAuth's getIPFromHeader with ipv6Subnet 64. A header that is not exactly one address (Caddy writes one; a client's own
// leading value makes two) is `unresolved`.
import { isIP } from 'node:net';

export type Ipv6Subnet = 128 | 64 | 48 | 32;
export const UNRESOLVED = 'unresolved';

const hex = (n: number): string => n.toString(16).padStart(4, '0');

/** The eight 16-bit groups of an address node:net has accepted as IPv6; a dotted tail is two of them. */
function groupsOf(address: string): number[] {
  const side = (s: string): number[] =>
    s === ''
      ? []
      : s.split(':').flatMap((part) => {
          if (!part.includes('.')) return [Number.parseInt(part, 16)];
          const [a, b, c, d] = part.split('.').map(Number) as [number, number, number, number];
          return [(a << 8) | b, (c << 8) | d];
        });
  const [head, tail] = address.split('::') as [string, string?];
  const left = side(head);
  if (tail === undefined) return left;
  const right = side(tail);
  return [...left, ...new Array<number>(8 - left.length - right.length).fill(0), ...right];
}

/** One address in its counting form (IPv4 as it is, IPv4-mapped as IPv4, IPv6 by its subnet), or `unresolved`. */
export function clientAddressKey(forwardedFor: string | null, ipv6Subnet: Ipv6Subnet = 64): string {
  const entries = (forwardedFor ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const address = entries.length === 1 ? entries[0]! : '';
  // node:net admits a zone id (fe80::1%eth0); it is not an address a proxy writes.
  const family = address.includes('%') ? 0 : isIP(address);
  if (family === 4) return address;
  if (family !== 6) return UNRESOLVED;
  const groups = groupsOf(address);
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6]! >> 8, groups[6]! & 0xff, groups[7]! >> 8, groups[7]! & 0xff].join('.');
  }
  return groups.map((g, i) => hex(g & ((0xffff << (16 - Math.min(16, Math.max(0, ipv6Subnet - i * 16)))) & 0xffff))).join(':');
}
