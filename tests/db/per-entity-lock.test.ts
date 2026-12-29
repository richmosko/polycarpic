// POLY-166: the per-entity MFA lock in the database. Tests T1-T11, T14-T16, T18-T22 of the ruling
// (process/cairn/reviews/POLY-166/ruling.md, with Addendum 1); fixtures and expected texts in helpers/locked.ts.
// Titles end [red if: <the fault that turns the test red>].
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated, dbEnv } from './helpers/api';
import { committed, business, newUser, open, twoOwners } from './helpers/founder';
import { appSession, arm, byToken, myOffers, offered, ownerList, sent, tryIssue, tryOffer, tryWithdraw, uncapInstanceMail } from './helpers/offers';
import { seedConnection, seedAccount } from './helpers/import';
import { acct as chartAccount } from './helpers/chart';
import { seedGrant } from './helpers/job';
import { newToken, tokenHash } from './helpers/invitation';
import { pgmod } from './helpers/second-step';
import { sessionWithHandle } from './helpers/handle';
import { must as psqlMust, server, url } from './helpers/pg';
import { must } from './helpers/sql';
import {
  GOVERNANCE, NOT_FOUND, ON_ITS_OWN, RLS, ROLE_NAMES, company, enrolAgain, expectRefusal, lockOnly, member, num, operatorReset, rowsAs,
  seatAs, seedBooks, sharedEntity, bankRow, tryAs, val, visibleTables, type Books, type Member, type Shared,
} from './helpers/locked';
import { startTestParser, type TestParser } from './helpers/parser';
import { gateFile, socketRefusal } from './helpers/sandbox-gate';
const gate = gateFile(await socketRefusal()); // POLY-224 E1: a Unix socket bind refused by the shell sandbox skips locally only

// T14: the real importPoll against the real database. The opener opens nothing (it hands out the seeded grant), and `ingest` is the
// real one with a hook before it, so a reset can be committed after the job has entered its marker.
const J = vi.hoisted(() => ({ grants: new Map<string, Uint8Array>(), beforeIngest: null as null | ((connectionId: string) => Promise<void>), ingested: [] as string[] }));
vi.mock('../../packages/secrets/src/open.ts', () => ({
  createOpener: vi.fn(async (binding: { purpose: string; connection_id: string }) => ({
    use: async (_sealed: unknown, fn: (g: Uint8Array) => Promise<unknown>) => {
      if (binding.purpose !== 'job_grant') throw new Error('the fake source opens no credential');
      const g = new Uint8Array(J.grants.get(binding.connection_id)!);
      try { return await fn(g); } finally { g.fill(0); }
    },
  })),
}));
vi.mock('../../packages/import/src/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../packages/import/src/index.ts')>();
  return {
    ...real,
    // POLY-196: ingest(tx, opener, transport, target, range, limits?): the target is the fourth argument.
    ingest: async (...args: Parameters<typeof real.ingest>) => {
      const target = args[3];
      J.ingested.push(target.connectionId);
      await J.beforeIngest?.(target.connectionId);
      return real.ingest(...args);
    },
  };
});

let db: string;
let P: TestParser;
beforeAll(async () => { if (gate.skip) return; db = cloneMigrated(); uncapInstanceMail(db); P = await startTestParser({ env: true }); }); // POLY-196: the real importPoll reads PARSER_SOCKET
afterAll(async () => { if (gate.skip) return; await P?.close(); });

/** The positive case: the statement as `user` writes exactly one row. Rolled back, so each case starts from the same rows. */
async function writesOne(user: string, sql: string, values: unknown[], o: { fresh?: boolean; db?: string } = {}): Promise<void> {
  const c = await open(o.db ?? db, appSession(o.db ?? db, user, { fresh: o.fresh === true }));
  try { expect((await c.q(sql, values)).rowCount, `an unlocked caller writes: ${sql}`).toBe(1); }
  finally { await c.end(); }
}
const count = async (user: string, table: string, column: string, id: string): Promise<number> =>
  (await rowsAs(db, user, `SELECT count(*)::int AS n FROM public.${table} WHERE ${column} = $1`, [id]))[0].n as number;

/** One INSERT per write group that a has_role policy guards (the tenancy group has none: test-seam.md). */
let lockSeq = 0;
const writeGroups = (entity: string, connection: string): [string, string, string, unknown[]][] => {
  // POLY-65: a poly_app account insert is a category under a group root (`N000-NNN` is always free of the seed); each call takes a new suffix
  const group = chartAccount(db, entity, 'deductible_expense');
  return [
  ['ledger', 'ledger_account', `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag) VALUES ($1, $2, 'qa', 'expense', 'debit', 'USD', $3, 'charitable')`, [entity, `${group.number}-${String(++lockSeq).padStart(3, '0')}`, group.id]],
  ['custodial', 'custodial_account', `INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ($1, 'qa', 'Bank Q', 'checking')`, [entity]],
  // POLY-216 (SC3): poly_app no longer inserts import_batch (0054 revokes it), so the import group's web write is the map route's table: a provider_account.
  ['import', 'provider_account', `INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name) VALUES ($1, $2, 'qa-lock-' || substr(md5(random()::text), 1, 8), 'qa')`, [entity, connection]],
  ['posting', 'rule', `INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, 'equals', 'qa lock', $2, $3)`, [entity, chartAccount(db, entity, 'suspense').id, bankRow(db, entity, connection).raw]],
  ];
};

