// POLY-174 seceng, "O6, form (B)": the shared client address module is built on node:net alone, so web gains no @better-auth/*. It is
// pinned equal to the sign-in service's former resolver, getIPFromHeader with ipv6Subnet 64 (which this test may import: a test is not
// part of web's bundle). Titles end [red if: ...].
import { readFileSync } from 'node:fs';
import { getIPFromHeader } from '@better-auth/core/utils/ip';
import { describe, expect, it } from 'vitest';
import { clientAddressKey } from './web/client-ip.ts';

const former = (h: string | null): string => getIPFromHeader(h ?? '', { ipv6Subnet: 64 }) ?? 'unresolved';

const CORPUS: (string | null)[] = [
  '203.0.113.9', '10.0.0.1', '127.0.0.1', '0.0.0.0', '255.255.255.255',
  '2001:db8:aaaa:1::1', '2001:db8:aaaa:1:ffff:ffff:ffff:ffff', '2001:db8:aaaa:2::1', '2001:DB8:AAAA:1::1', '2001:0db8:0000:0000:0000:0000:0000:0001', '::1', '::', 'fe80::1', 'fe80::1%eth0',
  '::ffff:203.0.113.9', '::ffff:cb00:7109', '0:0:0:0:0:ffff:203.0.113.9', '64:ff9b::203.0.113.9',
  '198.18.0.1, 203.0.113.77', '203.0.113.77,198.18.0.1', 'garbage, 203.0.113.77', '203.0.113.77, ', ', 203.0.113.77', '203.0.113.77,,',
  '  203.0.113.9  ', '\t2001:db8::1\t', '   ',
  '', null,
  'garbage', 'unknown', '999.1.1.1', '01.2.3.4', '1.2.3', '1.2.3.4.5', '203.0.113.9:443', '[2001:db8::1]', '[2001:db8::1]:443', '2001:db8:::1', 'localhost',
];

describe('O6 (B): one client address, the same key as before', () => {
  it.each(CORPUS)('%j gives the former resolver\'s key [red if: the two disagree, so the two limits count different addresses]', (h) => {
    expect(clientAddressKey(h)).toBe(former(h));
  });

  it('two addresses in one /64 give one key, another /64 another, and two spoofed leading values the same key [red if: IPv6 is counted whole, or the leftmost value is read]', () => {
    expect(clientAddressKey('2001:db8:aaaa:1::1')).toBe(clientAddressKey('2001:db8:aaaa:1:2:3:4:5'));
    expect(clientAddressKey('2001:db8:aaaa:1::1')).not.toBe(clientAddressKey('2001:db8:aaaa:2::1'));
    expect(clientAddressKey('198.18.1.1, 203.0.113.77')).toBe(clientAddressKey('198.18.2.1, 203.0.113.77'));
    expect(clientAddressKey('203.0.113.1')).not.toBe(clientAddressKey('203.0.113.2'));
  });

  it('the module imports node: modules alone [red if: it reaches @better-auth/* or any other package]', () => {
    const src = readFileSync(new URL('./web/client-ip.ts', import.meta.url), 'utf8');
    const specifiers = [...src.matchAll(/(?:from\s+|import\(\s*|require\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm)].map((m) => m[1]!);
    expect(specifiers.filter((s) => !s.startsWith('node:'))).toEqual([]);
  });
});
