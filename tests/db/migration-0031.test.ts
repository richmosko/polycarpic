// POLY-174 (lead, from staging's shape): 0030 and 0031 run over invitation rows that already exist. The chain is migrated to 0029, the
// rows are planted as superuser with triggers off (session_replication_role = replica), then 0030 and 0031 run through the real runner
// (poly_migrator with SET ROLE poly_owner, so the invitation triggers fire on 0031's back-fill UPDATE). Staging: one user, one entity,
// one membership, and two bootstrap invitations with no entity, one accepted and one revoked, token_hash set on both.
// Titles end [red if: <mutation>].
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, applied, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { must } from './helpers/sql';

const U = '00000000-0000-4000-8000-000000931001';
const E = '00000000-0000-4000-8000-000000931002';
const M = '00000000-0000-4000-8000-000000931003';
const inv = (k: number) => `00000000-0000-4000-8000-${String(931_100 + k).padStart(12, '0')}`;
const hash = (k: number) => `decode(lpad(to_hex(${k}), 64, '0'), 'hex')`;
const T = `timestamptz '2026-06-01 00:00:00+00'`;

const SEED = [
  `INSERT INTO public."user" (id, name, email) VALUES ('${U}', 'Staging Owner', 'staging.owner@qa.test');`,
  `INSERT INTO public.entity (id, type_id, name, tax_classification, self_user_id, founding_owner_user_id) VALUES ('${E}', (SELECT id FROM public.entity_type WHERE system_key = 'person'), 'Staging', 'individual', '${U}', '${U}');`,
  `INSERT INTO public.membership (id, entity_id, user_id, role) VALUES ('${M}', '${E}', '${U}', 'owner');`,
  // staging's two: bootstrap, no entity, token_hash set; one accepted (so claimed), one revoked
  `INSERT INTO public.invitation (id, entity_id, email, role, inviter_user_id, token_hash, expires_at, issued_via, claimed_user_id, claimed_at, accepted_at)
     VALUES ('${inv(1)}', NULL, 'staging.owner@qa.test', 'viewer', NULL, ${hash(1)}, ${T} + interval '7 days', 'bootstrap', '${U}', ${T}, ${T});`,
  `INSERT INTO public.invitation (id, entity_id, email, role, inviter_user_id, token_hash, expires_at, issued_via, revoked_at)
     VALUES ('${inv(2)}', NULL, 'gone@qa.test', 'viewer', NULL, ${hash(2)}, ${T} + interval '7 days', 'bootstrap', ${T});`,
  // an owner-issued revoked row with an entity and no audit row, one whose audit row says owner_transition, and one still live
  `INSERT INTO public.invitation (id, entity_id, email, role, inviter_user_id, token_hash, expires_at, issued_via, revoked_at)
     VALUES ('${inv(3)}', '${E}', 'withdrawn@qa.test', 'manager', '${U}', ${hash(3)}, ${T} + interval '7 days', 'owner', ${T});`,
  `INSERT INTO public.invitation (id, entity_id, email, role, inviter_user_id, token_hash, expires_at, issued_via, revoked_at)
     VALUES ('${inv(4)}', '${E}', 'cancelled@qa.test', 'viewer', '${U}', ${hash(4)}, ${T} + interval '7 days', 'owner', ${T});`,
  `INSERT INTO public.audit_event (entity_id, actor, kind, subject_user_id, payload)
     VALUES ('${E}', 'none', 'invitation.revoked', '${U}', jsonb_build_object('invitation_id', '${inv(4)}', 'reason', 'owner_transition'));`,
  `INSERT INTO public.invitation (id, entity_id, email, role, inviter_user_id, token_hash, expires_at, issued_via)
     VALUES ('${inv(5)}', '${E}', 'live@qa.test', 'viewer', '${U}', ${hash(5)}, now() + interval '7 days', 'owner');`,
].join('\n');