describe.skipIf(gate.skip)('T2: a locked manager or owner writes nothing on the shared entity (R1, R2)', () => {
  let s: Shared;
  let connection: string;
  beforeAll(async () => {
    s = await sharedEntity(db);
    connection = seedConnection(db, s.entity, s.founder);
    for (const role of ['manager', 'owner'] as const) lockOnly(db, s.locked[role].id);
  });

  for (const role of ['manager', 'owner'] as const) {
    it.each([0, 1, 2, 3])(`${role}, write group %i: 42501 from the row policy; the enrolled ${role} twin writes the row [red if: has_role does not read the lock (R2 reverted)]`, async (i) => {
      const [group, table, sql, values] = writeGroups(s.entity, connection)[i]!;
      await expectRefusal(tryAs(db, s.locked[role].id, sql, values), RLS(table), group);
      await writesOne(s.twin[role].id, sql, values);
    });
  }

  it.each([
    ['rename the entity', () => [`UPDATE public.entity SET name = 'renamed by qa' WHERE id = $1`, [s.entity]] as [string, unknown[]]],
    ['lower a member', () => [`UPDATE public.membership SET role = 'viewer' WHERE entity_id = $1 AND user_id = $2`, [s.entity, s.twin.manager.id]] as [string, unknown[]]],
    ['remove a member', () => [`DELETE FROM public.membership WHERE entity_id = $1 AND user_id = $2`, [s.entity, s.twin.viewer.id]] as [string, unknown[]]],
  ])('owner, tenancy, %s: 0 rows and nothing changed; the enrolled owner twin changes one [red if: has_role does not read the lock]', async (_what, statement) => {
    const [sql, values] = statement();
    const snapshot = () => val(db, `SELECT e.name || '|' || (SELECT string_agg(m.user_id || ':' || m.role, ',' ORDER BY m.user_id) FROM public.membership m WHERE m.entity_id = e.id) FROM public.entity e WHERE e.id = '${s.entity}'`);
    const before = snapshot();
    const c = await open(db, appSession(db, s.locked.owner.id, { fresh: true }));
    try {
      expect((await c.q(sql, values)).rowCount).toBe(0);
      expect(await c.commit()).toBeNull();
    } finally { await c.end(); }
    expect(snapshot()).toBe(before);
    await writesOne(s.twin.owner.id, sql, values, { fresh: true });
  });
});

describe.skipIf(gate.skip)('T1: a locked viewer, manager or owner reads nothing of the shared entity (R3)', () => {
  let s: Shared;
  beforeAll(async () => {
    s = await sharedEntity(db);
    await seedBooks(db, s.entity, s.founder);
    for (const role of ROLE_NAMES) lockOnly(db, s.locked[role].id);
  });

  it('every table with a visible_entities policy (from pg_policies): rows for the enrolled twin, none for each locked role [red if: visible_entities does not read the lock (R3 reverted), per table]', async () => {
    const tables = visibleTables(db);
    expect(tables.length, tables.map((t) => t.table).join()).toBe(17); // 15 + custodial_feed_range (POLY-220 ruling §3.1) + journal_entry_original (POLY-223 §2.1)
    for (const { table, column } of tables) {
      for (const role of ROLE_NAMES) {
        expect.soft(await count(s.twin[role].id, table, column, s.entity), `${table}: the enrolled ${role} reads rows`).toBeGreaterThan(0);
        expect.soft(await count(s.locked[role].id, table, column, s.entity), `${table}: the locked ${role} reads nothing`).toBe(0);
      }
    }
  });

  it('the has_role reads go too: no membership list, no raw payload, no role from roleOf for a locked manager [red if: has_role keeps viewer or manager rank for a locked seat]', async () => {
    for (const role of ROLE_NAMES) {
      const r = await rowsAs(db, s.locked[role].id, `SELECT app.has_role($1, 'viewer') AS v, app.has_role($1, 'manager') AS m, app.has_role($1, 'owner') AS o`, [s.entity]);
      expect(r[0], role).toEqual({ v: false, m: false, o: false });
      expect(await count(s.locked[role].id, 'membership', 'entity_id', s.entity), `${role}: no membership row`).toBe(0);
      expect(await rowsAs(db, s.locked[role].id, `SELECT user_id FROM app.my_entity_members() WHERE entity_id = $1`, [s.entity]), `POLY-198: a locked ${role} reads no member of it, their own row included`).toEqual([]);
    }
    expect((await rowsAs(db, s.twin.owner.id, `SELECT app.has_role($1, 'owner') AS o`, [s.entity]))[0].o).toBe(true);
  });
});

describe.skipIf(gate.skip)('T3: the journal stamp trigger refuses a locked manager on its own (R2)', () => {
  it('with the journal_entry insert policy planted open, the locked manager is still refused with the stamp message; the enrolled twin inserts [red if: the stamp check stops reading has_role]', async () => {
    const own = cloneMigrated();
    const s = await sharedEntity(own);
    lockOnly(own, s.locked.manager.id);
    must('ALTER POLICY journal_entry_insert ON public.journal_entry WITH CHECK (true)', own);
    const sql = `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, DATE '2026-01-15', 'qa', 'manual')`;
    await expectRefusal(tryAs(own, s.locked.manager.id, sql, [s.entity]), RLS('journal_entry'));
    await writesOne(s.twin.manager.id, sql, [s.entity], { db: own });
  });
});

/** Reads and one write per group on the user's own Person; `open` says which answer is expected. */
async function expectOwnPerson(u: Member, connection: string, openForUser: boolean): Promise<void> {
  expect(await count(u.id, 'entity', 'id', u.person), 'the entity row').toBe(openForUser ? 1 : 0);
  expect(await count(u.id, 'ledger_account', 'entity_id', u.person) > 0, 'the chart').toBe(openForUser);
  for (const [group, table, sql, values] of writeGroups(u.person, connection)) {
    if (openForUser) await writesOne(u.id, sql, values);
    else await expectRefusal(tryAs(db, u.id, sql, values), RLS(table), group);
  }
  const c = await open(db, appSession(db, u.id, { fresh: false }));
  try {
    expect((await c.q(`UPDATE public.entity SET name = 'mine' WHERE id = $1`, [u.person])).rowCount, 'rename').toBe(openForUser ? 1 : 0);
  } finally { await c.end(); }
}

