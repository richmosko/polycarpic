// POLY-133 R5, S2, S3 (security-review C1): the cookie string the browser writes, exactly, on http and on https.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeEntityHint } from './entity-hint';

const ID = '11111111-1111-4111-8111-111111111111';

function write(protocol: string): string[] {
  const written: string[] = [];
  vi.stubGlobal('document', { set cookie(v: string) { written.push(v); } });
  vi.stubGlobal('location', { protocol });
  writeEntityHint(ID);
  return written;
}

afterEach(() => vi.unstubAllGlobals());

describe('writeEntityHint', () => {
  it('on http writes the id with Path, SameSite=Lax and a year, and no Secure and no Domain  [red if: an attribute is added or lost]', () => {
    expect(write('http:')).toEqual([`poly-entity=${ID}; Path=/; SameSite=Lax; Max-Age=31536000`]);
  });
  it('on https adds Secure and nothing else  [red if: Secure is dropped]', () => {
    expect(write('https:')).toEqual([`poly-entity=${ID}; Path=/; SameSite=Lax; Max-Age=31536000; Secure`]);
  });
  it('never sets a Domain, HttpOnly or a lifetime over 400 days (S3)', () => {
    for (const p of ['http:', 'https:']) {
      const [c] = write(p);
      expect(c).not.toMatch(/domain/i);
      expect(c).not.toMatch(/httponly/i);
      expect(Number(/Max-Age=(\d+)/.exec(c!)![1])).toBeLessThanOrEqual(400 * 86400);
    }
  });
  it('writes one cookie, the id and nothing else (S2)', () => {
    const w = write('https:');
    expect(w).toHaveLength(1);
    expect(w[0]!.split(';')[0]).toBe(`poly-entity=${ID}`);
  });
});
