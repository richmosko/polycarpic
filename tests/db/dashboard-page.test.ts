// POLY-63 criterion 9 at the page: the real root layout load, then the dashboard page load, as the product runs them. Seat rule (lead's plan,
// item 2): entity A's member asking for `?entity=<B>` (address and hint cookie) gets A's dashboard and no figure, name or payee of B; the
// load answers, it never throws a 403. A viewer's page data carries no member's name or id. The page data's shape is the builder's; these
// cases read the serialised wire (as __data.json would carry it), so they hold for any shape.
//
// Fixture: two fedWorlds with no user in common. A's checking +1234.56 ("A-PAYROLL"). B's checking +98765.43 ("XCANARY-B-PAYEE"), and a
// second account "checking XCANARY Bank" on B. Canary words are letters, so no figure of A can match them by accident.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { fedWorld, plantRange } from './helpers/feeds';
import { custodialOf, handPost, raw, type User, type World } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';

let db: string;
let a: World;
let b: World;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  a = await fedWorld(db);
  b = await fedWorld(db);
  const ra = raw(a, { amount: '1234.56', date: '2026-01-05', payee: 'A-PAYROLL' });
  await handPost(a, a.manager, [ra], [{ account: a.cash, amount: '1234.56' }, { account: a.income, amount: '-1234.56' }]);
  const rb = raw(b, { amount: '98765.43', date: '2026-01-05', payee: 'XCANARY-B-PAYEE' });
  await handPost(b, b.manager, [rb], [{ account: b.cash, amount: '98765.43' }, { account: b.income, amount: '-98765.43' }]);
  const extra = await custodialOf(db, b.e, b.owner.handle, 'checking', 'XCANARY Bank');
  plantRange(db, b, { custodial: extra.custodial, kind: 'backfilled', start: '2000-01-01', actor: null });
});
afterAll(() => disconnect());

/** Deep-awaits the page data: a streamed promise becomes its value, so the wire is what the browser would get. */
async function settle(v: unknown): Promise<unknown> {
  if (v instanceof Promise) return settle(await v);
  if (Array.isArray(v)) return Promise.all(v.map(settle));
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await settle(x)])));
  }
  return v;
}

/** The layout load then the dashboard load, as `u`, at /dashboard?entity=<entity> with the hint cookie naming it too. */
async function visit(u: User, entity: string): Promise<{ layout: any; page: unknown; pageWire: string; wire: string }> {
  const { load: layoutLoad } = (await import('../../apps/web/src/routes/+layout.server.ts')) as any;
  const { load: pageLoad } = (await import('../../apps/web/src/routes/dashboard/+page.server.ts')) as any;
  const { ENTITY_HINT } = await import('../../apps/web/src/lib/shell/shell-data.ts');
  const event = {
    locals: { handle: u.handle, session: { user: { id: u.id, name: u.name, image: null }, expiresAt: new Date(Date.now() + 3_600_000) } },
    url: new URL(`https://app.qa.test/dashboard?entity=${entity}`),
    cookies: { get: (name: string) => (name === ENTITY_HINT ? entity : undefined) }, params: {}, depends: () => {}, setHeaders: () => {},
  };
  const layout = await layoutLoad(event);
  const page = await settle(await pageLoad({ ...event, parent: async () => layout }));
  return { layout, page, pageWire: JSON.stringify(page), wire: JSON.stringify({ ...layout, ...(page as object) }) };
}
const A_FIGURE = /1234\.56|1,234\.56/;
const B_SECRETS = [/98765\.43/, /98,765\.43/, /XCANARY/i];

describe('the seat rule (criterion 9; lead\'s plan item 2)', () => {
  it('A\'s manager at its own dashboard sees A\'s figure (the control for the cases below)', async () => {
    const v = await visit(a.manager, a.e);
    expect(v.layout.current).toBe(a.e);
    expect(v.pageWire).toMatch(A_FIGURE);
  });
  it('B\'s manager at B\'s dashboard sees B\'s figure and canaries (the canaries are live: they would be caught)', async () => {
    const v = await visit(b.manager, b.e);
    for (const s of B_SECRETS) expect(v.pageWire, String(s)).toMatch(s);
  });
  for (const who of ['manager', 'viewer', 'owner'] as const) {
    it(`A's ${who} asking for ?entity=<B> gets A's dashboard and nothing of B, with no error`, async () => {
      const v = await visit(a[who], b.e);
      // the shell opens on a usable entity of the caller's (ARCH §2.4), which for a world's owner may be another entity it holds
      expect(v.layout.current, 'never B').not.toBe(b.e);
      expect(v.layout.switcher.map((x: any) => x.id), 'an entity the caller holds').toContain(v.layout.current);
      if (v.layout.current === a.e) expect(v.pageWire).toMatch(A_FIGURE);
      for (const s of B_SECRETS) expect(v.wire, String(s)).not.toMatch(s);
      expect(v.wire).not.toContain(b.e);
    });
  }
  it('a user with no seat anywhere gets no figure of A or B and no error', async () => {
    const v = await visit(a.outsider, a.e);
    expect(v.wire).not.toMatch(A_FIGURE);
    for (const s of B_SECRETS) expect(v.wire, String(s)).not.toMatch(s);
  });
});

describe('a viewer (criterion 9): same figures as a manager, no actor', () => {
  it('the viewer\'s page data equals the manager\'s, apart from the per-user banner and second-step keys of POLY-174', async () => {
    const strip = (p: any) => Object.fromEntries(Object.entries(p).filter(([k]) => !['banner', 'resume', 'hasPassword', 'resetCodeNeeded'].includes(k)));
    const m = await visit(a.manager, a.e);
    const v = await visit(a.viewer, a.e);
    expect(Object.keys(strip(m.page)).length, 'the dashboard adds its own keys').toBeGreaterThan(0);
    // canManage chooses the empty-state copy and its Go to buttons (DESIGN §5.2 seed-less table); every figure is the same
    const noFlag = (p: any) => JSON.parse(JSON.stringify(strip(p)), (k, x) => (k === 'canManage' ? undefined : x));
    expect(noFlag(v.page)).toEqual(noFlag(m.page));
    expect(v.pageWire).toContain('"canManage":false');
    expect(m.pageWire).toContain('"canManage":true');
  });
  it('the page data names no member and carries no user id', async () => {
    const v = await visit(a.viewer, a.e);
    for (const u of [a.owner, a.manager, a.viewer]) {
      expect(v.pageWire).not.toContain(u.id);
      expect(v.pageWire).not.toContain(u.name);
    }
    expect(v.pageWire).not.toMatch(/"(actor|actorId|postedBy|userId)"/);
  });
});