describe.skipIf(gate.skip)('T4-T6: the own Person (R1, decisions 4 and 5)', () => {
  it('T4: an unshared own Person of a user with no MFA method reads and writes in every group [red if: the lock ignores the exemption]', async () => {
    const u = await member(db);
    const connection = seedConnection(db, u.person, u.id);
    lockOnly(db, u.id);
    await expectOwnPerson(u, connection, true);
  });

  it('T5: an own Person with a second member locks [red if: the exemption is not applied to a shared Person]', async () => {
    const u = await member(db);
    const connection = seedConnection(db, u.person, u.id);
    seatAs(db, u.person, (await member(db)).id, 'viewer');
    lockOnly(db, u.id);
    await expectOwnPerson(u, connection, false);
  });

  it('T5: a live invitation on the own Person locks it; an expired one leaves it exempt [red if: the lock ignores invitations, or counts an expired one]', async () => {
    for (const [expires, openForUser] of [[`now() + interval '1 day'`, false], [`now() - interval '1 minute'`, true]] as const) {
      const u = await member(db);
      const connection = seedConnection(db, u.person, u.id);
      must(`INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at)
        VALUES ('${u.person}', 'guest-${u.id.slice(0, 8)}@qa.test', 'viewer', '${u.id}', decode('${tokenHash(newToken()).toString('hex')}', 'hex'), ${expires})`, db);
      lockOnly(db, u.id);
      await expectOwnPerson(u, connection, openForUser);
    }
  });

  it('T6: a pending reset locks the exempt own Person too, until enrolment [red if: the reset_pending term is dropped from seat_locked]', async () => {
    const u = await member(db);
    const connection = seedConnection(db, u.person, u.id);
    await operatorReset(db, u.email);
    await expectOwnPerson(u, connection, false);
    enrolAgain(db, u.id);
    await expectOwnPerson(u, connection, true);
  });
});

describe.skipIf(gate.skip)('T7: the definers that check member_role take the lock too (R5)', () => {
  let entity: string;
  let owner: string;
  let ownerEmail: string;
  let target: string;
  let invitation: string;
  let notice: string;
  beforeAll(async () => {
    const b = business(db);
    entity = b.entity;
    owner = b.owner;
    ownerEmail = val(db, `SELECT email FROM public."user" WHERE id = '${owner}'`);
    target = (await member(db)).id;
    seatAs(db, entity, target, 'viewer');
    invitation = (await sent(db, owner, entity, `t7-${entity.slice(0, 8)}@qa.test`)).id;
    notice = val(db, `INSERT INTO public.notification (recipient_user_id, kind, payload)
      VALUES ('${owner}', 'invitation.joined', jsonb_build_object('invitation_id', '${invitation}', 'entity_id', '${entity}')) RETURNING id`);
  });
  const readers = async () => ({
    list: (await ownerList(db, owner)).map((r) => r.id),
    notices: (await rowsAs(db, owner, "SELECT id FROM app.my_notices() WHERE kind NOT IN ('member_joined', 'member_role_changed', 'member_removed', 'access_ended')")).map((r) => r.id), // POLY-303: the inviter's notice; the seat notices are in seat-change-notices.test.ts
  });
  const rows = () => val(db, `SELECT string_agg(i::text, E'\\n' ORDER BY i.id) FROM public.invitation i WHERE i.entity_id = '${entity}'`);

  it('enrolled: the owner lists the invitation and reads the notice (the rows exist) [positive case]', async () => {
    expect(ownerEmail).not.toBe('');
    expect(await readers()).toEqual({ list: [invitation], notices: [notice] });
  });

  it('locked owner: issue_invitation and issue_offer answer not_found before step-up, withdraw answers not_found, the readers return no row, nothing is written [red if: a definer keeps a member_role-only caller check]', async () => {
    lockOnly(db, owner);
    const before = rows();
    for (const fresh of [false, true]) {
      await expectRefusal(tryIssue(db, owner, entity, 'again@qa.test', 'viewer', { fresh }), NOT_FOUND, `issue_invitation fresh=${fresh}`);
      await expectRefusal(tryOffer(db, owner, entity, target, 'manager', { fresh }), NOT_FOUND, `issue_offer fresh=${fresh}`);
    }
    await expectRefusal(tryWithdraw(db, owner, invitation), NOT_FOUND, 'withdraw_invitation');
    expect(await readers()).toEqual({ list: [], notices: [] });
    expect(rows()).toBe(before);
  });

  it('a locked caller gets the same answer on an entity they never held [red if: the lock check reveals whether the entity exists]', async () => {
    const never = business(db).entity;
    await expectRefusal(tryIssue(db, owner, never, 'x@qa.test', 'viewer', { fresh: false }), NOT_FOUND);
    await expectRefusal(tryOffer(db, owner, never, target, 'manager', { fresh: false }), NOT_FOUND);
  });

  it('enrolled again: the owner lists and withdraws [positive case]', async () => {
    enrolAgain(db, owner);
    expect(await readers()).toEqual({ list: [invitation], notices: [notice] });
    expect((await tryWithdraw(db, owner, invitation)).at).toBe('none');
  });
});

