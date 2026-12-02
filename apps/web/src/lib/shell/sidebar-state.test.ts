// POLY-133 R5, S2, S3 (security-review C1): the cookie string the browser writes, exactly, on http and on https.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeSidebar } from './sidebar-state';

function write(protocol: string): string[] {
  const written: string[] = [];
  vi.stubGlobal('document', {
    documentElement: { dataset: {}, classList: { remove() {}, add() {}, toggle() {}, contains: () => false } },
    set cookie(v: string) { written.push(v); },
  });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('location', { protocol });
  writeSidebar(true);
  return written;
}

afterEach(() => vi.unstubAllGlobals());

describe('writeSidebar', () => {
  it('on http writes the value with Path, SameSite=Lax and a year, and no Secure and no Domain  [red if: an attribute is added or lost]', () => {
    expect(write('http:')).toEqual(['sidebar:state=false; Path=/; SameSite=Lax; Max-Age=31536000']);
  });
  it('on https adds Secure and nothing else  [red if: Secure is dropped]', () => {
    expect(write('https:')).toEqual(['sidebar:state=false; Path=/; SameSite=Lax; Max-Age=31536000; Secure']);
  });
  it('never sets a Domain, HttpOnly or a lifetime over 400 days (S3)  [red if: an attribute is added]', () => {
    for (const p of ['http:', 'https:']) {
      const [c] = write(p);
      expect(c).not.toMatch(/domain/i);
      expect(c).not.toMatch(/httponly/i);
      expect(Number(/Max-Age=(\d+)/.exec(c!)![1])).toBeLessThanOrEqual(400 * 86400);
    }
  });
});
