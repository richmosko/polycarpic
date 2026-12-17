// POLY-202 criterion 5: the staging steps for the couple, run once here through the real routes (process/cairn/reviews/POLY-202/staging-steps.md).
// Two users each create their own Person, the first creates the Household and seats the second through an invitation, each links their
// provider; then the worker's poll runs as the worker runs it (the schedule read, the sealed grant opened with the recipient key, withSystem,
// ingest, the worker's 30-day window). Titles end [red if: <wrong build>]. Red today: fake-persona-2a/2b/2h are not registered.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base, harness, type WebApi } from './helpers/connections';
import { arm, emailOf } from './helpers/offers';
import { must } from './helpers/sql';
import { dbEnv } from './helpers/api';
import { PERSONAS, generatePersonaRows } from '../../packages/import/src/personas/index.ts';
import type { PersonaProfile } from '../../packages/import/src/personas/profile.ts';

const H = harness();
let w: WebApi;
const ids = { a: 'fake-persona-2a', b: 'fake-persona-2b', h: 'fake-persona-2h' } as const;
const profile = (id: string): PersonaProfile => {
  const p = (PERSONAS as Readonly<Record<string, PersonaProfile>>)[id];
  if (!p) throw new Error(`${id} is not registered`);
  return p;
};
type Who = { id: string; handle: string };
const world = {} as { ann: Who; ben: Who; personA: string; personB: string; household: string; range: { from: string; to: string }; conn: Record<string, string> };
const count = (sql: string) => Number(must(sql, H.db).rows[0]![0]);

beforeAll(async () => {
  await H.init();
  w = await H.web('staging');
}, 60_000);
afterAll(async () => { await H.close(); });

const create = async (who: Who, name: string, type: 'person' | 'household', taxClassification: string) => {
  const r = await w.api('POST', '/api/v1/entities', { handle: who.handle, body: { name, type, taxClassification } });
  expect(r.status, r.text).toBe(201);
  return r.body.id as string;
};
const link = async (who: Who, entity: string, provider: string) => {
  const r = await w.api('POST', base(entity), { handle: who.handle, body: { provider } });
  expect(r.status, `${provider}: ${r.text}`).toBe(201);
  return r.body.connection.id as string;
};