describe.skipIf(gate.skip)('T8: a locked owner still counts as an owner (R10)', () => {
  it('with a locked co-owner the other owner invites: the governance-path refusal; on a one-owner entity the invite goes through [red if: a count skips locked owners]', async () => {
    const t = await twoOwners(db);
    lockOnly(db, t.co);
    await expectRefusal(tryIssue(db, t.founder, t.entity, 't8@qa.test'), GOVERNANCE);
    expect(val(db, `SELECT app.effective_owner_count('${t.entity}')`)).toBe('2');
    const one = business(db);
    expect((await tryIssue(db, one.owner, one.entity, 't8-one@qa.test')).at).toBe('none');
  });
});

/** The ruled exact statement; the result column is my_locked_count. */
const COUNT = 'SELECT app.my_locked_count()';
const lockedCount = async (user: string): Promise<number> => (await rowsAs(db, user, COUNT))[0].my_locked_count as number;

describe.skipIf(gate.skip)('T9: app.my_locked_count() (R6)', () => {
  it('takes no argument, returns one integer, and answers 0 with no marker [red if: it returns a row type, an id or a name]', async () => {
    expect(must(`SELECT pg_get_function_identity_arguments(oid), pg_get_function_result(oid), proretset::text FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname = 'my_locked_count'`, db).rows)
      .toEqual([['', 'integer', 'false']]);
    const c = new pgmod.Client({ connectionString: url('poly_app', db) });
    await c.connect();
    try { expect((await c.query({ text: COUNT, queryMode: 'extended' })).rows).toEqual([{ my_locked_count: 0 }]); }
    finally { await c.end(); }
  });

  it('counts the locked seats of the caller only: not the exempt Person, not a purged entity, not another user\'s seat; 0 once enrolled [red if: it counts every seat, a purged entity or another user\'s]', async () => {
    const u = await member(db);
    const a = business(db).entity;
    const purged = business(db).entity;
    const other = business(db).entity;
    seatAs(db, a, u.id, 'viewer');
    seatAs(db, purged, u.id, 'manager');
    const w = await member(db);
    seatAs(db, other, w.id, 'viewer');
    must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${purged}'`, db);
    expect(await lockedCount(u.id), 'enrolled').toBe(0);
    lockOnly(db, u.id);
    lockOnly(db, w.id);
    expect(await lockedCount(u.id)).toBe(1);
  });

  it('under a pending reset the own Person counts as well [red if: the count applies the exemption by itself]', async () => {
    const u = await member(db);
    seatAs(db, business(db).entity, u.id, 'viewer');
    await operatorReset(db, u.email);
    expect(await lockedCount(u.id)).toBe(2);
  });

  it.each(['SELECT app.my_locked_count() AS n', 'SELECT app.my_locked_count(), 1', 'SELECT 1 WHERE app.my_locked_count() > 0', 'SELECT * FROM app.my_locked_count()'])(
    'called as %j: 42501, an identity definer must be called on its own [red if: the exact-call check is missing]', async (sql) => {
      const u = await member(db);
      await expectRefusal(tryAs(db, u.id, sql), ON_ITS_OWN);
    });
});

/** Policies that reach poly_app or poly_worker and name none of the three guards. */
const unguarded = (database: string): string[] =>
  must(`SELECT schemaname || '.' || tablename || '.' || policyname FROM pg_policies
    WHERE roles && ARRAY['poly_app', 'poly_worker']::name[] AND policyname <> 'tx_identity_own' -- the marker's own row, no entity data
      AND NOT (tablename = 'tax_tag' AND policyname = 'tax_tag_select') -- POLY-65 S5: the system tag list, reference data with no entity column
      -- POLY-209 ruling §1.5 and W1 (seceng-209-read § Allowlists @ 0fb4c685): the system template data, no entity column; safe while W3's catalog test stays
      AND NOT (tablename = 'chart_template' AND policyname = 'chart_template_app_select')
      AND NOT (tablename = 'chart_template_account' AND policyname = 'chart_template_account_app_select')
      AND NOT (tablename = 'chart_template_for_type' AND policyname = 'chart_template_for_type_app_select')
      AND coalesce(qual, '') || ' ' || coalesce(with_check, '') !~ '(has_role|role_entities|visible_entities|current_user_id)' ORDER BY 1`, database).rows.map((r) => r[0]!);

describe.skipIf(gate.skip)('T10: no third path to entity rows', () => {
  it('every poly_app and poly_worker policy names has_role, role_entities, visible_entities or current_user_id; a planted USING (true) policy is found and one guarded by role_entities alone is not [red if: a policy is added with no guard]', () => {
    expect(unguarded(db)).toEqual([]);
    const own = cloneMigrated();
    must('CREATE POLICY qa_planted_app ON public.entity FOR SELECT TO poly_app USING (true)', own);
    must('CREATE POLICY qa_planted_worker ON public.rule FOR SELECT TO poly_worker USING (true)', own);
    must(`CREATE POLICY qa_set_form ON public.entity FOR SELECT TO poly_app USING (id = ANY (((SELECT app.role_entities('owner')))::uuid[]))`, own);
    expect(unguarded(own)).toEqual(['public.entity.qa_planted_app', 'public.rule.qa_planted_worker']);
  });
});

const READERS = ['accept_offer', 'begin_step_up', 'complete_step_up', 'consume_passkey_grant', 'enrol_proof', 'fresh_sign_in', 'my_second_step',
  'require_enrolled_inviter', 'require_second_step_for_role', 'seat_locked', 'set_two_factor_enabled', 'sync_second_step'];
const readsStamp = (database: string): string[] =>
  must(`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('app', 'public') AND p.prosrc LIKE '%second_step_at%' ORDER BY p.proname COLLATE "C"`, database).rows.map((r) => r[0]!);

