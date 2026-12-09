// POLY-185 item 4: a provider-only owner who picks "Sign in again" on Settings › Export comes back to Settings › Export. One more key, `export`,
// on the same closed list: the page only (no entity, no path, no action is stored), a fixed path written in returnPath, read once and cleared on read.
// The other keys' tests (reauth-return.test.ts, reauth-return-send.test.ts) hold the closed list. Titles end [red if: <mutation>].
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RETURN_ITEM, claimReturn, holdReturn, rememberReturn, returnPath, returnWaiting, takeReturn, type PendingReturn } from './reauth-return';

const ME = 'user-1';
const NOW = 1_800_000_000_000;
const ID = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const store = (raw?: string) => {
  const m = new Map<string, string>(raw === undefined ? [] : [[RETURN_ITEM, raw]]);
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const item = (over: Record<string, unknown> = {}) => store(JSON.stringify({ key: 'export', user: ME, at: NOW, ...over }));
const exportPage = { key: 'export' } as unknown as PendingReturn;

describe('the export page return', () => {
  it('stores the key, the user and the time alone, whatever else is handed in [red if: an entity, a path or an action rides along]', () => {
    const s = store();
    rememberReturn({ key: 'export', entity: ID, path: '/evil', action: 'x' } as unknown as PendingReturn, ME, NOW, s);
    expect(JSON.parse(s.m.get(RETURN_ITEM)!)).toEqual({ key: 'export', user: ME, at: NOW });
  });
  it('is taken once, for the same account, and goes to Settings › Export [red if: the key is dropped, kept after reading, or the path is not fixed]', () => {
    const s = item();
    expect(returnWaiting(NOW, s)).toBe(true);
    expect(takeReturn(ME, NOW + 1000, s)).toEqual(exportPage);
    expect(s.m.has(RETURN_ITEM)).toBe(false);
    expect(takeReturn(ME, NOW + 1000, s)).toBeNull();
    expect(returnPath(exportPage)).toBe('/settings/export');
  });
  it('is not another account’s, and not an old one [red if: user or age is not checked]', () => {
    expect(takeReturn('user-2', NOW, item())).toBeNull();
    expect(takeReturn(ME, NOW + 600_001, item())).toBeNull();
  });
  it('drops an export item that carries anything more [red if: extras are tolerated for the new key]', () => {
    for (const over of [{ action: 'download' }, { entity: ID }, { path: '/evil' }, { next: 'https://evil.example' }, { member: ID }])
      expect(takeReturn(ME, NOW, item(over)), JSON.stringify(over)).toBeNull();
  });
  it('the list stays closed: an unknown key, an absolute URL, a protocol-relative one and a path outside the list go nowhere [red if: any value is taken as a destination]', () => {
    for (const key of ['exports', 'Export', 'settings/export', '/settings/export', 'https://evil.example/settings/export', '//evil.example', '/api/v1/entities', '__proto__', ''])
      expect(takeReturn(ME, NOW, item({ key })), key).toBeNull();
    for (const raw of ['{"key":"export"}', '"export"', '{"key":["export"],"user":"user-1","at":1800000000000}'])
      expect(takeReturn(ME, NOW, store(raw)), raw).toBeNull();
  });
  it('every other key still goes to its own fixed page [red if: the new key changes an old path]', () => {
    expect(returnPath({ key: 'entities' })).toBe('/entities');
    expect(returnPath({ key: 'second-step' })).toBe('/settings/second-step?setup=1');
    expect(returnPath({ key: 'invitation', action: 'accept', invitation: ID })).toBe(`/invitation/${ID}`);
  });
  it('a held return is claimed only by the page its key names [red if: another page can claim it]', () => {
    holdReturn(exportPage);
    expect(claimReturn('entities')).toBeNull();
    expect(claimReturn('second-step')).toBeNull();
    expect((claimReturn as (k: string) => unknown)('export')).toEqual(exportPage);
    expect((claimReturn as (k: string) => unknown)('export')).toBeNull();
  });
});

describe('the export page asks for it', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const source = readFileSync(join(here, '../../routes/settings/export/+page.svelte'), 'utf8');
  it('mounts Confirm it’s you with the export key as its return [red if: Sign in again from the export page returns to Settings sign-in]', () => {
    const tag = /<ConfirmItsYou[\s\S]*?\/>/.exec(source)?.[0] ?? '';
    expect(tag).toMatch(/returnTo=\{\{\s*key:\s*'export'\s*\}\}/);
  });
});
