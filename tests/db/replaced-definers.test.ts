// POLY-190 seceng S7 (the 0052 lesson): 0063 replaces app.check_manual_line (latest body 0055:459), app.ledger_account_lifecycle (0052:352) and
// app.ledger_account_shape (0061:17, seceng S6). Every RAISE text of the prior bodies, read here by hand from those migrations, is in the live body,
// and each function keeps its definer, search_path, owner and grants. The pin is green on the old bodies too; it is shown red on a copy with one branch
// deleted, in a rolled-back transaction. Titles end [red if: <fault>].
import { describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must, psql } from './helpers/pg';

/** Hand-read from 0055:459-560. The quote in "account's" is matched in either spelling (dollar-quoted or doubled). */
const MANUAL_LINE = [
  'journal entry % is a reversal and carries a hand-entry marker',
  'journal entry % does not mirror %',
  "journal entry % has a line outside its account's currency",
  'journal line posts to account %, which takes no postings',
  'journal line posts to account % on a day its feed covers',
  'journal entry % is not a reconciliation adjustment',
  'journal entry % is not an opening balance',
];
/** Hand-read from 0052:352-396. */
const LIFECYCLE = [
  'ledger account % is a system or custodial account; it cannot be made inactive',
  'ledger account % has active sub-accounts; it cannot be made inactive',
  'ledger account % holds a balance; it cannot be made inactive',
];
/** Hand-read from 0061:17-235 (every distinct text; v_msg is the row policy's text). */
const SHAPE = [
  'ledger account % cannot move under account %',
  'ledger account % cannot move under itself or an account beneath it',
  'ledger account % cannot sit under account %',
  "ledger account % class % differs from its parent's class %",
  'ledger account % is a custodial account and cannot be contra',
  'ledger account % is a system or custodial account; it cannot be moved',
  'ledger account % is nested too deep',
  'ledger account % is under a contra account and must be contra too',
  'ledger account % nature class does not match its place in the chart',
  'ledger account % normal side does not follow its class',
  'ledger account % number % does not fit under account %',
  'ledger account % parent is not visible',
  'ledger account % renumbered outside a move',
  'ledger account % tax tag % does not belong to its group',
  'ledger account % under a category group needs a tax tag',
];
/** POLY-305: app.my_notices(), replaced by 0070 and 0071. Every condition of its 0043 body (0043:314-352), read here by hand; spaces are folded. */
const MY_NOTICES = [
  "JOIN public.invitation i ON i.id::text = n.payload ->> 'invitation_id'",
  'JOIN public.entity e ON e.id = i.entity_id AND e.purged_at IS NULL',
  'WHERE n.recipient_user_id = app.current_user_id()',
  "n.kind IN ('invitation.joined', 'invitation.declined', 'invitation.cap_reached')",
  "OR (n.kind = 'invitation.revoked' AND n.payload ->> 'reason' = 'owner_transition')",
  "AND i.inviter_user_id = n.recipient_user_id AND i.entity_id::text = n.payload ->> 'entity_id'",
  "AND app.member_role(i.entity_id, n.recipient_user_id) = 'owner'",
  'AND NOT app.seat_locked(i.entity_id, app.current_user_id())',
  'AND app.member_role(i.entity_id, i.offer_user_id) IS NOT NULL',
];
const fold = (s: string) => s.replace(/\s+/g, ' ');
/** 0063's new texts (ruling §3), checked in the same bodies. */
const NEW_TEXTS: [string, string][] = [['app.ledger_account_lifecycle()', 'ledger account % is under an inactive account; it cannot be made active']];

const FNS: [string, string[]][] = [['app.check_manual_line()', MANUAL_LINE], ['app.ledger_account_lifecycle()', LIFECYCLE], ['app.ledger_account_shape()', SHAPE]];
const norm = (s: string) => s.replace(/''/g, "'");
const occurrences = (body: string) => body.split("has a line outside its account's currency").length - 1;
const src = (db: string, fn: string) => norm(must(`SELECT prosrc FROM pg_proc WHERE oid = '${fn}'::regprocedure`, db).rows.map((r) => r[0]).join('\n'));