describe.skipIf(gate.skip)('T11: one predicate reads second_step_at for the lock (R1, seceng L1)', () => {
  it('the functions whose body reads second_step_at are exactly the ruled twelve; a planted thirteenth is found [red if: another function copies the lock, or second_step_required still reads the column]', () => {
    expect(readsStamp(db)).toEqual(READERS);
    const own = cloneMigrated();
    must(`CREATE FUNCTION app.qa_planted() RETURNS timestamptz LANGUAGE sql AS 'SELECT second_step_at FROM public."user" LIMIT 1'`, own);
    expect(readsStamp(own)).toEqual([...READERS, 'qa_planted'].sort());
  });
});

// Addendum 6 (AG-eq): app.role_entities is the set form of has_role, and both are the seat test AND NOT seat_locked.
describe.skipIf(gate.skip)('AG-eq: has_role and role_entities agree for every caller (Addendum 6)', () => {
  const RANK = { viewer: 1, manager: 2, owner: 3 } as const;
  type State = 'enrolled' | 'unenrolled' | 'reset' | 'enrolled with a reset row';
  it.each<State>(['enrolled', 'unenrolled', 'reset', 'enrolled with a reset row'])(
    'caller %s: every role on the own Person, a viewer, manager and owner seat and an entity not held [red if: role_entities drops the lock or the rank, or either differs from the seat test and not seat_locked]',
    async (state) => {
      const u = await member(db);
      const seats: { entity: string; label: string; role: keyof typeof RANK | null }[] = [{ entity: u.person, label: 'own Person', role: 'owner' }];
      for (const role of ROLE_NAMES) {
        const { entity } = await company(db);
        seatAs(db, entity, u.id, role);
        seats.push({ entity, label: `${role} seat`, role });
      }
      seats.push({ entity: (await company(db)).entity, label: 'not held', role: null });
      if (state === 'unenrolled') lockOnly(db, u.id);
      if (state === 'reset') await operatorReset(db, u.email);
      if (state === 'enrolled with a reset row') {
        // outside the invariant (a reset clears the stamp): it pins seat_locked's branch order
        must(`INSERT INTO app.reset_code (user_id, id, code_hash, expires_at) VALUES ('${u.id}', gen_random_uuid(), sha256('x'::bytea), now() + interval '30 minutes')`, db);
        expect(val(db, `SELECT second_step_at IS NOT NULL FROM public."user" WHERE id = '${u.id}'`)).toBe('t');
      }
      const open = (label: string) => state === 'enrolled' || state === 'enrolled with a reset row' || (state === 'unenrolled' && label === 'own Person');
      for (const seat of seats) {
        const unlocked = val(db, `SELECT NOT app.seat_locked('${seat.entity}', '${u.id}')`) === 't';
        for (const asked of ROLE_NAMES) {
          const got = (await rowsAs(db, u.id, 'SELECT app.has_role($1, $2) AS r', [seat.entity, asked]))[0].r as boolean;
          const held = seat.role !== null && RANK[seat.role] >= RANK[asked];
          const at = `${state}, ${seat.label}, asked ${asked}`;
          expect(got, `${at}: seat and not seat_locked`).toBe(held && unlocked);
          expect(got, `${at}: the ruled answer`).toBe(held && open(seat.label));
          const inSet = (await rowsAs(db, u.id, 'SELECT $1::uuid = ANY (app.role_entities($2)) AS r', [seat.entity, asked]))[0].r as boolean;
          expect(inSet, `${at}: role_entities agrees with has_role`).toBe(got);
        }
      }
    });
});

describe.skipIf(gate.skip)('AG-eq: an invalid role and a job marker (Addendum 6)', () => {
  it('an unknown or NULL role gives an empty array, as has_role gives false [red if: an unknown role ranks below every seat]', async () => {
    const u = await member(db);
    for (const role of ['admin', '', null]) {
      const r = (await rowsAs(db, u.id, 'SELECT app.role_entities($1)::text AS s, app.has_role($2, $1) AS h', [role, u.person]))[0];
      expect([r.s, r.h === true], String(role)).toEqual(['{}', false]);
    }
  });
  it('under a job marker both answer for the job\'s entity only [red if: role_entities has no job_entity rule]', async () => {
    const u = await member(db);
    const [a, b] = [(await company(db)).entity, (await company(db)).entity];
    seatAs(db, a, u.id, 'owner');
    seatAs(db, b, u.id, 'owner');
    const connection = seedConnection(db, a, u.id);
    const grant = seedGrant(db, a, connection);
    // the marker is the transaction's: entered as poly_worker, read back as the owner of the functions' caller set
    const c = new pgmod.Client({ connectionString: server().superUrl.replace(/\/[^/]*$/, `/${db}`) });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE poly_worker');
      await c.query({ text: 'SELECT app.enter_job($1, $2, $3, $4)', values: ['import_poll', a, connection, grant], queryMode: 'extended' });
      await c.query('RESET ROLE');
      const r = (await c.query({
        text: `SELECT app.role_entities('owner') = ARRAY[$1::uuid] AS only_a, app.has_role($1, 'owner') AS a, app.has_role($2, 'owner') AS b, app.has_role($3, 'owner') AS p`,
        values: [a, b, u.person], queryMode: 'extended',
      })).rows[0];
      expect(r).toEqual({ only_a: true, a: true, b: false, p: false });
    } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
  });
});