describe('the staging steps, through the routes', () => {
  it('two Persons, a Household with both seated, three links, one poll: each entity holds its own persona rows for the window [red if: a couple provider is not linkable or not served]', async () => {
    for (const id of Object.values(ids)) profile(id); // red today: not registered
    const ann = w.signedIn(H.db, { name: 'Ann Couple' });
    const ben = w.signedIn(H.db, { name: 'Ben Couple' });
    for (const u of [ann, ben]) expect((await w.api('GET', '/api/v1/entities', { handle: u.handle })).status).toBe(200);
    // Step 1-2: each person creates their own Person; Ann creates the Household.
    const personA = await create(ann, 'Ann', 'person', 'individual');
    const personB = await create(ben, 'Ben', 'person', 'individual');
    const household = await create(ann, 'Ann and Ben', 'household', 'parent_joint_filers');
    // Step 3: Ann invites Ben to the Household as a manager; Ben opens the mail's link and accepts. arm() stands in for the worker's mail.
    const sent = await w.api('POST', `/api/v1/entities/${household}/invitations`, { handle: ann.handle, body: { email: emailOf(H.db, ben.id), role: 'manager' } });
    expect(sent.status, sent.text).toBe(201);
    const token = arm(H.db, sent.body.id);
    const found = await w.api('POST', '/api/v1/me/offers/lookup', { handle: ben.handle, body: { token } });
    expect([found.status, found.body], found.text).toEqual([200, { id: sent.body.id }]);
    const accepted = await w.api('POST', `/api/v1/me/offers/${sent.body.id}/accept`, { handle: ben.handle, body: {} });
    expect(accepted.status, accepted.text).toBe(200);
    expect(must(`SELECT user_id::text, role FROM public.membership WHERE entity_id = '${household}' ORDER BY role DESC`, H.db).rows).toEqual([[ann.id, 'owner'], [ben.id, 'manager']]);
    // Step 4: each links the provider of their own Person; Ann links the Household's.
    const conn = { [ids.a]: await link(ann, personA, ids.a), [ids.b]: await link(ben, personB, ids.b), [ids.h]: await link(ann, household, ids.h) };
    // Step 5: the worker's poll, as importPoll runs it, with the recipient key in a test keyring instead of /run/secrets.
    const { configure } = await import('../../packages/db/src/startup.ts');
    configure({ app: dbEnv('poly_app', H.db), worker: dbEnv('poly_worker', H.db), max: 4 });
    const { readSchedule } = await import('../../packages/db/src/schedule.ts');
    const { withSystem } = await import('../../packages/db/src/index.ts');
    const { ingest } = await import('../../packages/import/src/ingest.ts');
    const { createOpener } = await import('../../packages/secrets/src/open.ts');
    const { lastDays } = await import('../../apps/worker/src/jobs/import-poll.ts');
    const range = lastDays(new Date(), 30);
    const ring = H.ring();
    const rows = await readSchedule();
    expect(rows.map((r) => r.provider).sort()).toEqual(Object.values(ids).sort());
    for (const row of rows) {
      const binding = { connection_id: row.connectionId, entity_id: row.entityId, provider: row.provider };
      const grant = await createOpener({ ...binding, purpose: 'job_grant' }, ring);
      const cred = await createOpener({ ...binding, purpose: 'credential' }, ring);
      const target = { entityId: row.entityId, connectionId: row.connectionId };
      await grant.use(row.grant, (g) => withSystem('import_poll', target, g, (tx: any) => ingest(tx, cred, target, range)));
    }
    // Each entity holds exactly its persona's rows for the window, account by account.
    for (const [entity, id] of [[personA, ids.a], [personB, ids.b], [household, ids.h]] as const) {
      const p = profile(id);
      let want = 0;
      for (const acct of p.accounts) {
        const n = generatePersonaRows(p, acct.ref, range).length;
        want += n;
        expect(count(`SELECT count(*) FROM public.raw_transaction r JOIN public.provider_account pa ON pa.id = r.provider_account_id
          WHERE r.entity_id = '${entity}' AND pa.provider_account_ref = '${acct.ref}'`), `${id} ${acct.ref}`).toBe(n);
      }
      expect(want, `${id} has rows in the window`).toBeGreaterThan(0);
      expect(count(`SELECT count(*) FROM public.raw_transaction WHERE entity_id = '${entity}' AND connection_id <> '${conn[id]}'`), id).toBe(0);
    }
    Object.assign(world, { ann, ben, personA, personB, household, range, conn });
  }, 20_000);

  it('neither person sees the other\'s own entity, its connections or its rows; both see the Household [red if: the household seat leaks a Person]', async () => {
    const { ann, ben, personA, personB, household } = world;
    expect(personA, 'the first test ran').toBeTruthy();
    const listed = async (u: Who) => ((await w.api('GET', '/api/v1/entities', { handle: u.handle })).body as { id: string }[]).map((e) => e.id).sort();
    expect(await listed(ann)).toEqual([personA, household].sort());
    expect(await listed(ben)).toEqual([personB, household].sort());
    for (const [u, own, other] of [[ann, personA, personB], [ben, personB, personA]] as const) {
      expect((await w.api('GET', base(own), { handle: u.handle })).status).toBe(200);
      expect((await w.api('GET', base(household), { handle: u.handle })).status).toBe(200);
      const r = await w.api('GET', base(other), { handle: u.handle });
      expect(r.status, r.text).toBe(404);
    }
    // Under the app role and each user's session, the other Person's rows are invisible and the Household's are visible.
    const { withSession, sql } = await import('../../packages/db/src/index.ts');
    const seen = async (u: Who, e: string) => withSession(u.handle, async (tx: any) => Number(((await tx.execute(sql`SELECT count(*) AS n FROM public.raw_transaction WHERE entity_id = ${e}`)).rows[0] as { n: string }).n));
    expect(await seen(ann, personB)).toBe(0);
    expect(await seen(ben, personA)).toBe(0);
    expect(await seen(ann, household)).toBeGreaterThan(0);
    expect(await seen(ben, household)).toBe(count(`SELECT count(*) FROM public.raw_transaction WHERE entity_id = '${household}'`));
    expect(await seen(ann, personA)).toBeGreaterThan(0); // control: one's own rows are visible
  });
});
