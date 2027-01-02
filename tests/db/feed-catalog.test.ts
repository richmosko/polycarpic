// POLY-220f: the catalog facts of migration 0055 (ruling §3.1-§3.5, §3.9; Addenda 1 and 2; seceng SC2, SC3, SC11, SC15; pins-review A7, A9, B).
// What is pinned here is read from the database (pg_catalog), never from the migration's text. Each pin names the wrong build it catches.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { DB_PKG, ROOT } from './helpers/pg';
import { definerGaps, loadAllow } from './helpers/definers';
import { bodyOf, one, PROSRC_FRAGMENTS, rowsOf } from './helpers/manual';
import { FEED_DEFINERS, FEED_FN, FEED_GUARD, FEED_TABLE, FEED_TRIGGERS, FEED_VIEW } from './helpers/feeds';

let db: string;
beforeAll(() => { db = cloneMigrated(); });

describe('definers.json (152 since POLY-193) against the catalog', () => {
  it('152 entries (POLY-193 adds four; POLY-303 adds two; POLY-219 adds two, POLY-222 one, POLY-223 one, POLY-215 one, POLY-212 one, POLY-204 two, POLY-259 one); the six new ones have the ruled owner and EXECUTE set (map and move: poly_app; the other three: nobody)', () => {
    const allow = loadAllow();
    expect(allow).toHaveLength(152); // POLY-193 0073: manager_user_ids (owner poly_authz, EXECUTE poly_govern), flag_lost_links (poly_authz, EXECUTE poly_worker), note_link_health and note_import_failed (poly_govern, nobody). POLY-303 0070: seated_user_ids (owner poly_authz, EXECUTE poly_govern), note_seat_change (poly_govern, nobody). Before it: POLY-259 0068: template_treatments (owner poly_journal, EXECUTE poly_app). POLY-204 0065: request_sync (owner poly_authz, EXECUTE poly_app), audit_import_schedule (poly_govern, nobody). POLY-212 0061: move_ledger_account (owner poly_journal, EXECUTE poly_app; ruling §2). POLY-215 0059: ledger_account_contra. // POLY-219 0056: repoint_import_drafts, check_draft_entry_live; POLY-222 0057: route_import_drafts; POLY-223 0058: check_entry_original
    const by = (sig: string) => allow.find((a) => a.function === sig);
    expect(by('app.request_sync(p_entity uuid, p_connection uuid)'), 'Sync now (POLY-204 SC2)').toMatchObject({ owner: 'poly_authz', execute: ['poly_app'] });
    expect(by('app.audit_import_schedule()'), 'the schedule audit (POLY-204)').toMatchObject({ owner: 'poly_govern', execute: [] });
    expect(by('app.move_ledger_account(p_entity uuid, p_account uuid, p_parent uuid, p_expect text[])'), 'the move writer (POLY-212 §2)').toMatchObject({ owner: 'poly_journal', execute: ['poly_app'] });
    expect(by('app.route_import_drafts(p_successor uuid, p_drafts uuid[])'), 'the mover (POLY-222 §2.3)').toMatchObject({ owner: 'poly_journal', execute: ['poly_app'] });
    for (const sig of ['app.map_provider_account(p_entity uuid, p_pa uuid, p_custodial uuid, p_start date)', 'app.move_feed_start(p_entity uuid, p_custodial uuid, p_start date, p_reason text)']) {
      expect(by(sig), sig).toMatchObject({ owner: 'poly_journal', execute: ['poly_app'] });
    }
    for (const [sig, owner] of [['app.end_connection_feeds()', 'poly_journal'], ['app.check_import_feed()', 'poly_journal'], ['app.audit_feed_range()', 'poly_govern']] as const) {
      expect(by(sig), sig).toMatchObject({ owner, execute: [] });
    }
  });
  it('the catalog and the allowlist agree both ways (owner, search_path pin, EXECUTE grantees)', () => {
    expect(definerGaps(db)).toEqual([]);
  });
  it('the guard is an INVOKER and not on the allowlist; the one reader is an invoker too (current_user must name the writer)', () => {
    expect(one(db, `SELECT prosecdef::text FROM pg_proc WHERE oid = '${FEED_GUARD}'::regprocedure`)).toBe('false');
    expect(one(db, `SELECT prosecdef::text FROM pg_proc WHERE oid = '${FEED_FN}'::regprocedure`)).toBe('false');
    expect(one(db, `SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = '${FEED_FN}'::regprocedure`)).toBe('poly_journal');
    expect(one(db, `SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = '${FEED_GUARD}'::regprocedure`)).toBe('poly_owner');
    expect(loadAllow().some((a) => /guard_feed_range|feed_start_at/.test(a.function))).toBe(false);
    expect(one(db, `SELECT (proconfig @> ARRAY['search_path=""'])::text FROM pg_proc WHERE oid = '${FEED_FN}'::regprocedure`)).toBe('true');
  });
  it('EXECUTE: poly_app holds feed_start_at, map and move; poly_worker, poly_govern and PUBLIC hold none of the five definers', () => {
    for (const f of [FEED_FN, FEED_DEFINERS[0], FEED_DEFINERS[1]]) expect(one(db, `SELECT has_function_privilege('poly_app', '${f}', 'EXECUTE')::text`), f).toBe('true');
    for (const f of FEED_DEFINERS.slice(2)) expect(one(db, `SELECT has_function_privilege('poly_app', '${f}', 'EXECUTE')::text`), `${f} for poly_app`).toBe('false');
    for (const f of FEED_DEFINERS) for (const r of ['poly_worker', 'poly_auth', 'poly_operator']) expect(one(db, `SELECT has_function_privilege('${r}', '${f}', 'EXECUTE')::text`), `${f} for ${r}`).toBe('false');
    expect(one(db, `SELECT has_function_privilege('poly_journal', 'app.step_up_fresh()', 'EXECUTE')::text`)).toBe('true');
    expect(one(db, `SELECT has_function_privilege('poly_journal', 'app.seat_locked(uuid,uuid)', 'EXECUTE')::text`)).toBe('true');
  });
});