describe.skipIf(gate.skip)('T-audit: a locked owner reads none of the audit rows others wrote (Addendum 6)', () => {
  it('all three as an enrolled owner, none while locked, all three once enrolled again [red if: role_entities has no lock term, or the owner arm is gone]', async () => {
    const { entity, owner } = await company(db);
    const u = await member(db);
    seatAs(db, entity, u.id, 'owner');
    for (let i = 0; i < 3; i++) must(`INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind) VALUES ('${entity}', '${owner}', 'user', 'qa.audit')`, db);
    const read = async () => (await rowsAs(db, u.id, `SELECT id FROM public.audit_event WHERE entity_id = $1 AND kind = 'qa.audit'`, [entity])).length;
    expect(await read()).toBe(3);
    lockOnly(db, u.id);
    expect(await read()).toBe(0);
    enrolAgain(db, u.id);
    expect(await read()).toBe(3);
  });
});

describe.skipIf(gate.skip)('R8: second_step_required() holds a pending reset only', () => {
  it('false for an enrolled user and for a locked-only manager, true after a reset [red if: it still answers second_step_needed]', async () => {
    const u = await member(db);
    seatAs(db, business(db).entity, u.id, 'manager');
    const required = async () => (await rowsAs(db, u.id, 'SELECT app.second_step_required() AS r'))[0].r as boolean;
    expect(await required()).toBe(false);
    lockOnly(db, u.id);
    expect(await required()).toBe(false);
    enrolAgain(db, u.id);
    await operatorReset(db, u.email);
    expect(await required()).toBe(true);
  });
});

describe.skipIf(gate.skip)('R7: app.own_person_present() and provisionPerson', () => {
  it('a hidden own Person is present, provisionPerson answers personId null and inserts nothing; a user with none gets one [red if: provisionPerson inserts a second Person (23505)]', async () => {
    const { configure, close } = await import('../../packages/db/src/startup.ts');
    const { withSession } = await import('../../packages/db/src/index.ts');
    const { provisionPerson } = await import('../../packages/tenancy/src/index.ts');
    await close();
    configure({ app: dbEnv('poly_app', db), max: 2 });
    try {
      const u = await member(db);
      await operatorReset(db, u.email);
      expect(await count(u.id, 'entity', 'id', u.person), 'the Person is hidden').toBe(0);
      expect((await rowsAs(db, u.id, 'SELECT app.own_person_present() AS p'))[0].p).toBe(true);
      expect(await withSession(sessionWithHandle(db, u.id).handle, (tx) => provisionPerson(tx, 'Again'))).toEqual({ personId: null, created: false });
      expect(num(db, `SELECT count(*) FROM public.entity WHERE self_user_id = '${u.id}'`)).toBe(1);

      // Addendum 4: a pending reset and no Person yet: the one made is hidden at once.
      const bare = (await company(db)).owner;
      await operatorReset(db, val(db, `SELECT email FROM public."user" WHERE id = '${bare}'`));
      const provision = () => withSession(sessionWithHandle(db, bare).handle, (tx) => provisionPerson(tx, 'Bare'));
      expect(await provision()).toEqual({ personId: null, created: true });
      expect(await provision()).toEqual({ personId: null, created: false });
      expect(num(db, `SELECT count(*) FROM public.entity WHERE self_user_id = '${bare}'`)).toBe(1);

      const fresh = newUser(db).id;
      expect((await rowsAs(db, fresh, 'SELECT app.own_person_present() AS p'))[0].p).toBe(false);
      const made = await withSession(sessionWithHandle(db, fresh).handle, (tx) => provisionPerson(tx, 'New'));
      expect(made.created).toBe(true);
      expect(made.personId).toBe(val(db, `SELECT id FROM public.entity WHERE self_user_id = '${fresh}'`));
    } finally { await close(); }
  });
});

describe.skipIf(gate.skip)('T14: the worker skips a locked linker (R9)', () => {
  let jobs: string;
  let entity: string;
  let linker: Member;
  let connection: string;
  let st: typeof import('../../packages/db/src/startup.ts');
  const NEVER = { use: async () => { throw new Error('the fake source opens nothing'); } };
  beforeAll(async () => {
    jobs = cloneMigrated();
    entity = business(jobs).entity;
    linker = await member(jobs);
    seatAs(jobs, entity, linker.id, 'manager');
    connection = seedConnection(jobs, entity, linker.id);
    const { fakeAdapter } = await import('../../packages/import/src/fake.ts');
    for (const a of await fakeAdapter(NEVER as never).listAccounts({ enc: new Uint8Array(0), ciphertext: new Uint8Array(0), key_id: 'k1', alg_version: 1 }))
      seedAccount(jobs, entity, connection, a.ref, a.name);
    J.grants.set(connection, seedGrant(jobs, entity, connection));
    st = await import('../../packages/db/src/startup.ts');
    await st.close();
    st.configure({ app: dbEnv('poly_app', jobs), worker: dbEnv('poly_worker', jobs), max: 2 });
  });
  afterAll(async () => { await st?.close(); });

  const written = () => val(jobs, `SELECT (SELECT count(*) FROM public.raw_transaction) || '|' || (SELECT count(*) FROM public.import_batch) || '|' || (SELECT count(*) FROM public.raw_transaction_payload)`);
  const scheduled = async (): Promise<string[]> => (await (await import('../../packages/db/src/schedule.ts')).readSchedule()).map((r) => r.connectionId);
  let runs = 0;
  const poll = async () => {
    const lines: string[] = [];
    const log = { info: () => {}, warn: () => {}, error: (event: string) => lines.push(event) };
    const { importPoll } = await import('../../apps/worker/src/jobs/import-poll.ts');
    const { createAttemptLog } = await import('../../apps/worker/src/jobs/import-attempts.ts');
    // POLY-204 (R4, SC6): each run is its own tick, a day after the last, with its own attempt log, so an earlier run's batch or failed attempt
    // never makes a connection not due; what decides the targets here is the lock alone.
    return { result: await importPoll(log as never, new Date(Date.now() + ++runs * 86_400_000), createAttemptLog()), lines };
  };

  it('a reset after the job has entered: one failed target, one error line, nothing written, ingest tried once [red if: the lock does not reach the job marker, or the run retries]', async () => {
    expect(await scheduled(), 'scheduled while enrolled').toEqual([connection]);
    const before = written();
    J.ingested.length = 0;
    J.beforeIngest = async () => { await operatorReset(jobs, linker.email); };
    const { result, lines } = await poll();
    J.beforeIngest = null;
    expect(val(jobs, `SELECT count(*) FROM app.reset_code WHERE user_id = '${linker.id}'`), 'the fault fired').toBe('1');
    expect(result).toEqual({ targets: 1, polled: 0, failed: 1 });
    expect(lines).toEqual(['import_poll.target']);
    expect(J.ingested).toEqual([connection]);
    expect(written()).toBe(before);
  });

  it('the next run does not list the locked linker\'s connection; enrolled again it is listed and polls [red if: job_targets lists a locked linker (R9 reverted)]', async () => {
    expect(await scheduled()).toEqual([]);
    expect((await poll()).result).toEqual({ targets: 0, polled: 0, failed: 0 });
    enrolAgain(jobs, linker.id);
    expect(await scheduled()).toEqual([connection]);
    expect((await poll()).result).toEqual({ targets: 1, polled: 1, failed: 0 });
  });
});

