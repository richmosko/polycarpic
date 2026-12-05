// POLY-108e (ruling O5, qa §9.1 item 13): the cookie read and the string written. Titles end [red if: <mutation>].
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GROUP_COOKIE, parseGroupBy, writeGroupBy } from './group-by.ts';

function write(protocol: string, by: 'institution' | 'type'): string[] {
  const written: string[] = [];
  vi.stubGlobal('document', { set cookie(v: string) { written.push(v); } });
  vi.stubGlobal('location', { protocol });
  writeGroupBy(by);
  return written;
}
afterEach(() => vi.unstubAllGlobals());

describe('parseGroupBy', () => {
  it('reads type and institution  [red if: type is not recognised]', () => {
    expect(parseGroupBy('type')).toBe('type');
    expect(parseGroupBy('institution')).toBe('institution');
  });
  it('answers institution for anything else  [red if: an unknown value is passed through]', () => {
    for (const v of [undefined, null, '', 'x', 'Type', 'TYPE', 'type ', 'institution,type']) expect(parseGroupBy(v), String(v)).toBe('institution');
  });
});

describe('writeGroupBy', () => {
  it('on http writes Path, SameSite=Lax and a year, with no Secure and no Domain  [red if: an attribute is added or lost]', () => {
    expect(write('http:', 'type')).toEqual(['custodial:group=type; Path=/; SameSite=Lax; Max-Age=31536000']);
  });
  it('on https adds Secure and nothing else  [red if: Secure is dropped]', () => {
    expect(write('https:', 'institution')).toEqual(['custodial:group=institution; Path=/; SameSite=Lax; Max-Age=31536000; Secure']);
  });
  it('uses the ruled cookie name  [red if: the name drifts]', () => {
    expect(GROUP_COOKIE).toBe('custodial:group');
  });
});