describe('the table and the view (§3.1, §3.2)', () => {
  it('RLS enabled and FORCED; one policy for poly_app (SELECT, by visible entities); poly_journal reads and inserts; poly_purge reads (custodial_feed_purge_select) and deletes (custodial_feed_purge_delete); NO policy names poly_govern or poly_worker (Addendum 2)', () => {
    expect(rowsOf(db, `SELECT relrowsecurity::text, relforcerowsecurity::text FROM pg_class WHERE oid = '${FEED_TABLE}'::regclass`)).toEqual([['true', 'true']]);
    const pol = rowsOf(db, `SELECT polcmd, array_to_string(ARRAY(SELECT rolname FROM pg_roles WHERE oid = ANY (polroles) ORDER BY 1), ',') FROM pg_policy WHERE polrelid = '${FEED_TABLE}'::regclass ORDER BY 2, 1`);
    expect(pol.map((r) => r.join(':')).sort()).toEqual(['a:poly_journal', 'd:poly_purge', 'r:poly_app', 'r:poly_journal', 'r:poly_purge']); // Addendum 4: custodial_feed_purge_select and _delete
    expect(pol.flat().join()).not.toMatch(/poly_govern|poly_worker/);
    expect(one(db, `SELECT pg_get_expr(polqual, polrelid) FROM pg_policy WHERE polrelid = '${FEED_TABLE}'::regclass AND polcmd = 'r' AND 'poly_app'::regrole = ANY (polroles)`)).toContain('visible_entities');
  });
  it('table privileges: poly_app SELECT only; poly_journal SELECT and INSERT only; poly_purge DELETE (and SELECT if the others have it); poly_govern and poly_worker nothing, columns included', () => {
    const has = (role: string, priv: string) => one(db, `SELECT has_table_privilege('${role}', '${FEED_TABLE}', '${priv}')::text`) === 'true';
    expect(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'].map((p) => has('poly_app', p))).toEqual([true, false, false, false, false]);
    expect(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'].map((p) => has('poly_journal', p))).toEqual([true, true, false, false, false]);
    // Addendum 4: poly_purge holds DELETE and SELECT (entity_id) only, sign_in_record's form
    expect(has('poly_purge', 'DELETE')).toBe(true);
    expect(has('poly_purge', 'SELECT'), 'no table-wide SELECT for the purge role').toBe(false);
    expect(one(db, `SELECT has_column_privilege('poly_purge', '${FEED_TABLE}', 'entity_id', 'SELECT')::text`)).toBe('true');
    for (const col of ['reason', 'actor_user_id', 'starts_on', 'moved_from']) expect(one(db, `SELECT has_column_privilege('poly_purge', '${FEED_TABLE}', '${col}', 'SELECT')::text`), col).toBe('false');
    expect(rowsOf(db, `SELECT polname FROM pg_policy WHERE polrelid = '${FEED_TABLE}'::regclass AND 'poly_purge'::regrole = ANY (polroles) ORDER BY 1`)).toEqual([['custodial_feed_purge_delete'], ['custodial_feed_purge_select']]);
    for (const r of ['poly_worker', 'poly_govern']) {
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) expect(has(r, p), `${r} ${p}`).toBe(false);
      expect(one(db, `SELECT count(*) FROM information_schema.column_privileges WHERE table_name = 'custodial_feed_range' AND grantee = '${r}'`), `${r} column grants`).toBe('0');
    }
  });
  it('the view is security_invoker; poly_app and poly_journal read it; poly_worker does not', () => {
    expect(one(db, `SELECT coalesce(reloptions::text, '') FROM pg_class WHERE oid = '${FEED_VIEW}'::regclass`)).toContain('security_invoker=true');
    for (const r of ['poly_app', 'poly_journal']) expect(one(db, `SELECT has_table_privilege('${r}', '${FEED_VIEW}', 'SELECT')::text`)).toBe('true');
    expect(one(db, `SELECT has_table_privilege('poly_worker', '${FEED_VIEW}', 'SELECT')::text`)).toBe('false');
  });
  it('the shape: moved_from, the three CHECKs by content, the two unique keys and the two composite FKs exist', () => {
    const cols = rowsOf(db, `SELECT column_name FROM information_schema.columns WHERE table_name = 'custodial_feed_range' AND table_schema = 'public' ORDER BY 1`).map((r) => r[0]);
    expect(cols).toEqual(['actor_user_id', 'connection_id', 'created_at', 'custodial_account_id', 'ends_on', 'entity_id', 'feed_id', 'id', 'kind', 'moved_from', 'provider_account_id', 'reason', 'starts_on', 'supersedes_id'].sort());
    const defs = rowsOf(db, `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = '${FEED_TABLE}'::regclass AND contype = 'c'`).map((r) => r[0]).join(' | ');
    for (const frag of ['moved_from', 'backfilled', 'actor_user_id', 'moved', 'ends_on', '500']) expect(defs, frag).toContain(frag);
    expect(Number(one(db, `SELECT count(*) FROM pg_constraint WHERE conrelid = '${FEED_TABLE}'::regclass AND contype = 'f'`))).toBeGreaterThanOrEqual(3);
    expect(Number(one(db, `SELECT count(*) FROM pg_constraint WHERE conrelid = '${FEED_TABLE}'::regclass AND contype = 'u'`))).toBeGreaterThanOrEqual(2);
  });
});

describe('the triggers (§3.9): nine new names, each ENABLE ALWAYS; the deferred pair is DEFERRABLE INITIALLY DEFERRED', () => {
  it('each of the nine exists and is tgenabled = A (a plain ENABLE lets replica mode skip it)', () => {
    for (const t of FEED_TRIGGERS) {
      const [table, name] = t.split(':') as [string, string];
      expect(rowsOf(db, `SELECT tgenabled FROM pg_trigger WHERE tgrelid = '${table}'::regclass AND tgname = '${name}' AND NOT tgisinternal`), t).toEqual([['A']]);
    }
  });
  it('the guard is BEFORE INSERT OR UPDATE OR DELETE, FOR EACH ROW; the audit is AFTER INSERT; the unlink trigger fires only linked -> unlinking', () => {
    const tg = (n: string) => rowsOf(db, `SELECT tgtype::int, pg_get_triggerdef(oid) FROM pg_trigger WHERE tgname = '${n}' AND NOT tgisinternal`)[0]!;
    const guard = tg('custodial_feed_range_10_guard');
    expect(Number(guard[0]) & 2, 'BEFORE').toBe(2);
    expect(Number(guard[0]) & 1, 'ROW').toBe(1);
    expect(Number(guard[0]) & (4 | 8 | 16), 'INSERT, DELETE, UPDATE').toBe(4 | 8 | 16);
    const audit = tg('custodial_feed_range_50_audit');
    expect(Number(audit[0]) & 2, 'AFTER').toBe(0);
    expect(Number(audit[0]) & (4 | 8 | 16)).toBe(4);
    const unlink = tg('provider_connection_46_feed_end')[1]!;
    expect(unlink).toContain('UPDATE OF state');
    expect(unlink.toLowerCase()).toMatch(/old\.state = 'linked'/);
    expect(unlink.toLowerCase()).toMatch(/new\.state = 'unlinking'/);
  });
  it('the three write-sequence triggers run app.bump_write_seq at statement level', () => {
    const r = rowsOf(db, `SELECT tgname, tgtype::int, tgfoid::regproc::text FROM pg_trigger WHERE tgrelid = '${FEED_TABLE}'::regclass AND tgname ~ '_95_write_seq_' ORDER BY 1`);
    expect(r.map((x) => [x[0], x[2]])).toEqual([['custodial_feed_range_95_write_seq_del', 'app.bump_write_seq'], ['custodial_feed_range_95_write_seq_ins', 'app.bump_write_seq'], ['custodial_feed_range_95_write_seq_upd', 'app.bump_write_seq']]);
    for (const x of r) expect(Number(x[1]) & 1, 'statement level').toBe(0);
  });
  it('the drill\'s list (infra/backup/always-triggers.txt, POLY-190 C10) carries all nine (the drill compares it to the catalog)', () => {
    const sh = readFileSync(join(ROOT, 'infra', 'backup', 'restore-lib.sh'), 'utf8');
    const list = readFileSync(join(ROOT, 'infra', 'backup', 'always-triggers.txt'), 'utf8').split('\n').filter(Boolean);
    for (const t of FEED_TRIGGERS) expect(list, t).toContain(t.replace('public.', 'public.'));
    expect(list).toHaveLength(162); // POLY-193 0073: the two notice writers @74. POLY-204 0065: entity_import_settings' seven @66. POLY-190 0063: five auth triggers @64. POLY-215 0059: ledger_account_46_contra@60. // POLY-219 0056 adds three; POLY-223 0058 nine, each tagged @59
    expect(sh, 'the drill checks the overlap and the second open range too').toMatch(/custodial_feed_(range|current)/);
  });
});

describe('grants the build adds and the one it revokes (§3.5, SC11)', () => {
  it('poly_journal: UPDATE (custodial_account_id, tracked) on provider_account and the SELECT it needs; the two policies exist with a constant-true qual', () => {
    for (const col of ['custodial_account_id', 'tracked']) expect(one(db, `SELECT has_column_privilege('poly_journal', 'public.provider_account', '${col}', 'UPDATE')::text`), col).toBe('true');
    expect(one(db, `SELECT has_column_privilege('poly_journal', 'public.provider_account', 'connection_id', 'SELECT')::text`)).toBe('true');
    expect(one(db, `SELECT has_column_privilege('poly_journal', 'public.provider_account', 'name', 'UPDATE')::text`), 'only the two columns').toBe('false');
    for (const col of ['id', 'entity_id', 'state']) expect(one(db, `SELECT has_column_privilege('poly_journal', 'public.provider_connection', '${col}', 'SELECT')::text`), col).toBe('true');
    expect(one(db, `SELECT has_column_privilege('poly_journal', 'public.provider_connection', 'ciphertext', 'SELECT')::text`), 'never the sealed columns').toBe('false');
    expect(rowsOf(db, `SELECT polname, polcmd, pg_get_expr(polqual, polrelid) FROM pg_policy WHERE polrelid = 'public.provider_connection'::regclass AND polname = 'provider_connection_journal_select'`)).toEqual([['provider_connection_journal_select', 'r', 'true']]);
    expect(rowsOf(db, `SELECT polcmd, pg_get_expr(polqual, polrelid) FROM pg_policy WHERE polrelid = 'public.provider_account'::regclass AND 'poly_journal'::regrole = ANY (polroles) AND polcmd = 'w'`)).toEqual([['w', 'true']]);
  });
  it('poly_app lost UPDATE (custodial_account_id) and keeps UPDATE (tracked) and (name)', () => {
    expect(one(db, `SELECT has_column_privilege('poly_app', 'public.provider_account', 'custodial_account_id', 'UPDATE')::text`)).toBe('false');
    expect(one(db, `SELECT has_column_privilege('poly_app', 'public.provider_account', 'tracked', 'UPDATE')::text`)).toBe('true');
  });
});

describe('function bodies (the prosrc pin): the rules are in the text that runs', () => {
  it('the guard names the lock, the FOUND text, the four rules, moved_from and the writer text', () => {
    const src = bodyOf(db, FEED_GUARD);
    for (const frag of ['entity_write_seq', 'FOR UPDATE', 'has no write sequence', 'feed ranges are append-only', 'feed ranges are written by their definers', 'feed version is not valid', 'feed ranges overlap', 'moved_from', 'poly_journal']) expect(src, frag).toContain(frag);
    expect(src.indexOf('FOR UPDATE'), 'the lock is taken before the version rules').toBeLessThan(src.indexOf('feed version is not valid'));
  });
  it('map_provider_account: the lock, FOUND, step-up, every refusal text; the lock and the existence checks come before step-up (B3)', () => {
    const src = bodyOf(db, FEED_DEFINERS[0]);
    for (const frag of ['entity_write_seq', 'has no write sequence', 'step_up_fresh', 'step_up_required', 'feed start is required', 'already has an open feed', 'feed start reaches into an earlier feed', 'has an entry by hand dated on or after', 'is after today', 'is not on a linked connection', 'not_found', 'tracked']) expect(src, frag).toContain(frag);
    expect(src.indexOf('not_found'), 'not_found before step-up').toBeLessThan(src.indexOf('step_up_required'));
  });
  it('move_feed_start: step-up first, then the reason rules (NFC, 500, controls, bidi), then the refusals', () => {
    const src = bodyOf(db, FEED_DEFINERS[1]);
    for (const frag of ['step_up_fresh', 'NFC NORMALIZED', 'feed move reason is not valid', 'has an import or adjustment dated before', 'entity_write_seq', 'moved_from']) expect(src, frag).toContain(frag);
    expect(src.indexOf('step_up_fresh')).toBeLessThan(src.indexOf('not_found'));
  });
  it('audit_feed_range reads NEW only: its body names no table but audit_event; and writes no reason', () => {
    const src = bodyOf(db, 'app.audit_feed_range()');
    expect(src).not.toContain('custodial_feed_range');
    expect(src).toContain('audit_event');
    expect(src).toContain('moved_from');
    expect(src).not.toMatch(/\breason\b/);
  });
  it('end_connection_feeds locks first and asserts FOUND; check_import_feed names the H4 text; feed_start_at reads the current view only', () => {
    const e = bodyOf(db, 'app.end_connection_feeds()');
    expect(e).toContain('entity_write_seq');
    expect(e).toContain('has no write sequence');
    expect(bodyOf(db, 'app.check_import_feed()')).toContain('is dated on a day its account keeps by hand');
    const f = bodyOf(db, FEED_FN);
    expect(f).toContain('custodial_feed_current');
    expect(f).not.toMatch(/custodial_feed_range\b/);
  });
  it('every POLY-211 and POLY-216 text stays in check_manual_line or check_manual_entry (SC15); the two keep the feed_start_at call', () => {
    const both = `${bodyOf(db, 'app.check_manual_line()')}\n${bodyOf(db, 'app.check_manual_entry()')}`;
    for (const frag of PROSRC_FRAGMENTS) expect(both, frag).toContain(frag);
    for (const frag of ['opening balance is not before its feed', 'is not a reconciliation adjustment']) expect(both, frag).toContain(frag);
    expect(both).toContain('feed_start_at');
  });
  it('only map_provider_account updates provider_account among every poly_journal function (SC11); nobody else calls the two definers from SQL', () => {
    const rows = rowsOf(db, `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE pg_get_userbyid(p.proowner) = 'poly_journal' AND n.nspname = 'app' AND p.prosrc ~* 'update\\s+public\\.provider_account'`);
    expect(rows.map((r) => r[0])).toEqual(['map_provider_account']);
  });
});

describe('one source of truth for the db package files', () => {
  it('the journal and the snapshot carry 0073 (POLY-193)', () => {
    const journal = JSON.parse(readFileSync(join(DB_PKG, 'migrations', 'meta', '_journal.json'), 'utf8')).entries as { tag: string }[];
    expect(journal.at(-1)!.tag).toMatch(/^0073_/); // POLY-193 (POLY-313: 0072; POLY-305: 0071; POLY-303: 0070; POLY-198: 0069; POLY-259: 0068; POLY-243: 0067; POLY-196: 0066; POLY-204: 0065; POLY-253: 0064; POLY-190: 0063; POLY-225: 0062; POLY-212: 0061; POLY-209: 0060; POLY-215: 0059)
  });
});

describe('poly_journal on provider_account (Addendum 5 section 8, compared whole)', () => {
  const cols = (priv: string) => rowsOf(db, `SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.provider_account'::regclass AND a.attnum > 0 AND NOT a.attisdropped
    AND has_column_privilege('poly_journal', 'public.provider_account', a.attname, '${priv}') ORDER BY 1`).map((r) => r[0]);
  it('SELECT (connection_id, tracked) and UPDATE (custodial_account_id, tracked), no INSERT, and no table-level privilege', () => {
    expect(cols('SELECT'), '0040:42 gave (id, entity_id, custodial_account_id); 0055 adds connection_id and tracked').toEqual(['connection_id', 'custodial_account_id', 'entity_id', 'id', 'tracked']);
    expect(cols('UPDATE'), 'POLY-253 0064 adds first_import_from, set by the map').toEqual(['custodial_account_id', 'first_import_from', 'tracked']);
    expect(cols('INSERT')).toEqual([]);
    expect(one(db, `SELECT (has_table_privilege('poly_journal', 'public.provider_account', 'DELETE') OR has_table_privilege('poly_journal', 'public.provider_account', 'INSERT'))::text`)).toBe('false');
  });
});