describe.skipIf(gate.skip)('T15: the verifier and the purge role see the same with the owner locked (R10)', () => {
  it('verify_chain and every poly_purge read are identical before and after the lock [red if: a verifier or purge policy reads has_role or visible_entities]', async () => {
    const b = business(db);
    await seedBooks(db, b.entity, b.owner);
    const tables = must(`SELECT DISTINCT p.tablename FROM pg_policies p JOIN information_schema.columns c ON c.table_schema = p.schemaname AND c.table_name = p.tablename AND c.column_name = 'entity_id'
      WHERE p.schemaname = 'public' AND p.roles && ARRAY['poly_purge']::name[] AND p.cmd = 'SELECT' ORDER BY 1`, db).rows.map((r) => r[0]!);
    expect(tables.length).toBeGreaterThan(0);
    const verify = () => psqlMust(`SET ROLE poly_worker; SELECT verdict, coalesce(journal_number::text, ''), entries FROM app.verify_chain('${b.entity}')`, db).rows;
    const purge = () => tables.map((t) => `${t}:${psqlMust(`SET ROLE poly_purge; SELECT count(entity_id) FROM public.${t} WHERE entity_id = '${b.entity}'`, db).rows[0]![0]}`);
    const before = { verify: verify(), purge: purge() };
    expect(before.verify.length).toBeGreaterThan(0);
    lockOnly(db, b.owner);
    expect({ verify: verify(), purge: purge() }).toEqual(before);
  });
});

describe.skipIf(gate.skip)('T16: own membership rows of a locked entity are hidden (R4)', () => {
  it('the locked user reads no row of the locked seat, the landing entity is their own Person; enrolled, both rows and the newer seat [red if: membership_select keeps the unqualified own-row clause]', async () => {
    const { configure, close } = await import('../../packages/db/src/startup.ts');
    const { myLandingEntity } = await import('../../packages/auth/src/web.ts');
    await close();
    configure({ app: dbEnv('poly_app', db), max: 2 });
    try {
      const u = await member(db);
      const b = business(db);
      seatAs(db, b.entity, u.id, 'viewer');
      const mine = async () => (await rowsAs(db, u.id, 'SELECT entity_id FROM public.membership WHERE user_id = $1', [u.id])).map((r) => r.entity_id).sort();
      const landing = () => myLandingEntity(sessionWithHandle(db, u.id).handle);
      expect(await mine()).toEqual([u.person, b.entity].sort());
      expect(await landing()).toBe(b.entity);
      lockOnly(db, u.id);
      expect(await mine()).toEqual([u.person]);
      expect(await landing()).toBe(u.person);
      expect(await count(b.owner, 'membership', 'entity_id', b.entity), 'an enrolled owner still lists every member').toBe(2);
    } finally { await close(); }
  });
});

describe.skipIf(gate.skip)('T18: offers on a locked seat (R5, W4)', () => {
  it('my_offers drops the offer on a locked seat and keeps an invitation to a non-member [red if: my_offers has no lock term, or hides every offer from a locked user]', async () => {
    const seatOwner = business(db);
    const u = await member(db);
    seatAs(db, seatOwner.entity, u.id, 'viewer');
    const offer = await offered(db, seatOwner.owner, seatOwner.entity, u.id, 'manager');
    const other = business(db);
    const invite = await sent(db, other.owner, other.entity, u.email);
    const ids = async () => (await myOffers(db, u.id)).map((r) => r.id).sort();
    expect(await ids()).toEqual([offer.id, invite.id].sort());
    lockOnly(db, u.id);
    expect(await ids()).toEqual([invite.id]);
  });
});

describe.skipIf(gate.skip)('T19: a reset row means no second step (ruling §0.1)', () => {
  it('after the operator reset: second_step_at NULL and one reset row; after enrolment: neither [red if: enrolment leaves the reset row]', async () => {
    const u = await member(db);
    const state = () => val(db, `SELECT (u.second_step_at IS NULL)::text || '|' || (SELECT count(*) FROM app.reset_code r WHERE r.user_id = u.id) FROM public."user" u WHERE u.id = '${u.id}'`);
    await operatorReset(db, u.email);
    expect(state()).toBe('true|1');
    enrolAgain(db, u.id);
    expect(state()).toBe('false|0');
  });
});

