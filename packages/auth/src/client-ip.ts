// The client address a limit is counted under (POLY-174 R3, seceng O6): one reading of x-forwarded-for, shared by the sign-in
// service and web's rate limiter. IPv6 is counted by its /64. A header that is not exactly one address (Caddy writes one; a
// client's own leading values make two) resolves to nothing, so every such request shares one bucket.
import { getIPFromHeader } from '@better-auth/core/utils/ip';

export type Ipv6Subnet = 128 | 64 | 48 | 32;

export function clientAddressKey(forwardedFor: string | null, ipv6Subnet: Ipv6Subnet = 64): string {
  return getIPFromHeader(forwardedFor ?? '', { ipv6Subnet }) ?? 'unresolved';
}