/** A database at 0029 holding `seed`, and the means to run 0030 and 0031 through the real runner. */
function at0029(seed: string) {
  const dir = mkdtempSync(join(tmpdir(), 'poly174-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  const tags: string[] = full.entries.map((e: { tag: string }) => e.tag);
  for (const t of ['0030_', '0031_']) expect(tags.some((x) => x.startsWith(t)), `the chain has a ${t} migration`).toBe(true);
  const to29 = { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0030') };
  expect(to29.entries.at(-1).tag).toMatch(/^0029_/);
  const db = freshDb();
  setJournal(dir, to29);
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  must(`BEGIN; SET LOCAL session_replication_role = replica;\n${seed}\nCOMMIT;`, db);
  const rest = () => { setJournal(dir, full); return migrateCli(db, dir); };
  return { db, rest, before: to29.entries.length, all: full.entries.length };
}

describe('0030 and 0031 over invitation rows that already exist (the shape staging holds)', () => {
  it("the run succeeds; each revoked row takes 'withdrawn' or 'owner_transition'; a live and an accepted row take none; both new CHECKs hold and refuse a bad row; FORCE row security is back on  [red if: the back-fill runs under FORCE RLS or trips an invitation trigger; the audit row is not read; a bootstrap row is skipped or given a wrong reason; a CHECK is missing or not validated]", () => {
    const m = at0029(SEED);
    const r = m.rest();
    expect(r.code, r.err + r.out).toBe(0);
    expect(applied(m.db)).toHaveLength(m.all);
    const reasons = Object.fromEntries(must(`SELECT id, coalesce(revoked_reason, '-') FROM public.invitation`, m.db).rows);
    expect(reasons).toEqual({ [inv(1)]: '-', [inv(2)]: 'withdrawn', [inv(3)]: 'withdrawn', [inv(4)]: 'owner_transition', [inv(5)]: '-' });
    // the rows themselves are otherwise as planted: token_hash kept, nothing accepted or revoked by the run
    expect(must(`SELECT count(*) FROM public.invitation WHERE token_hash IS NOT NULL`, m.db).rows[0]![0]).toBe('5');
    expect(must(`SELECT count(*) FROM public.invitation WHERE revoked_at IS NOT NULL`, m.db).rows[0]![0]).toBe('3');
    expect(must(`SELECT count(*) FROM public.invitation WHERE accepted_at IS NOT NULL`, m.db).rows[0]![0]).toBe('1');
    // both CHECKs exist and are validated, and refuse a row of the wrong shape
    expect(must(`SELECT string_agg(conname || ':' || convalidated, ',' ORDER BY conname) FROM pg_constraint
      WHERE conrelid = 'public.invitation'::regclass AND conname IN ('invitation_one_end', 'invitation_revoked_pair_check')`, m.db).rows[0]![0])
      .toBe('invitation_one_end:true,invitation_revoked_pair_check:true');
    const bad = (cols: string, vals: string, code: string, name: string) => {
      const out = (() => { try { must(`INSERT INTO public.invitation (email, role, token_hash, expires_at, ${cols}) VALUES ('x@qa.test', 'viewer', ${hash(99)}, now(), ${vals})`, m.db); return null; } catch (e) { return String(e); } })();
      expect(out, name).toContain(code);
    };
    bad('revoked_at', 'now()', 'invitation_revoked_pair_check', 'a revoked row with no reason');
    bad('revoked_reason', "'withdrawn'", 'invitation_revoked_pair_check', 'a reason on a row that is not revoked');
    bad('revoked_at, revoked_reason, declined_at', "now(), 'withdrawn', now()", 'invitation_one_end', 'two ends on one row');
    expect(must(`SELECT string_agg(relname::text, ',' ORDER BY relname::text) FROM pg_class
      WHERE oid IN ('public.invitation'::regclass, 'public.audit_event'::regclass) AND relrowsecurity AND relforcerowsecurity`, m.db).rows[0]![0]).toBe('audit_event,invitation');
  }, 240_000);

  it('a database with no invitation rows at all migrates too (the empty case)  [red if: the back-fill needs a row]', () => {
    const m = at0029('SELECT 1;');
    const r = m.rest();
    expect(r.code, r.err + r.out).toBe(0);
    expect(applied(m.db)).toHaveLength(m.all);
  }, 240_000);
});
