// POLY-87 C6: "/" sends a signed-in user to /dashboard?entity=<landing entity> (ruling R3 step 6). Titles end with [red if: ...].
// POLY-133 R4 (S4–S7): a last-viewed hint that is one of the user's own entities wins; anything else is ignored silently, and no byte of it
// reaches the Location. `@poly/auth/web` is replaced; the redirect and shell-data are real.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const LANDING = '00000000-0000-4000-8000-0000000000e1';
const OWN = '11111111-1111-4111-8111-111111111111';
const HEX = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const TRUST = '22222222-2222-4222-8222-222222222222';
const FOREIGN = '33333333-3333-4333-8333-333333333333';
const seen: { handles: string[] } = { handles: [] };
vi.mock('@poly/auth/web', async (orig) => ({
  ...((await orig()) as object),
  myLandingEntity: async (h: string) => { seen.handles.push(`landing:${h}`); return LANDING; },
  listMyEntities: async (h: string) => { seen.handles.push(`list:${h}`); return [{ id: OWN }, { id: TRUST }, { id: HEX }]; },
}));

const handle = 'p'.repeat(43);
const land = async (locals: unknown, hint?: string): Promise<{ status?: number; location?: string; other?: unknown }> => {
  const { load } = await import('./+page.server.ts');
  const logged: string[] = [];
  const spy = vi.spyOn(console, 'error').mockImplementation((...a) => void logged.push(a.join(' ')));
  const spyW = vi.spyOn(console, 'warn').mockImplementation((...a) => void logged.push(a.join(' ')));
  const spyL = vi.spyOn(console, 'log').mockImplementation((...a) => void logged.push(a.join(' ')));
  try {
    await (load as (e: unknown) => unknown)({ locals, cookies: { get: (n: string) => (n === 'poly-entity' ? hint : undefined) } });
    return { other: 'no redirect' };
  } catch (x: any) {
    return { status: x?.status, location: x?.location, other: logged.join('\n') };
  } finally {
    spy.mockRestore(); spyW.mockRestore(); spyL.mockRestore();
  }
};

beforeEach(() => { seen.handles = []; });

describe('root +page.server load', () => {
  it('with no hint redirects to /dashboard?entity=<landing entity> by the handle  [red if: the redirect drops the entity, or ignores locals.handle]', async () => {
    const r = await land({ handle });
    expect(r.status).toBeGreaterThanOrEqual(300);
    expect(r.location).toBe(`/dashboard?entity=${LANDING}`);
    expect(seen.handles).toContain(`landing:${handle}`);
  });
  it('with no handle on locals it enters nothing and falls through to /dashboard without an entity  [red if: it reads with undefined]', async () => {
    const r = await land({}, OWN);
    expect(seen.handles).toEqual([]);
    expect(r.location).toBe('/dashboard');
  });
  it('a hint that is one of the users entities lands on it, 307  [red if: the hint is ignored]', async () => {
    const r = await land({ handle }, TRUST);
    expect(r.status).toBe(307);
    expect(r.location).toBe(`/dashboard?entity=${TRUST}`);
  });
  it.each([
    ['garbage', 'not-a-uuid'],
    ['a 4 KB value', 'a'.repeat(4096)],
    ['a script payload', '<script>alert(1)</script>'],
    ['a quote payload', `"><x onerror='1'>`],
    ['a well-formed id the user holds no role on, or a purged one', FOREIGN],
    ['an uppercase id of the users own entity', HEX.toUpperCase()],
  ])('%s is ignored: the fallback lands, no byte of it is in the Location, nothing is logged (S4–S7)  [red if: it is used, echoed or logged]', async (_n, hint) => {
    const r = await land({ handle }, hint);
    expect(r.status).toBe(307);
    expect(r.location).toBe(`/dashboard?entity=${LANDING}`);
    expect(r.location).not.toContain(hint);
    expect(String(r.other)).not.toContain(hint);
  });
  it('the Location is built from the list id, not the cookie string (S5)  [red if: the raw value is spliced in]', async () => {
    const r = await land({ handle }, OWN);
    expect(r.location).toBe(`/dashboard?entity=${OWN}`);
  });
});
