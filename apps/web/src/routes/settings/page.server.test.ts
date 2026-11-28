// POLY-88 (architect's seam comment on POLY-88 @ 472cc101; seceng O3 approval): /settings answers 303 to the fixed /settings/second-step,
// carrying `link` only when it is exactly one of four words, appearing once. Nothing else is carried, nothing is echoed, and the route has no
// actions. The signed-out case is the handle's: /settings is not in the public set. Titles end with [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { PUBLIC_ROUTES } from '../../lib/public-routes';

const run = async (query: string) => {
  const m: any = await import('./+page.server.ts');
  let thrown: any;
  try { await m.load({ url: new URL(`https://app.qa.test/settings${query}`), locals: {} }); } catch (x) { thrown = x; }
  return { status: thrown?.status as number | undefined, location: thrown?.location as string | undefined };
};
const BARE = '/settings/second-step';

describe('/settings', () => {
  for (const v of ['ok', 'refused', 'provider', 'timeout'])
    it(`?link=${v} is carried  [red if: a kept value is dropped]`, async () => {
      expect(await run(`?link=${v}`)).toEqual({ status: 303, location: `${BARE}?link=${v}` });
    });
  for (const query of ['', '?link=', '?link=other', '?link=OK', '?link=Ok', '?link=ok%20', '?link=%20ok', '?link=ok%00', '?link=ok&link=ok', '?link=ok&link=refused', '?link=refused&link=other', '?link=%2F%2Fevil.example', '?next=%2F%2Fevil.example', '?LINK=ok'])
    it(`${query || '(no query)'} redirects to the bare page  [red if: a value outside the four, or a repeated one, is carried or echoed]`, async () => {
      expect(await run(query)).toEqual({ status: 303, location: BARE });
    });
  it('every other query key is dropped beside a kept value  [red if: the query is copied from the request]', async () => {
    expect(await run('?x=1&link=ok&next=%2Fdashboard&error=a')).toEqual({ status: 303, location: `${BARE}?link=ok` });
  });
  it('a URL-encoded spelling of a kept word is the same word  [red if: the raw query is compared instead of the decoded value]', async () => {
    expect(await run('?link=%6F%6B')).toEqual({ status: 303, location: `${BARE}?link=ok` });
  });
  it('the route has a load and no actions, so a POST is not redirected  [red if: an action is added]', async () => {
    const m: any = await import('./+page.server.ts');
    expect(typeof m.load).toBe('function');
    expect(m.actions).toBeUndefined();
  });
  it('/settings is behind the signed-in gate  [red if: it joins the public set]', () => {
    expect(PUBLIC_ROUTES.has('/settings')).toBe(false);
    expect(PUBLIC_ROUTES.has('/sign-in'), 'control: the set is the public one').toBe(true);
  });
});
