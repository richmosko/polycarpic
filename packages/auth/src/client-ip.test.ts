// POLY-174 R3 (seceng O6, form B): the shared client-address reading equals BetterAuth's on seceng's corpus. This test imports
// the library; the module under test may not. Titles end [red if: <mutation>].
import { getIPFromHeader } from '@better-auth/core/utils/ip';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clientAddressKey } from './web/client-ip.ts';

const theirs = (v: string | null): string => getIPFromHeader(v ?? '', { ipv6Subnet: 64 }) ?? 'unresolved';

const CORPUS: (string | null)[] = [
  // one IPv4
  '203.0.113.7', '10.0.0.1', '0.0.0.0', '255.255.255.255', '127.0.0.1',
  // one IPv6, two in one /64, another /64, spellings
  '2001:db8:1:2::1', '2001:db8:1:2:ffff:ffff:ffff:ffff', '2001:db8:1:3::1', '2001:DB8:1:2::A', '::1', '::', 'fe80::1',
  '2001:0db8:0001:0002:0003:0004:0005:0006', '1:2:3:4:5:6:7:8', '1::', 'ffff:ffff:ffff:ffff::',
  // IPv4-mapped, in each spelling, and a dotted tail that is not mapped
  '::ffff:192.0.2.1', '::FFFF:192.0.2.1', '0:0:0:0:0:ffff:192.0.2.1', '::ffff:c000:0201', '0000:0000:0000:0000:0000:ffff:c000:0201', '64:ff9b::192.0.2.1', '::192.0.2.1',
  // a multi-value header with a spoofed leading value
  '198.51.100.1, 10.0.0.9', '203.0.113.200,10.0.0.9', '2001:db8::1, 10.0.0.9', 'garbage, 10.0.0.9', '10.0.0.9, 10.0.0.9',
  // whitespace and stray commas
  '  203.0.113.7  ', '\t203.0.113.7', '203.0.113.7,', ', 203.0.113.7', '203.0.113.7 , ', ' 2001:db8:1:2::1 ',
  // empty
  null, '', '   ', ',', ' , ',
  // garbage
  'garbage', 'unknown', '999.1.1.1', '1.2.3', '1.2.3.4.5', '01.2.3.4', '127.000.000.001', '1.2.3.4:80', '[2001:db8::1]', '[2001:db8::1]:443',
  'fe80::1%eth0', '2001:db8::1/64', '10.0.0.1/8', '2001:db8:::1', ':1', '1:', 'g::1', '1:2:3:4:5:6:7:8:9', '::ffff:999.0.2.1', '203.0.113.7;x',
];

describe('clientAddressKey', () => {
  it.each(CORPUS)('agrees with getIPFromHeader (ipv6Subnet 64) on %j  [red if: the two ever disagree]', (v) => {
    expect(clientAddressKey(v)).toBe(theirs(v));
  });

  it('the corpus holds both outcomes, and two addresses of one /64 give one key  [red if: every case is unresolved, or the /64 is not applied]', () => {
    expect(CORPUS.filter((v) => theirs(v) === 'unresolved').length).toBeGreaterThan(10);
    expect(CORPUS.filter((v) => theirs(v) !== 'unresolved').length).toBeGreaterThan(20);
    expect(clientAddressKey('2001:db8:1:2::1')).toBe(clientAddressKey('2001:db8:1:2:ffff:ffff:ffff:ffff'));
    expect(clientAddressKey('2001:db8:1:2::1')).not.toBe(clientAddressKey('2001:db8:1:3::1'));
  });

  it('a spoofed leading value is never the key  [red if: the leftmost value is read]', () => {
    expect(clientAddressKey('198.51.100.1, 10.0.0.9')).toBe('unresolved');
    expect(clientAddressKey('10.0.0.9')).toBe('10.0.0.9');
  });

  it('imports node:net and nothing else  [red if: web is given BetterAuth code again]', () => {
    const src = readFileSync(new URL('./web/client-ip.ts', import.meta.url), 'utf8');
    expect([...src.matchAll(/^import .*? from '([^']+)';$/gm)].map((m) => m[1])).toEqual(['node:net']);
  });
});
