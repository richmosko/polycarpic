// POLY-109c: who can write the chain, who can read the ledger for the verifier, and poly_verify's exact reach (architect-ruling.md §2, §5.3,
// addendum 3(a); seceng H1–H4, H7, H28, R5). Every refusal asserts SQLSTATE and message, beside a case the same role or row passes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must, psql } from './helpers/pg';
import { ID, expectRefused, ledgerFixture, postEntry, runAs, scratchEntity, seedAccounts, tombstone, type LedgerFx } from './helpers/ledger';
import { chainOf } from './helpers/chain';
import { grantSnapshot } from './helpers/grants';

let f: LedgerFx;
const O = ID.owner;
let seq = 0;
const APPEND = 'journal rows are append-only';
const noTruncate = (t: string) => `TRUNCATE on ${t} is not permitted`;
const denied = (t: string) => `permission denied for table ${t}`;
const rls = (t: string) => `new row violates row-level security policy for table "${t}"`;
const one = (sql: string) => must(sql, f.db).rows[0]![0]!;

/** A fresh Business with `postings` chained entries. */
async function chained(postings = 1): Promise<{ e: string; ids: string[] }> {
  const e = await scratchEntity(f, O);
  const a = seedAccounts(f.db, e, String(++seq));
  const ids: string[] = [];
  for (let i = 0; i < postings; i++) ids.push(await f.tenant(O, (tx) => postEntry(f, tx, e, [{ account: a.cash, amount: '1.0000' }, { account: a.sales, amount: '-1.0000' }])));
  return { e, ids };
}
const rowsFor = (e: string) => Number(one(`SELECT count(*) FROM public.journal_chain WHERE entity_id = '${e}'`));

beforeAll(async () => {
  f = await ledgerFixture();
  const a = seedAccounts(f.db, f.S.entity, 'g');
  await f.tenant(O, (tx) => postEntry(f, tx, f.S.entity, [{ account: a.cash, amount: '1.0000' }, { account: a.sales, amount: '-1.0000' }]));
});
afterAll(async () => { await f?.close(); });

