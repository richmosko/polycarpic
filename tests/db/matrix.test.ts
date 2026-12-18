// POLY-84 criterion 10 (ruling R5) and POLY-62 ruling R6/R7: the SECURITY §4.2.1 permission matrix as data. Rows activate as
// their tables (and required functions) land; after POLY-62 exactly six are active, after POLY-107 eight (the two journal tables and the counter land), pinned by id. The probes run in
// tenancy.test.ts, which owns the seeded fixture. A table that lands without a probe fails here; a table no row names and
// no reviewed list covers fails here too (reverse coverage).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, migrateCli } from './helpers/api';
import { activeRows, checkProbe, coverageGaps, exemptions, loadMatrix, missingProbes, validate, type MatrixRow } from './helpers/matrix';
import { ROOT, must } from './helpers/pg';

let db: string;
const row = (over: Partial<MatrixRow>): MatrixRow => ({
  id: 'canary', action: 'canary action', tables: ['public.qa_canary_rls'], cells: { viewer: 'deny', manager: 'allow', owner: 'allow' }, probe: null, ...over,
});
// POLY-107: post-split-group-correct goes active with journal_entry and journal_line; journal-counter-read is the new row for entity_journal_counter.
// POLY-64 adds read-raw-payload, upload-csv-ofx, link-connection and map-linked-account (provider_account); unlink-connection and relink-token wait on functions POLY-194 builds (K16).
const ACTIVE_AFTER_POLY_107 = ['audit-event-read', 'co-owner-remove-demote', 'entity-metadata', 'journal-chain-read', 'journal-counter-read','link-connection', 'map-linked-account', 'member-remove-demote-self', 'membership-invite-raise', 'post-split-group-correct', 'read-membership-list', 'read-raw-payload', 'unlink-connection', 'upload-csv-ofx', // POLY-194: unlink-connection goes active with app.unlink_connection
  'read-drafts-rules', 'draft-write', 'chart-rules-edit', // POLY-191 addendum 12
  'read-tax-tags', 'write-chart-system-tables', 'read-chart-templates', // POLY-65 (S5, S19, S23)
  'export-books', 'recheck-books', // POLY-110 (seceng A8 as amended): active with a probe
  'read-feed-ranges', // POLY-220: the feed ranges and their current view, a select probe on each
  'sync-now', 'import-schedule', // POLY-204: app.request_sync and entity_import_settings, each with a probe
].sort();

beforeAll(() => {
  db = freshDb();
  expect(migrateCli(db, REAL_MIGRATIONS).code).toBe(0);
});