describe('S7: the replaced definers keep every earlier refusal', () => {
  it.each(FNS)('%s: every RAISE text of its prior body is in the live body  [red if: a branch of the prior body is dropped]', (fn, texts) => {
    const body = src(cloneMigrated(), fn);
    for (const t of texts) expect(body, t).toContain(t);
  });
  it.each(NEW_TEXTS)('%s carries 0063\'s text "%s"  [red if: the new rule is missing]', (fn, t) => {
    expect(src(cloneMigrated(), fn)).toContain(t);
  });
  it('check_manual_line raises the currency text twice: L2 (hand lines) and L2a (import lines, ruled to reuse L2\'s text)  [red if: either branch is dropped, since the text alone survives one deletion]', () => {
    expect(occurrences(src(cloneMigrated(), 'app.check_manual_line()'))).toBe(2);
  });
  it('each keeps its kind (the two definers SECURITY DEFINER, the shape an invoker), search_path = \'\', its owner, and EXECUTE held by no one but the owner  [red if: a CREATE OR REPLACE drops an attribute or a grant is added]', () => {
    const db = cloneMigrated();
    const rows = must(`SELECT p.oid::regprocedure::text, p.prosecdef, coalesce(array_to_string(p.proconfig, ','), '-'), pg_get_userbyid(p.proowner),
        coalesce((SELECT string_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END, ',' ORDER BY 1) FROM aclexplode(p.proacl) a WHERE a.privilege_type = 'EXECUTE'), '-')
      FROM pg_proc p WHERE p.oid IN (${FNS.map(([f]) => `'${f}'::regprocedure`).join(', ')}) ORDER BY 1`, db).rows;
    expect(rows).toEqual([
      ['app.check_manual_line()', 't', 'search_path=""', 'poly_journal', 'poly_journal'],
      ['app.ledger_account_lifecycle()', 't', 'search_path=""', 'poly_journal', 'poly_journal'],
      ['app.ledger_account_shape()', 'f', 'search_path=""', 'poly_owner', 'poly_owner'], // an invoker owned by poly_owner (0050), as 0061 left it
    ]);
  });
});

describe('POLY-305: app.my_notices() keeps every condition of its 0043 body', () => {
  it('each condition is in the live body  [red if: a later replacement drops a check of the invitation branch]', () => {
    // Only the invitation and offer branches: the seat branch repeats some of these lines, and would vouch for a dropped one.
    const parts = fold(src(cloneMigrated(), 'app.my_notices()')).split('-- A seat change, told to');
    expect(parts).toHaveLength(2);
    for (const t of MY_NOTICES) expect(parts[0], t).toContain(t);
  });
  it('it is a definer of poly_govern with an empty search_path, and EXECUTE is poly_app\'s and the owner\'s alone  [red if: the drop and create loses an attribute or widens the grant]', () => {
    const rows = must(`SELECT p.prosecdef, coalesce(array_to_string(p.proconfig, ','), '-'), pg_get_userbyid(p.proowner),
        coalesce((SELECT string_agg(g.name, ',' ORDER BY g.name) FROM (SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END AS name FROM aclexplode(p.proacl) a WHERE a.privilege_type = 'EXECUTE') g), '-')
      FROM pg_proc p WHERE p.oid = 'app.my_notices()'::regprocedure`, cloneMigrated()).rows;
    expect(rows).toEqual([['t', 'search_path=""', 'poly_govern', 'poly_app,poly_govern']]);
  });
});

describe('S7: the pin is shown red on a weakened copy (rolled back)', () => {
  it('check_manual_line with one currency branch deleted: the count pin reads 1, not 2  [red if: the pin reads a stale copy, never the live body]', () => {
    const db = cloneMigrated();
    const r = psql(`BEGIN;
      DO $d$ DECLARE s text; BEGIN
        SELECT prosrc INTO s FROM pg_proc WHERE oid = 'app.check_manual_line()'::regprocedure;
        s := regexp_replace(s, 'RAISE EXCEPTION \\$m\\$journal entry % has a line outside[^;]*;', 'NULL;');
        EXECUTE format('CREATE OR REPLACE FUNCTION app.check_manual_line() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '''' AS %L', s);
      END $d$;
      SELECT prosrc FROM pg_proc WHERE oid = 'app.check_manual_line()'::regprocedure;
      ROLLBACK;`, db);
    expect(r.ok, r.err).toBe(true);
    expect(occurrences(norm(r.out))).toBe(occurrences(src(db, 'app.check_manual_line()')) - 1); // regexp_replace without 'g' drops the first branch only
    expect(norm(r.out)).toContain('is not an opening balance');
  });
});