describe('journal_chain: the exact privileges and policies (H1)', () => {
  it('RLS is enabled and forced, and PUBLIC holds nothing', () => {
    expect(must(`SELECT relrowsecurity::text, relforcerowsecurity::text FROM pg_class WHERE oid = 'public.journal_chain'::regclass`, f.db).rows).toEqual([['true', 'true']]);
    expect(one(`SELECT count(*) FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = 'public.journal_chain'::regclass AND a.grantee = 0`)).toBe('0');
  });
  // One set over every poly_ role, so a role added later with any write fails here.
  it('every poly role\'s table privilege on journal_chain, compared as one set', () => {
    const got = must(`SELECT r.rolname, string_agg(p, ' ' ORDER BY p) FROM pg_roles r, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
      WHERE r.rolname LIKE 'poly\\_%' AND has_table_privilege(r.rolname, 'public.journal_chain', p) GROUP BY 1 ORDER BY 1`, f.db).rows;
    expect(got).toEqual([
      ['poly_app', 'SELECT'],
      ['poly_backup', 'SELECT'],
      ['poly_journal', 'INSERT SELECT'],
      ['poly_owner', 'DELETE INSERT REFERENCES SELECT TRIGGER TRUNCATE UPDATE'],
      ['poly_purge', 'DELETE SELECT'],
      ['poly_verify', 'SELECT'],
    ]);
    // POLY-110 Addendum G3 (RV4): column-level privileges on journal_chain are exactly poly_govern's SELECT on four columns
    expect(must(`SELECT x.grantee::regrole::text || ' ' || a.attname || ' ' || x.privilege_type FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) x WHERE a.attrelid = 'public.journal_chain'::regclass ORDER BY 1`, f.db).rows.map((r) => r[0]))
      .toEqual(['poly_govern alg_version SELECT', 'poly_govern entity_id SELECT', 'poly_govern entry_hash SELECT', 'poly_govern journal_number SELECT']);
  });
  it('the policies are exactly the seven ruled (the six, and poly_govern\'s select for begin_export, POLY-110 RV4)', () => {
    const got = must(`SELECT policyname, cmd, array_to_string(roles, ',') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'journal_chain' ORDER BY 1`, f.db).rows;
    expect(got).toEqual([
      ['journal_chain_govern_select', 'SELECT', 'poly_govern'],
      ['journal_chain_journal_insert', 'INSERT', 'poly_journal'],
      ['journal_chain_journal_select', 'SELECT', 'poly_journal'],
      ['journal_chain_purge_delete', 'DELETE', 'poly_purge'],
      ['journal_chain_purge_select', 'SELECT', 'poly_purge'],
      ['journal_chain_select', 'SELECT', 'poly_app'],
      ['journal_chain_verify_select', 'SELECT', 'poly_verify'],
    ]);
  });
  it('the columns carry no default, so nothing is filled in for a caller (H8, H21)', () => {
    const got = must(`SELECT column_name, data_type, is_nullable, coalesce(column_default, '') FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'journal_chain' ORDER BY ordinal_position`, f.db).rows;
    expect(got).toEqual([
      ['entity_id', 'uuid', 'NO', ''], ['journal_number', 'bigint', 'NO', ''], ['entry_id', 'uuid', 'NO', ''],
      ['prev_hash', 'bytea', 'NO', ''], ['entry_hash', 'bytea', 'NO', ''], ['alg_version', 'smallint', 'NO', ''],
    ]);
  });
  it('a viewer reads the entity\'s links; a non-member reads none of them', async () => {
    const read = (uid: string) => f.tenant(uid, async (tx) => (await f.q(tx, 'SELECT count(*)::int AS n FROM public.journal_chain WHERE entity_id = $1', [f.S.entity]))[0].n as number);
    expect(await read(ID.viewer)).toBe(1);
    expect(await read(ID.outsider)).toBe(0);
  });
  it('poly_journal moves exactly three columns of the counter, and no login role writes it', () => {
    const cols = must(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.entity_journal_counter'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege('poly_journal', a.attrelid, a.attnum, 'UPDATE') ORDER BY 1`, f.db).rows.map((r) => r[0]);
    expect(cols).toEqual(['head_hash', 'head_number', 'last_number']);
    expect(one(`SELECT count(*) FROM pg_roles r, unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE']) p WHERE r.rolname LIKE 'poly\\_%' AND r.rolcanlogin
      AND (has_table_privilege(r.rolname, 'public.entity_journal_counter', p) OR (p IN ('INSERT','UPDATE') AND has_any_column_privilege(r.rolname, 'public.entity_journal_counter', p)))`)).toBe('0');
  });
});

describe('no login role writes the chain (H2), and the refusal behind each grant', () => {
  const ROW = () => `('${f.S.entity}', 999, gen_random_uuid(), decode(repeat('00', 32), 'hex'), decode(repeat('11', 32), 'hex'), 2)`; // POLY-223: version 2, so the version guard admits it and the policy answers
  const WRITES: [string, string, () => string, string][] = [
    ['INSERT', 'INSERT', () => `INSERT INTO public.journal_chain VALUES ${ROW()}`, rls('journal_chain')],
    ['UPDATE', 'UPDATE', () => `UPDATE public.journal_chain SET entry_hash = prev_hash`, APPEND],
    ['DELETE', 'DELETE', () => `DELETE FROM public.journal_chain`, APPEND],
    ['TRUNCATE', 'TRUNCATE', () => `TRUNCATE public.journal_chain`, noTruncate('journal_chain')],
  ];
  for (const role of ['poly_app', 'poly_worker']) {
    for (const [label, priv, sql, behind] of WRITES) {
      it(`${role} ${label}: permission denied; with the privilege planted (rolled back): "${behind}"`, () => {
        expectRefused(runAs(f.db, role, sql()), '42501', denied('journal_chain'), 'by grant');
        expectRefused(psql(`BEGIN; GRANT ${priv}, SELECT ON public.journal_chain TO ${role}; SET LOCAL ROLE ${role}; ${sql()}; ROLLBACK;`, f.db), '42501', behind, 'behind the grant');
      });
    }
  }
});

describe('append-only for every role (H3)', () => {
  const FORMS: [string, string][] = [
    [`UPDATE public.journal_chain SET entry_hash = prev_hash`, APPEND],
    [`DELETE FROM public.journal_chain`, APPEND],
    [`TRUNCATE public.journal_chain`, noTruncate('journal_chain')],
    [`TRUNCATE public.journal_chain CASCADE`, noTruncate('journal_chain')],
    [`TRUNCATE public.journal_entry CASCADE`, noTruncate('journal_entry')],
  ];
  const WHO: [string, string | null, boolean][] = [['poly_owner', 'poly_owner', false], ['superuser', null, false], ['superuser in replica mode', null, true]];
  for (const [who, role, replica] of WHO) {
    it(`${who}: UPDATE, DELETE and every TRUNCATE form are refused, and the rows stay`, () => {
      const before = chainOf(f.db, f.S.entity);
      expect(before.length).toBeGreaterThan(0);
      for (const [sql, text] of FORMS) expectRefused(runAs(f.db, role, sql, { replica }), '42501', text, sql);
      expect(chainOf(f.db, f.S.entity)).toEqual(before);
    });
  }
  it('the triggers are ENABLE ALWAYS and use the ledger\'s functions', () => {
    const got = must(`SELECT tgname, tgfoid::regproc::text, tgenabled FROM pg_trigger WHERE tgrelid = 'public.journal_chain'::regclass AND NOT tgisinternal ORDER BY 1`, f.db).rows;
    expect(got).toEqual([
      ['journal_chain_05_refuse', 'app.refuse_journal_statement', 'A'],
      ['journal_chain_10_version', 'app.chain_version_guard', 'A'], // POLY-223 §2.5
      ['journal_chain_90_append_only', 'app.refuse_journal_row', 'A'],
      ['journal_chain_91_no_truncate', 'app.refuse_truncate', 'A'],
      // POLY-110 Addendum G3 (D1): the three write-sequence triggers
      ['journal_chain_95_write_seq_del', 'app.bump_write_seq', 'A'],
      ['journal_chain_95_write_seq_ins', 'app.bump_write_seq', 'A'],
      ['journal_chain_95_write_seq_upd', 'app.bump_write_seq', 'A'],
    ]);
  });
});

describe('the purge crossing (H4): poly_purge deletes a tombstoned entity\'s links only', () => {
  it('tombstoned: the delete succeeds; live: refused; spanning both: refused whole; INSERT: permission denied', async () => {
    const dead = await chained(2);
    const live = await chained(1);
    tombstone(f.db, dead.e);
    expectRefused(runAs(f.db, 'poly_purge', `DELETE FROM public.journal_chain WHERE entity_id = '${live.e}'`), '42501', APPEND, 'live');
    expectRefused(runAs(f.db, 'poly_purge', `DELETE FROM public.journal_chain WHERE entity_id IN ('${dead.e}', '${live.e}')`), '42501', APPEND, 'spanning');
    expect([rowsFor(dead.e), rowsFor(live.e)]).toEqual([2, 1]);
    const r = runAs(f.db, 'poly_purge', `DELETE FROM public.journal_chain WHERE entity_id = '${dead.e}'`);
    expect(r.ok, r.err).toBe(true);
    expect([rowsFor(dead.e), rowsFor(live.e)]).toEqual([0, 1]);
    expectRefused(runAs(f.db, 'poly_purge', `INSERT INTO public.journal_chain VALUES ('${live.e}', 9, gen_random_uuid(), decode(repeat('00', 32), 'hex'), decode(repeat('11', 32), 'hex'), 1)`), '42501', denied('journal_chain'), 'insert');
  });
});

describe('poly_journal stays a trigger owner (H7)', () => {
  it('every poly_journal function is a SECURITY DEFINER trigger function with no dynamic SQL and no EXECUTE for PUBLIC', () => {
    const got = must(`SELECT p.oid::regprocedure::text, p.prorettype::regtype::text, p.prosecdef::text, (p.prosrc ~* '\\mEXECUTE\\M')::text,
        EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)::text
      FROM pg_proc p WHERE p.proowner = 'poly_journal'::regrole ORDER BY 1`, f.db).rows;
    expect(got.map((r) => r[0])).toEqual(expect.arrayContaining(['app.chain_entry()', 'app.journal_line_chain_guard()']));
    // 0034's period-lock seam is the one function that is not a trigger: an invoker function the stamp calls, executable by nobody else.
    const SEAM = 'app.posting_date_allowed(uuid,date)';
    expect(got.filter((r) => r[0] === SEAM)).toEqual([[SEAM, 'boolean', 'false', 'false', 'false']]);
    // POLY-65 S36: the one poly_journal definer that is not a trigger; its EXECUTE is held by no login role (gate-check's definers list pins that).
    const SEED = 'app.apply_chart_template(uuid,text,text)'; // POLY-209 ruling §1.6: 0060's signature
    expect(got.filter((r) => r[0] === SEED)).toEqual([[SEED, 'void', 'true', 'false', 'false']]);
    // POLY-210 §4: the remove definer is the second poly_journal definer that is not a trigger (poly_app executes it; the role check is inside).
    const REMOVE = 'app.remove_ledger_account(uuid,uuid)';
    expect(got.filter((r) => r[0] === REMOVE).length).toBe(1);
    // POLY-220 (ruling §3.2, §3.5): the feed reader is an invoker SQL function; the map and the move are definers poly_app calls (the role and step-up checks are inside). None has dynamic SQL, none is PUBLIC's.
    const READER = 'app.feed_start_at(uuid,uuid,date)';
    expect(got.filter((r) => r[0] === READER)).toEqual([[READER, 'date', 'false', 'false', 'false']]);
    const FEED_DEFINERS = ['app.map_provider_account(uuid,uuid,uuid,date)', 'app.move_feed_start(uuid,uuid,date,text)'];
    expect(got.filter((r) => r[0] === FEED_DEFINERS[0])).toEqual([[FEED_DEFINERS[0], 'void', 'true', 'false', 'false']]);
    expect(got.filter((r) => r[0] === FEED_DEFINERS[1])).toEqual([[FEED_DEFINERS[1], 'date', 'true', 'false', 'false']]); // the move returns the stored start
    // POLY-222 ruling §2.3: the draft mover is a definer poly_app calls (session, role and draft checks inside); no dynamic SQL, not PUBLIC's.
    const MOVER = 'app.route_import_drafts(uuid,uuid[])';
    expect(got.filter((r) => r[0] === MOVER)).toEqual([[MOVER, 'integer', 'true', 'false', 'false']]);
    // POLY-212 ruling §2: the move writer is a definer poly_app calls (manager check inside); no dynamic SQL, not PUBLIC's.
    const MOVE = 'app.move_ledger_account(uuid,uuid,uuid,text[])';
    expect(got.filter((r) => r[0] === MOVE)).toEqual([[MOVE, 'record', 'true', 'false', 'false']]);
    // POLY-259: the template's treatment codes, a definer poly_app calls. It reads system data by key and nothing of an entity, so it has no caller check; no dynamic SQL, not PUBLIC's.
    const TREATMENTS = 'app.template_treatments(uuid,text)';
    expect(got.filter((r) => r[0] === TREATMENTS)).toEqual([[TREATMENTS, 'text[]', 'true', 'false', 'false']]);
    const NOT_TRIGGERS = [SEAM, SEED, REMOVE, READER, ...FEED_DEFINERS, MOVER, MOVE, TREATMENTS];
    // seceng SC15 (@ 481b8c2e): the poly_journal functions poly_app can execute are exactly the four definers and the feed reader (an invoker, POLY-220),
    // so a callable function added later fails here, a trigger included.
    expect(must(`SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.proowner = 'poly_journal'::regrole AND has_function_privilege('poly_app', p.oid, 'EXECUTE') ORDER BY 1`, f.db).rows.map((r) => r[0]))
      .toEqual([READER, ...FEED_DEFINERS, REMOVE, MOVER, MOVE, TREATMENTS].sort());
    expect(got.filter((r) => !NOT_TRIGGERS.includes(r[0] as string) && (r[1] !== 'trigger' || r[2] !== 'true' || r[3] !== 'false' || r[4] !== 'false'))).toEqual([]);
  });
  it('after the migration the two chain functions are attached to their own table only, and a direct call fails', () => {
    const got = must(`SELECT tgfoid::regprocedure::text, tgrelid::regclass::text, tgname FROM pg_trigger WHERE tgfoid::regproc::text IN ('app.chain_entry', 'app.journal_line_chain_guard') ORDER BY 1`, f.db).rows;
    expect(got).toEqual([
      ['app.chain_entry()', 'journal_entry', 'journal_entry_50_chain'],
      ['app.journal_line_chain_guard()', 'journal_line', 'journal_line_15_chain_guard'],
    ]);
    for (const fn of ['chain_entry', 'journal_line_chain_guard']) expectRefused(runAs(f.db, null, `SELECT app.${fn}()`), '0A000', 'trigger functions can only be called as triggers', fn);
  });
});

describe('the worker reads no ledger; only it calls the verifier (H28)', () => {
  for (const t of ['journal_entry', 'journal_line', 'journal_chain', 'entity_journal_counter']) {
    it(`poly_worker: SELECT on ${t} is permission denied`, () => {
      expectRefused(runAs(f.db, 'poly_worker', `SELECT 1 FROM public.${t}`), '42501', denied(t), t);
    });
  }
  it('poly_worker executes verify_targets and verify_chain; poly_app and poly_auth cannot', () => {
    const ok = runAs(f.db, 'poly_worker', `SELECT * FROM app.verify_targets(); SELECT * FROM app.verify_chain('${f.S.entity}')`);
    expect(ok.ok, ok.err).toBe(true);
    for (const role of ['poly_app', 'poly_auth']) {
      expectRefused(runAs(f.db, role, 'SELECT * FROM app.verify_targets()'), '42501', 'permission denied for function verify_targets', role);
      expectRefused(runAs(f.db, role, `SELECT * FROM app.verify_chain('${f.S.entity}')`), '42501', 'permission denied for function verify_chain', role);
    }
  });
  it('the two functions are poly_verify\'s, with the pinned settings of §4.2', () => {
    const got = must(`SELECT p.oid::regprocedure::text, pg_get_userbyid(p.proowner), p.prosecdef::text, array_to_string(p.proconfig, '|')
      FROM pg_proc p WHERE p.proname IN ('verify_chain', 'verify_targets', 'chain_entry') AND p.pronamespace = 'app'::regnamespace ORDER BY 1`, f.db).rows;
    const SET = 'search_path=""|TimeZone=UTC|DateStyle=ISO, YMD|IntervalStyle=postgres|bytea_output=hex';
    expect(got).toEqual([
      ['app.chain_entry()', 'poly_journal', 'true', SET],
      ['app.verify_chain(uuid)', 'poly_verify', 'true', SET],
      ['app.verify_targets()', 'poly_verify', 'true', SET],
    ]);
  });
});

// §5.3 column by column, with addendum 3(a): `user` is a column grant, no policy.
describe('poly_verify holds exactly its ruled grants', () => {
  const sel = (o: string) => `poly_verify column ${o} [SELECT]`;
  const ins = (o: string) => `poly_verify column ${o} [INSERT]`;
  const WANT = [
    ...['journal_entry', 'journal_line', 'journal_chain', 'entity_journal_counter', 'journal_entry_original'].map((t) => `poly_verify table public.${t} [SELECT]`), // POLY-223: + the link table
    'poly_verify table app.tx_identity [SELECT]', // POLY-110 J1: recheck_export reads its own transaction's marker (the policy's own-xid predicate is pinned in 07_identity_marker)
    ...['id', 'name', 'purged_at'].map((c) => sel(`public.entity.${c}`)),
    ...['entity_id', 'user_id', 'role'].map((c) => sel(`public.membership.${c}`)),
    ...['id', 'email'].map((c) => sel(`public.user.${c}`)),
    'poly_verify column public.audit_event.entity_id [INSERT SELECT]',
    'poly_verify column public.audit_event.kind [INSERT SELECT]',
    sel('public.audit_event.created_at'), ins('public.audit_event.actor'), ins('public.audit_event.payload'),
    ...['entity_id', 'recipient_user_id', 'kind', 'payload'].map((c) => ins(`public.notification.${c}`)),
    ...['user_id', 'kind', 'to_address', 'payload'].map((c) => ins(`app.mail_outbox.${c}`)),
    'poly_verify schema app [USAGE]', 'poly_verify schema public [USAGE]',
    'poly_verify membership granted to poly_migrator [set]',
  ].sort();
  it('tables, columns, schemas and membership', () => {
    expect(grantSnapshot(f.db, ['poly_verify']).filter((l) => !l.startsWith('poly_verify routine '))).toEqual(WANT);
  });
  it('the role is NOLOGIN, NOBYPASSRLS, member of nothing, and owns the two functions and nothing else', () => {
    expect(must(`SELECT rolcanlogin::text, rolbypassrls::text, rolsuper::text, rolcreaterole::text, rolcreatedb::text FROM pg_roles WHERE rolname = 'poly_verify'`, f.db).rows).toEqual([['false', 'false', 'false', 'false', 'false']]);
    expect(one(`SELECT count(*) FROM pg_auth_members WHERE member = 'poly_verify'::regrole`)).toBe('0');
    expect(one(`SELECT count(*) FROM pg_class WHERE relowner = 'poly_verify'::regrole`)).toBe('0');
    expect(must(`SELECT oid::regprocedure::text FROM pg_proc WHERE proowner = 'poly_verify'::regrole ORDER BY 1`, f.db).rows.map((r) => r[0])).toEqual(['app.recheck_export(uuid,bigint,text)', 'app.verify_chain(uuid)', 'app.verify_targets()']); // POLY-110 G3: + recheck_export
  });
});

// R5 (§14.19): the role's reach is no wider than what the function writes. Direct inserts as poly_verify, each rolled back.
describe('poly_verify cannot write outside what the verifier writes (R5)', () => {
  const as = (sql: string) => psql(`BEGIN; SET LOCAL ROLE poly_verify; ${sql}; ROLLBACK;`, f.db);
  const audit = (entity: string, actor: string, kind: string) => `INSERT INTO public.audit_event (entity_id, actor, kind, payload) VALUES (${entity}, '${actor}', '${kind}', '{}')`;
  const notice = (entity: string, user: string, kind = 'ledger.chain_break') => `INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES ('${entity}', '${user}', '${kind}', '{}')`;
  const mail = (user: string, to: string, entity: string, kind = 'ledger_chain_break') => `INSERT INTO app.mail_outbox (user_id, kind, to_address, payload) VALUES ('${user}', '${kind}', '${to}', '{"entity_id": "${entity}"}')`;
  const passes = (sql: string) => { const r = as(sql); expect(r.ok, r.err).toBe(true); };

  it('audit_event: only actor system, the two ledger kinds, with an entity', () => {
    const e = `'${f.S.entity}'`;
    passes(audit(e, 'system', 'ledger.chain_verified'));
    passes(audit(e, 'system', 'ledger.chain_break'));
    expectRefused(as(audit(e, 'user', 'ledger.chain_break')), '42501', rls('audit_event'), 'actor');
    expectRefused(as(audit(e, 'system', 'entity.created')), '42501', rls('audit_event'), 'kind');
    expectRefused(as(audit('NULL', 'system', 'ledger.chain_break')), '42501', rls('audit_event'), 'no entity');
    for (const col of ['actor_user_id', 'subject_user_id']) {
      expectRefused(as(`INSERT INTO public.audit_event (entity_id, actor, kind, ${col}) VALUES (${e}, 'system', 'ledger.chain_break', '${O}')`), '42501', denied('audit_event'), col);
    }
  });
  it('notification: only to an owner of that entity, only this kind', () => {
    passes(notice(f.S.entity, O));
    expectRefused(as(notice(f.S.entity, ID.viewer)), '42501', rls('notification'), 'viewer');
    expectRefused(as(notice(f.S.entity, ID.manager)), '42501', rls('notification'), 'manager');
    expectRefused(as(notice(f.S.entity, ID.outsider)), '42501', rls('notification'), "another entity's owner");
    expectRefused(as(notice(f.S.entity, O, 'invitation')), '42501', rls('notification'), 'kind');
  });
  it('mail_outbox: only an owner\'s own address, for an entity that user owns, only this kind', () => {
    passes(mail(O, 'o@qa.test', f.S.entity));
    expectRefused(as(mail(O, 'evil@qa.test', f.S.entity)), '42501', rls('mail_outbox'), 'another address');
    expectRefused(as(mail(O, 'x@qa.test', f.S.entity)), '42501', rls('mail_outbox'), "another user's address");
    expectRefused(as(mail(ID.viewer, 'v@qa.test', f.S.entity)), '42501', rls('mail_outbox'), 'not an owner');
    expectRefused(as(mail(O, 'o@qa.test', f.S.otherEntity)), '42501', rls('mail_outbox'), "an entity they do not own");
    expectRefused(as(mail(O, 'o@qa.test', 'not-a-uuid')), '42501', rls('mail_outbox'), 'a payload that is no uuid matches nothing and raises nothing else');
    expectRefused(as(mail(O, 'o@qa.test', f.S.entity, 'password_changed')), '42501', rls('mail_outbox'), 'kind');
  });
  it('no write on the ledger or the chain, and no UPDATE or DELETE on what it inserts', () => {
    expectRefused(as(`INSERT INTO public.journal_chain VALUES ('${f.S.entity}', 9, gen_random_uuid(), decode(repeat('00', 32), 'hex'), decode(repeat('11', 32), 'hex'), 1)`), '42501', denied('journal_chain'));
    expectRefused(as(`UPDATE public.entity_journal_counter SET head_number = head_number`), '42501', denied('entity_journal_counter'));
    expectRefused(as(`DELETE FROM public.audit_event`), '42501', denied('audit_event'));
    expectRefused(as(`UPDATE public.notification SET read_at = now()`), '42501', denied('notification'));
    expectRefused(as(`DELETE FROM app.mail_outbox`), '42501', denied('mail_outbox'));
  });
  // A column grant on `user` and nothing wider there (addendum 3(a) item 1).
  it('on `user` it reads id and email only', () => {
    passes('SELECT id, email FROM public."user"');
    expectRefused(as('SELECT name FROM public."user"'), '42501', denied('user'), 'name');
    expectRefused(as(`UPDATE public."user" SET email = email`), '42501', denied('user'), 'update');
  });
});