describe('the §4.2.1 matrix data (criterion 10)', () => {
  it('every row of packages/tenancy/permission-matrix.json is well formed: unique ids, complete legal cells, real table names, probes that name every table', () => {
    const m = loadMatrix();
    expect(m.rows.length).toBeGreaterThan(0);
    expect(validate(m.rows)).toEqual([]);
  });

  // Mutation: any of the five rows' probe set back to null, or a typo in one of its table names, turns this red.
  it('exactly the twenty-four rows of POLY-62, POLY-107, POLY-64, POLY-191, POLY-110, POLY-194, POLY-65, POLY-220 and POLY-204 are active, and none lacks a probe; founder-transfer waits for its function (its column does not exist yet)', () => {
    const { rows } = loadMatrix();
    const { active, inactive, unresolved } = activeRows(db, rows);
    console.info(`permission matrix: ${active.length} active, ${inactive.length} inactive of ${rows.length}`);
    for (const id of inactive) console.info(`  inactive ${id}: ${unresolved[id].join(', ')}`);
    expect(missingProbes(active)).toEqual([]);
    expect(active.map((r) => r.id).sort()).toEqual(ACTIVE_AFTER_POLY_107);
    expect(unresolved['founder-transfer']).toEqual(['app.transfer_founder']);
    expect(unresolved['relink-token'], 'K16: relink waits for its function').toEqual(['app.relink_connection']);
    expect(unresolved['read-books'], 'read-books names ledger_account, not BetterAuth\'s public.account').not.toContain('public.account');
  });

  // Mutation: delete an `unlisted` entry, or rename a row's table to a misspelling, and the table shows up uncovered.
  it('reverse coverage: every real relation is named by a row, the exemption list or the unlisted list', () => {
    const m = loadMatrix();
    expect(coverageGaps(db, m.rows, m.unlisted ?? [], exemptions())).toEqual([]);
    expect(m.unlisted?.map((u) => u.table).sort()).toEqual(['app.connection_request', 'app.credential_public_key', 'app.email_challenge', 'app.enrolment_grant', 'app.entity_write_seq', 'app.export_begun', 'app.instance_setting', 'app.job_grant', 'app.mail_outbox', 'app.method_hold', 'app.reset_code', 'app.second_step_streak', 'app.session_handle', 'app.sign_in_record', 'app.step_up_challenge', 'app.step_up_pending', 'app.step_up_totp', 'app.tx_identity', 'public.entity_type', 'public.notification']);
    // ruling N4: the cover for an unlisted table is its per-table cross-tenant test in tenancy.test.ts. POLY-147: the identity
    // marker is not role-scoped, so its cover is the K1 test in identity-marker.test.ts (one transaction sees only its own row).
    // Red-if: that test is deleted or renamed, or the table is unlisted-with-no-cover. The rule stays strict for the other two.
    const read = (f: string) => readFileSync(join(ROOT, 'tests', 'db', f), 'utf8');
    const COVER: Record<string, { file: string; needle: (t: string) => string; why: string }> = {
      'app.connection_request': { file: 'import-connection-request.test.ts', needle: () => 'no login role holds any privilege on app.connection_request', why: 'the no-privilege test in import-connection-request.test.ts (POLY-194 T12)' },
      'app.credential_public_key': { file: 'credential-keys.test.ts', needle: () => 'poly_app reads the table and writes nothing', why: 'the grants test in credential-keys.test.ts (POLY-205 KP11)' },
      'app.email_challenge': { file: 'second-step-challenge.test.ts', needle: () => 'a code is six digits, stored as sha256', why: 'the code-storage and read-privilege test in second-step-challenge.test.ts' },
      'app.enrolment_grant': { file: 'second-step-challenge.test.ts', needle: () => 'a right code mints exactly one open grant', why: 'the grant test in second-step-challenge.test.ts' },
      'app.entity_write_seq': { file: 'export-definers.test.ts', needle: () => 'no login role holds any privilege on app.entity_write_seq or app.export_begun', why: 'the no-privilege test in export-definers.test.ts (POLY-110 Addendum F)' },
      'app.export_begun': { file: 'export-definers.test.ts', needle: () => 'no login role holds any privilege on app.entity_write_seq or app.export_begun', why: 'the no-privilege test in export-definers.test.ts (POLY-110 Addendum F)' },
      'app.instance_setting': { file: 'offers.test.ts', needle: () => 'no poly login role writes app.instance_setting', why: 'the no-write test in offers.test.ts (POLY-174 R1.1)' },
      'app.job_grant': { file: 'import-grants.test.ts', needle: () => 'holds no privilege on any column and no table privilege', why: 'the no-privilege test in import-grants.test.ts (POLY-64 K4)' },
      'app.method_hold': { file: 'auth-method-hold.test.ts', needle: () => 'no login role holds SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES or TRIGGER on either table', why: 'the no-privilege test in auth-method-hold.test.ts (POLY-137 R3.1)' },
      'app.mail_outbox': { file: 'auth-method-hold.test.ts', needle: () => 'no login role holds SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES or TRIGGER on either table', why: 'the no-privilege test in auth-method-hold.test.ts (POLY-137 R3.1)' },
      'app.reset_code': { file: 'second-step-reset.test.ts', needle: () => 'no runtime login role holds any privilege on app.reset_code', why: 'the no-privilege test in second-step-reset.test.ts (POLY-169 R9)' },
      'app.session_handle': { file: 'session-handle-attach.test.ts', needle: () => 'R1 no login role has any privilege on app.session_handle', why: 'the no-privilege test in session-handle-attach.test.ts (POLY-153 R1)' },
      'app.sign_in_record': { file: 'sign-in-record.test.ts', needle: () => 'effective: no INSERT, UPDATE, DELETE, TRUNCATE for any of the six login roles', why: 'the no-privilege test in sign-in-record.test.ts (POLY-149 R3)' },
      'app.second_step_streak': { file: 'second-step-lock.test.ts', needle: () => 'the streak table: no statement as any login role', why: 'the no-privilege test in second-step-lock.test.ts (POLY-149 R2)' },
      'app.step_up_challenge': { file: 'step-up-reauth.test.ts', needle: () => 'the step-up tables: no privilege for any login role', why: 'the no-privilege test in step-up-reauth.test.ts (POLY-150 Addendum 3 A3)' },
      'app.step_up_pending': { file: 'step-up-reauth.test.ts', needle: () => 'the step-up tables: no privilege for any login role', why: 'the no-privilege test in step-up-reauth.test.ts (POLY-150 Addendum 3 A3.3)' },
      'app.step_up_totp': { file: 'step-up-reauth.test.ts', needle: () => 'the step-up tables: no privilege for any login role', why: 'the no-privilege test in step-up-reauth.test.ts (POLY-150 Addendum 3 A3.4)' },
      'app.tx_identity': { file: 'identity-marker.test.ts', needle: () => 'K1 readers see only their own transaction', why: 'the K1 own-row test in identity-marker.test.ts' },
    };
    for (const u of m.unlisted ?? []) {
      const c = COVER[u.table] ?? { file: 'tenancy.test.ts', needle: (t: string) => `['${t}',`, why: 'a cross-tenant case in tenancy.test.ts' };
      expect(read(c.file), `${u.table} needs ${c.why}`).toContain(c.needle(u.table));
    }
  });

  it('canary: an uncovered table, a misspelled row table, a stale unlisted entry and a matrix table on the exemption list are each reported', () => {
    must(`CREATE TABLE public.qa_canary_cov (id int)`, db);
    try {
      const m = loadMatrix();
      const ex = exemptions();
      expect(coverageGaps(db, m.rows, m.unlisted ?? [], ex)).toEqual(['public.qa_canary_cov: in no matrix row, no unlisted entry and not exempt']);
      const typo = m.rows.map((r) => ({ ...r, tables: r.tables.map((t) => (t === 'public.audit_event' ? 'public.audit_evnt' : t)) }));
      expect(coverageGaps(db, typo, [...(m.unlisted ?? []), { table: 'public.qa_canary_cov', reason: 'canary' }], ex))
        .toEqual(['public.audit_event: in no matrix row, no unlisted entry and not exempt']);
      expect(coverageGaps(db, m.rows, [...(m.unlisted ?? []), { table: 'public.qa_canary_cov', reason: 'canary' }, { table: 'public.qa_canary_gone', reason: 'stale' }], ex))
        .toEqual(['public.qa_canary_gone: unlisted entry names no real table']);
      const onList = m.rows.map((r) => (r.id === 'audit-event-read' ? { ...r, tables: ['public.session'] } : r));
      expect(coverageGaps(db, onList, m.unlisted ?? [], ex)).toContain('public.session: exempt table is named by a matrix row');
    } finally {
      must(`DROP TABLE public.qa_canary_cov`, db);
    }
  });

  // POLY-64 (seceng, security-review.md "The fresh probe flag"): `fresh` holds step-up constant for a probe, so it may only appear on a row whose note
  // names step-up. Otherwise it would quietly make a probe pass on a row that should not need one, or mask a missing step-up requirement.
  it('the active rows carrying a fresh probe are exactly [export-books, link-connection, unlink-connection], all naming step-up  [red if: fresh is put on another row, or a step-up row loses it]', () => {
    const { rows } = loadMatrix();
    const { active } = activeRows(db, rows);
    const withFresh = active.filter((r) => (r.probe ?? []).some((p) => p.fresh === true)).map((r) => r.id).sort();
    const stepUp = active.filter((r) => /step-up/.test(r.note ?? '')).map((r) => r.id).sort();
    expect(stepUp, 'every fresh row names step-up in its note').toEqual(expect.arrayContaining(withFresh));
    expect(withFresh).toEqual(['export-books', 'link-connection', 'unlink-connection']);
  });

  it('canary: a row whose table exists but has no probe fails activation; with a probe it passes; a missing table, a missing function or db:false stays inactive', () => {
    must(`CREATE TABLE public.qa_canary_rls (id int)`, db);
    try {
      const probe = [{ op: 'select' as const, table: 'public.qa_canary_rls', sql: 'select 1' }];
      const rows = [
        row({ id: 'landed-no-probe' }),
        row({ id: 'landed-with-probe', probe }),
        row({ id: 'not-yet', tables: ['public.qa_canary_missing'] }),
        row({ id: 'no-db', tables: [], db: false }),
        row({ id: 'half-landed', tables: ['public.qa_canary_rls', 'public.qa_canary_missing'] }),
        row({ id: 'needs-fn', requires: ['app.qa_canary_missing_fn'] }),
        row({ id: 'has-fn', requires: ['app.has_role'] }),
      ];
      const { active, inactive, unresolved } = activeRows(db, rows);
      expect(active.map((r) => r.id)).toEqual(['landed-no-probe', 'landed-with-probe', 'has-fn']);
      expect(inactive).toEqual(['not-yet', 'no-db', 'half-landed', 'needs-fn']);
      expect(unresolved).toEqual({ 'not-yet': ['public.qa_canary_missing'], 'no-db': ['(db:false)'], 'half-landed': ['public.qa_canary_missing'], 'needs-fn': ['app.qa_canary_missing_fn'] });
      expect(missingProbes(active)).toEqual(['landed-no-probe: table landed without its matrix probe', 'has-fn: table landed without its matrix probe']);
    } finally {
      must(`DROP TABLE public.qa_canary_rls`, db);
    }
  });

  it('canary: the validator rejects a duplicate id, a missing cell, an illegal cell, a db:false row that names tables, a table no probe names and an own cell without ownSql', () => {
    expect(validate([row({ id: 'a' }), row({ id: 'a' })])).toEqual(['a: duplicate id']);
    expect(validate([row({ cells: { viewer: 'deny', manager: 'allow' } as MatrixRow['cells'] })])).toEqual(['canary: cell owner is missing or illegal']);
    expect(validate([row({ cells: { viewer: 'maybe', manager: 'allow', owner: 'allow' } as unknown as MatrixRow['cells'] })])).toEqual(['canary: cell viewer is missing or illegal']);
    expect(validate([row({ db: false, note: 'n' })])).toEqual(['canary: tables is empty exactly when db is false']);
    expect(validate([row({ tables: [] })])).toEqual(['canary: tables is empty exactly when db is false']);
    expect(validate([row({ tables: [], db: false })])).toEqual(['canary: a db:false row needs a note saying why']);
    expect(validate([row({ id: 'Bad_Id' })])).toEqual(['Bad_Id: id is not kebab-case']);
    const p = { op: 'select' as const, table: 'public.other', sql: 'select 1' };
    expect(validate([row({ probe: [p] })])).toEqual(['canary: table public.qa_canary_rls is named by no probe entry']);
    expect(validate([row({ cells: { viewer: 'own', manager: 'allow', owner: 'allow' }, probe: [{ ...p, table: 'public.qa_canary_rls' }] })])).toEqual(['canary: probe 0 needs ownSql, the row has an own cell']);
    expect(validate([row({ requires: ['nofunction'] })])).toEqual(['canary: requires must list schema.function names']);
  });

  it('canary (Addendum G1): db true with no tables and no definer is refused; a definer row needs db true, a probe, and every probe calling that function; a good definer row passes', () => {
    const fn = { op: 'select' as const, table: 'app.begin_export', sql: 'SELECT * FROM app.begin_export(:entity)' };
    const good = row({ tables: [], definer: 'app.begin_export', probe: [fn] });
    expect(validate([good])).toEqual([]);
    expect(validate([row({ tables: [] })])).toEqual(['canary: tables is empty exactly when db is false']);
    expect(validate([row({ ...good, probe: [{ ...fn, sql: 'SELECT * FROM app.recheck_export(:entity)' }] })])).toEqual(['canary: probe 0 must call app.begin_export and name it as its table']);
    expect(validate([row({ ...good, db: false, note: 'n' })])).toEqual(['canary: a definer row must have db true']);
    expect(validate([row({ ...good, probe: null })])).toEqual(['canary: a definer row needs a probe']);
  });

  it('canary (Addendum G2): P0001 not_found is a denial; P0001 boom is not, nor is any other code; the not-denial is reported', async () => {
    const fx = { users: { viewer: 'v', manager: 'm', owner: 'o', outsider: 'x' }, entity: 'e', otherEntity: 'f' } as any;
    const r = row({ tables: [], definer: 'app.begin_export', cells: { viewer: 'deny', manager: 'deny', owner: 'deny' } });
    const p = { op: 'update' as const, table: 'app.begin_export', sql: 'SELECT 1', actors: ['viewer' as const] };
    const out = (error: string, message: string) => async () => ({ error, message, rows: 0 });
    expect(await checkProbe('unused', r, p, fx, out('P0001', 'not_found'))).toEqual([]);
    expect(await checkProbe('unused', r, p, fx, out('42501', 'step_up_required'))).toEqual([]);
    expect(await checkProbe('unused', r, p, fx, out('P0001', 'boom'))).toEqual(['canary update app.begin_export as viewer: wanted a denial, got P0001']);
    expect(await checkProbe('unused', r, p, fx, out('22023', 'x'))).toHaveLength(1);
  });
});