describe.skipIf(gate.skip)('T20: own audit and notification rows of a locked entity are hidden (AD1)', () => {
  let u: Member;
  let twin: Member;
  let entity: string;
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    entity = business(db).entity;
    u = await member(db);
    twin = await member(db);
    seatAs(db, entity, u.id, 'owner');
    seatAs(db, entity, twin.id, 'viewer');
    for (const [who, user] of [['u', u.id], ['twin', twin.id]] as const) {
      for (const [where, e] of [['entity', `'${entity}'`], ['none', 'NULL']] as const) {
        ids[`${who}.audit.${where}`] = val(db, `INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind) VALUES (${e}, '${user}', 'user', 'qa.t20') RETURNING id`);
        ids[`${who}.notification.${where}`] = val(db, `INSERT INTO public.notification (entity_id, recipient_user_id, kind) VALUES (${e}, '${user}', 'qa.t20') RETURNING id`);
      }
    }
    lockOnly(db, u.id);
  });
  const seen = async (user: string, table: 'audit_event' | 'notification') =>
    (await rowsAs(db, user, `SELECT id FROM public.${table} WHERE kind = 'qa.t20'`)).map((r) => r.id).sort();

  it('audit_event: the locked owner sees the NULL-entity row only; the enrolled viewer sees both of their own [red if: audit_event_select has no seat_locked_self term]', async () => {
    expect(await seen(u.id, 'audit_event')).toEqual([ids['u.audit.none']]);
    expect(await seen(twin.id, 'audit_event')).toEqual([ids['twin.audit.entity'], ids['twin.audit.none']].sort());
  });
  it('notification: the locked user sees the NULL-entity row only; the enrolled viewer sees both [red if: notification_select has no seat_locked_self term]', async () => {
    expect(await seen(u.id, 'notification')).toEqual([ids['u.notification.none']]);
    expect(await seen(twin.id, 'notification')).toEqual([ids['twin.notification.entity'], ids['twin.notification.none']].sort());
  });
  it('a hidden notification cannot be marked read (0 rows), the NULL-entity one can; an enrolled member marks their entity row [red if: notification_update has no seat_locked_self term]', async () => {
    // Without a WHERE or RETURNING that needs SELECT, only the UPDATE policy's own USING decides which rows are touched.
    const mark = async (user: string, id: string) => {
      const c = await open(db, appSession(db, user, { fresh: false }));
      try {
        const n = (await c.q('UPDATE public.notification SET read_at = now() WHERE id = $1', [id])).rowCount;
        expect(await c.commit()).toBeNull();
        return n;
      } finally { await c.end(); }
    };
    expect(await mark(u.id, ids['u.notification.entity']!)).toBe(0);
    expect(val(db, `SELECT read_at IS NULL FROM public.notification WHERE id = '${ids['u.notification.entity']}'`)).toBe('t');
    expect(await mark(u.id, ids['u.notification.none']!)).toBe(1);
    expect(await mark(twin.id, ids['twin.notification.entity']!)).toBe(1);
  });
  it('the notification_update policy itself carries the lock term [red if: the term is on SELECT alone]', () => {
    expect(val(db, `SELECT qual FROM pg_policies WHERE tablename = 'notification' AND policyname = 'notification_update'`)).toContain('seat_locked_self');
  });
});

describe.skipIf(gate.skip)('T21: my_offer_by_token names no locked entity (AD2)', () => {
  it('the link of an accepted invitation gives no row to the locked claimer, one joined_entity row once enrolled [red if: the second branch has no lock term]', async () => {
    const b = business(db);
    const u = await member(db);
    seatAs(db, b.entity, u.id, 'viewer');
    const s = await sent(db, b.owner, b.entity, `t21-${u.id.slice(0, 8)}@qa.test`);
    must(`UPDATE public.invitation SET claimed_user_id = '${u.id}', claimed_at = now(), consented_at = now(), accepted_at = now() WHERE id = '${s.id}'`, db);
    const token = arm(db, s.id);
    expect(await byToken(db, u.id, token)).toEqual([{ id: null, joined_entity: b.entity }]);
    lockOnly(db, u.id);
    expect(await byToken(db, u.id, token)).toEqual([]);
  });
});

const TWO_ARGUMENT = ['app.seat_locked(uuid, uuid)', 'app.reset_pending(uuid)', 'app.own_person_exempt(uuid, uuid)'];
const canExecute = (database: string): string[] =>
  ['poly_app', 'poly_worker', 'poly_journal', 'public'].flatMap((role) => TWO_ARGUMENT
    .filter((f) => must(`SELECT has_function_privilege('${role}', '${f}', 'EXECUTE')`, database).rows[0]![0] === 't')
    .map((f) => `${role}:${f}`));

describe.skipIf(gate.skip)('T22: no login role executes the forms that name another user (AD3)', () => {
  it('false for poly_app, poly_worker and PUBLIC on all three, and for poly_journal on all but seat_locked(uuid, uuid) (the one ruled exception, ruling §3.5); a planted grant is found [red if: a grant is added, or PUBLIC is not revoked]', () => {
    for (const f of TWO_ARGUMENT) expect(val(db, `SELECT to_regprocedure('${f}') IS NOT NULL`), f).toBe('t');
    // The one ruled exception: poly_journal executes the two-argument seat_locked, for the feed definers' own role check (ruling §3.5 line 142; seceng SC8). Nobody else does.
    expect(canExecute(db)).toEqual(['poly_journal:app.seat_locked(uuid, uuid)']);
    const own = cloneMigrated();
    must('GRANT EXECUTE ON FUNCTION app.reset_pending(uuid) TO poly_app', own);
    expect(canExecute(own)).toEqual(['poly_app:app.reset_pending(uuid)', 'poly_journal:app.seat_locked(uuid, uuid)']);
  });
});
