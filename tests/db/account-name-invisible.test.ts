// POLY-190 C8 (ruling §3 C8, seceng A5): an account name holds none of U+200B, U+2060, U+FEFF, U+00AD, U+180E, in the database
// (ledger_account_name_text_check, added NOT VALID, then validated) and in the route (bad_name, 422 — the status every bad_name has today; lead's decision on the ruling's "400"); a custodial name (which becomes a
// sub-account name) is refused at the route as a bidi name is, never a 500. ZWNJ (U+200C) and ZWJ (U+200D) stay allowed. Every character
// in this file is written as an escape. Titles end [red if: <fault>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REAL_MIGRATIONS, cloneMigrated, freshDb, journalOf, migrateCli, rewrite, setJournal } from './helpers/api';
import { createAccount, insSuper, plant } from './helpers/account';
import { acct } from './helpers/chart';
import { asUser, one, world, type World } from './helpers/posting';
import { must, psql } from './helpers/pg';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';

const INVISIBLE: [string, string][] = [['U+200B', '​'], ['U+2060', '⁠'], ['U+FEFF', '﻿'], ['U+00AD', '­'], ['U+180E', '᠎']];
const JOINERS: [string, string][] = [['U+200C', '‌'], ['U+200D', '‍']];
const MSG = 'name takes no control, bidirectional or invisible characters';

// POLY-313 (POLY-190 advice A4): the rest of the characters that draw nothing. One case per single character and per end of a range.
const cp = (n: number) => String.fromCodePoint(n);
const hex = (n: number) => `U+${n.toString(16).toUpperCase().padStart(4, '0')}`;
const MORE: [string, string][] = [0x034f, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x2061, 0x2064, 0x3164, 0xffa0, 0xfe00, 0xfe0e, 0xe0000, 0xe007f,
  0x180b, 0x180d, 0x180f, 0x206a, 0x206f, 0x2800, 0xfff9, 0xfffb, 0x1bca0, 0x1bca3, 0x1d173, 0x1d17a, 0xe0100, 0xe01ef].map((n) => [hex(n), cp(n)]);
// U+FE0F is the emoji presentation mark: kept straight after a symbol whose default drawing is the plain one, and inside a keycap (the Principal's E), refused where it would draw nothing.
const FE0F = cp(0xfe0f);
const MARK_REFUSED: [string, string][] = [
  ['after a letter', `Cash${FE0F}`], ['at the start', `${FE0F}Cash`], ['after a space', `Cash ${FE0F}x`], ['doubled', `${cp(0x2708)}${FE0F}${FE0F} Trip`],
  ['after an accented letter', `Caf${cp(0xe9)}${FE0F}`], ['after a CJK letter', `${cp(0x9280)}${FE0F}`],
  ['after an emoji that draws as one', `${cp(0x1f3e6)}${FE0F} Bank`], ['after a dingbat with no emoji form', `${cp(0x2701)}${FE0F} Cut`], ['after a skin tone', `${cp(0x1f44d)}${cp(0x1f3fd)}${FE0F}`],
  ['after a digit with no keycap', `Plan 1${FE0F} x`], ['after a digit at the end', `Plan 1${FE0F}`],
];
const MARK_KEPT: [string, string][] = [['an emoji with its mark', `${cp(0x2708)}${FE0F} Travel`], ['a heart with its mark', `${cp(0x2764)}${FE0F} Gifts`], ['a keycap', `1${FE0F}${cp(0x20e3)} Checking`], ['a trailing emoji', `Travel ${cp(0x2708)}${FE0F}`], ['a newer emoji with its mark', `${cp(0x1f3d6)}${FE0F} Beach`], ['a keycap on #', `#${FE0F}${cp(0x20e3)} Tagged`]];
// The route cases: the wiring, by a sample of the class and every mark case. Each arm of the class is proven in the package test and the copies are pinned equal there.
const ROUTE: [string, string][] = [MORE[0]!, MORE[12]!, MORE[13]!, MORE.at(-1)!, ...MARK_REFUSED];
const sqlText = (t: string) => Array.from(t).map((c) => `chr(${c.codePointAt(0)})`).join(' || ');

let db: string;
let w: World;
let n = 0;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(() => disconnect());
const num = () => `2000-${String(++n).padStart(3, '0')}`;
const liab = () => acct(db, w.e, 'liabilities').id;

describe('C8 in the database: ledger_account_name_text_check', () => {
  it.each(INVISIBLE)('a name holding %s is refused 23514 on ledger_account_name_text_check, on insert and on rename  [red if: the class leaves the character out]', (_, ch) => {
    const r = insSuper(db, w.e, { number: num(), parent: liab(), cls: 'liability', name: `Boat${ch}Loan` });
    expect(r.ok, r.err).toBe(false);
    expect(r.err).toMatch(/violates check constraint "ledger_account_name_text_check"/);
    const id = plant(db, w.e, { number: num(), parent: liab(), cls: 'liability', name: `Plain ${n}` }); // the passing twin
    const x = psql(`UPDATE public.ledger_account SET name = 'Plain' || chr(${ch.codePointAt(0)}) || 'x' WHERE id = '${id}'`, db);
    expect([x.ok, x.sqlstate]).toEqual([false, '23514']);
    expect(x.err).toMatch(/violates check constraint "ledger_account_name_text_check"/);
  });
  it.each(JOINERS)('a name holding %s (a joiner some scripts need) is accepted  [red if: the class is widened over the joiners]', (_, ch) => {
    const r = insSuper(db, w.e, { number: num(), parent: liab(), cls: 'liability', name: `Boat${ch}Loan` });
    expect(r.ok, r.err).toBe(true);
  });
  it('the constraint is validated, and its definition names the five by escape  [red if: it is left NOT VALID, so an old row could hold one]', () => {
    expect(one(db, `SELECT convalidated FROM pg_constraint WHERE conrelid = 'public.ledger_account'::regclass AND conname = 'ledger_account_name_text_check'`)).toBe('t');
    const def = one(db, `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.ledger_account'::regclass AND conname = 'ledger_account_name_text_check'`);
    for (const [, ch] of INVISIBLE) expect(def.includes(ch) || def.toLowerCase().includes(ch.codePointAt(0)!.toString(16).padStart(4, '0')), `${ch.codePointAt(0)!.toString(16)} in ${JSON.stringify(def)}`).toBe(true);
  });
});

describe('C8 in the route and the package', () => {
  it.each(INVISIBLE)('POST …/accounts with %s in the name: 422 bad_name, nothing written  [red if: NAME_CONTROLS leaves the character out (the CHECK answers 500)]', async (_, ch) => {
    const before = one(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`);
    const a = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: liab(), name: `Boat${ch}Loan` } });
    expect(refusal(a)).toEqual(refused(422, 'bad_name'));
    expect(one(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`)).toBe(before);
  });
  it.each(INVISIBLE)('PATCH …/accounts/{id} renaming to a name with %s: 422 bad_name, the name unchanged  [red if: the rename path does not share the rule]', async (_, ch) => {
    const made = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: liab(), name: `Rename ${++n}` } });
    expect(made.status, made.text).toBe(201);
    const a = await api('PATCH', `/api/v1/entities/${w.e}/accounts/${made.body.id}`, { handle: w.manager.handle, body: { name: `Re${ch}name` } });
    expect(refusal(a)).toEqual(refused(422, 'bad_name'));
    expect(one(db, `SELECT name FROM public.ledger_account WHERE id = '${made.body.id}'`)).toBe(`Rename ${n}`);
  });
  it('the package refusal reads "name takes no control, bidirectional or invisible characters", for an invisible and for a bidi character alike  [red if: the text is not the ruled one]', async () => {
    for (const ch of [String.fromCodePoint(0x200b), String.fromCodePoint(0x202e)]) {
      const x = await asUser(w.manager, (_q, tx) => createAccount(tx, w.e, { parentId: liab(), name: `Boat${ch}Loan` })).then(() => null, (e: any) => ({ code: e?.code, message: e?.message }));
      expect(x, JSON.stringify(ch)).toEqual({ code: 'bad_name', message: MSG });
    }
  });
  it.each(JOINERS)('POST …/accounts with %s: 201  [red if: the route refuses a joiner]', async (_, ch) => {
    const a = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: liab(), name: `Joined${ch}${++n}` } });
    expect(a.status, a.text).toBe(201);
  });
  it.each(INVISIBLE)('POST …/custodial-accounts with %s in the name: the same 400 answer as a bidi character in it, nothing written  [red if: custodialText leaves the character out (the sub-account CHECK answers 500)]', async (_, ch) => {
    const send = (name: string) => api('POST', `/api/v1/entities/${w.e}/custodial-accounts`, { handle: w.owner.handle, body: { name, institution: 'Bank Q', accountType: 'checking' } });
    const before = one(db, `SELECT count(*) FROM public.custodial_account WHERE entity_id = '${w.e}'`);
    const bidi = await send(`Check${String.fromCodePoint(0x202e)}ing`);
    expect(bidi.status, bidi.text).toBe(400);
    expect(refusal(await send(`Check${ch}ing`))).toEqual(refusal(bidi));
    expect(one(db, `SELECT count(*) FROM public.custodial_account WHERE entity_id = '${w.e}'`)).toBe(before);
  });
});

describe('POLY-313 in the database: the wider class', () => {
  it.each(MORE)('a name holding %s is refused 23514 on ledger_account_name_text_check, on insert and on rename  [red if: the class leaves the character out]', (_, ch) => {
    const r = insSuper(db, w.e, { number: num(), parent: liab(), cls: 'liability', name: `Boat${ch}Loan` });
    expect(r.ok, r.err).toBe(false);
    expect(r.err).toMatch(/violates check constraint "ledger_account_name_text_check"/);
    const id = plant(db, w.e, { number: num(), parent: liab(), cls: 'liability', name: `Plain ${n}` }); // the passing twin
    const x = psql(`UPDATE public.ledger_account SET name = 'Plain' || chr(${ch.codePointAt(0)}) || 'x' WHERE id = '${id}'`, db);
    expect([x.ok, x.sqlstate]).toEqual([false, '23514']);
    expect(x.err).toMatch(/violates check constraint "ledger_account_name_text_check"/);
  });
  it.each(MARK_REFUSED)('U+FE0F %s is refused 23514, on insert and on rename  [red if: the mark is allowed where it draws nothing]', (_, name) => {
    const id = plant(db, w.e, { number: num(), parent: liab(), cls: 'liability', name: `Marked ${n}` });
    const r = psql(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${w.e}', '${num()}', ${sqlText(name)}, 'liability', 'credit', 'USD', '${liab()}')`, db);
    expect([r.ok, r.sqlstate], r.err).toEqual([false, '23514']);
    expect(r.err).toMatch(/violates check constraint "ledger_account_name_text_check"/);
    const x = psql(`UPDATE public.ledger_account SET name = ${sqlText(name)} WHERE id = '${id}'`, db);
    expect([x.ok, x.sqlstate], x.err).toEqual([false, '23514']);
  });
  it.each(MARK_KEPT)('%s is accepted  [red if: the whole range U+FE00 to U+FE0F is refused]', (_, name) => {
    const r = psql(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${w.e}', '${num()}', ${sqlText(name)}, 'liability', 'credit', 'USD', '${liab()}')`, db);
    expect(r.ok, r.err).toBe(true);
  });
  it('the constraint is validated  [red if: 0072 leaves it NOT VALID]', () => {
    expect(one(db, `SELECT convalidated FROM pg_constraint WHERE conrelid = 'public.ledger_account'::regclass AND conname = 'ledger_account_name_text_check'`)).toBe('t');
  });
});

describe('POLY-313 in the route and the package', () => {
  it.each(ROUTE)('POST …/accounts, %s: 422 bad_name, nothing written  [red if: the package rule leaves the case out (the CHECK answers 500)]', async (label, v) => {
    const name = label.startsWith('U+') ? `Boat${v}Loan` : v;
    const before = one(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`);
    const a = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: liab(), name } });
    expect(refusal(a)).toEqual(refused(422, 'bad_name'));
    expect(one(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`)).toBe(before);
  });
  // Three cases: one of the class, one past U+FFFF, one of the mark. Every case creates an account, and the route counts creations per user.
  it.each([MORE[0]!, MORE.at(-1)!, MARK_REFUSED[0]!])('PATCH …/accounts/{id}, %s: 422 bad_name, the name unchanged  [red if: the rename path does not share the rule]', async (label, v) => {
    const made = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: liab(), name: `Rename ${++n}` } });
    expect(made.status, made.text).toBe(201);
    const a = await api('PATCH', `/api/v1/entities/${w.e}/accounts/${made.body.id}`, { handle: w.manager.handle, body: { name: label.startsWith('U+') ? `Re${v}name` : v } });
    expect(refusal(a)).toEqual(refused(422, 'bad_name'));
    expect(one(db, `SELECT name FROM public.ledger_account WHERE id = '${made.body.id}'`)).toBe(`Rename ${n}`);
  });
  it.each(MARK_KEPT)('POST …/accounts with %s: 201, stored as sent  [red if: the route refuses an emoji with its mark]', async (_, name) => {
    const sent = `${name} via route`; // the database cases above hold the bare names under the same parent
    const a = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.owner.handle, body: { parentId: liab(), name: sent } });
    expect(a.status, a.text).toBe(201);
    expect(one(db, `SELECT name FROM public.ledger_account WHERE id = '${a.body.id}'`)).toBe(sent);
  });
  it.each(ROUTE)('POST …/custodial-accounts, %s in the name: the same 400 answer as a bidi character, nothing written  [red if: custodialText leaves the case out (the sub-account CHECK answers 500)]', async (label, v) => {
    const send = (name: string) => api('POST', `/api/v1/entities/${w.e}/custodial-accounts`, { handle: w.owner.handle, body: { name, institution: 'Bank Q', accountType: 'checking' } });
    const before = one(db, `SELECT count(*) FROM public.custodial_account WHERE entity_id = '${w.e}'`);
    const bidi = await send(`Check${String.fromCodePoint(0x202e)}ing`);
    expect(bidi.status, bidi.text).toBe(400);
    expect(refusal(await send(label.startsWith('U+') ? `Check${v}ing` : v))).toEqual(refusal(bidi));
    expect(one(db, `SELECT count(*) FROM public.custodial_account WHERE entity_id = '${w.e}'`)).toBe(before);
  });
  it.each([MORE[0]!, MARK_REFUSED[0]!, MARK_REFUSED[6]!])('POST …/custodial-accounts, %s in the institution (the text the sub-account name is built from): the same 400, nothing written  [red if: the institution field loses the rule]', async (label, v) => {
    const send = (institution: string) => api('POST', `/api/v1/entities/${w.e}/custodial-accounts`, { handle: w.owner.handle, body: { name: 'Everyday', institution, accountType: 'checking' } });
    const before = one(db, `SELECT count(*) FROM public.custodial_account WHERE entity_id = '${w.e}'`);
    const bidi = await send(`Bank${String.fromCodePoint(0x202e)}Q`);
    expect(bidi.status, bidi.text).toBe(400);
    expect(refusal(await send(label.startsWith('U+') ? `Bank${v}Q` : v))).toEqual(refusal(bidi));
    expect(one(db, `SELECT count(*) FROM public.custodial_account WHERE entity_id = '${w.e}'`)).toBe(before);
  });
  it('POST …/custodial-accounts with an emoji and its mark in the name: 201  [red if: custodialText refuses the mark everywhere]', async () => {
    const a = await api('POST', `/api/v1/entities/${w.e}/custodial-accounts`, { handle: w.owner.handle, body: { name: `${cp(0x2708)}${FE0F} Travel fund`, institution: 'Bank Q', accountType: 'checking' } });
    expect(a.status, a.text).toBe(201);
  });
});

describe('POLY-313: migration 0072 over a stored name', () => {
  it('stops with the count while a stored name holds one of the characters, and runs once the name is clean  [red if: the count is dropped, or reads through a policy]', () => {
    const dir = mkdtempSync(join(tmpdir(), 'poly313-mig-'));
    cpSync(REAL_MIGRATIONS, dir, { recursive: true });
    const full = journalOf(dir);
    expect(full.entries.some((x: { tag: string }) => x.tag.startsWith('0072_')), '0072 is in the chain').toBe(true);
    const old = freshDb();
    setJournal(dir, { ...full, entries: full.entries.filter((x: { tag: string }) => x.tag < '0072_') });
    const first = migrateCli(old, dir);
    expect(first.code, first.err + first.out).toBe(0);
    const U = '00000000-0000-4000-8000-000000313001';
    const E = '00000000-0000-4000-8000-000000313101';
    must(`INSERT INTO public."user" (id, name, email) VALUES ('${U}', 'Seed Owner', 'seed.owner313@qa.test');
BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${U}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${U}'; COMMIT;
BEGIN; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');
INSERT INTO public.entity (id, type_id, name, founding_owner_user_id) VALUES ('${E}', (SELECT id FROM public.entity_type WHERE system_key = 'person'), 'QA 313', '${U}');
COMMIT;`, old);
    const parent = must(`SELECT id FROM public.ledger_account WHERE entity_id = '${E}' AND system_key = 'liabilities'`, old).rows[0]![0]!;
    // One row per arm of the count: the class, the bare mark, a keycap base with no U+20E3.
    const ids = ["'Old' || chr(847) || 'name'", "'Old' || chr(65039) || 'name'", "'Plan 1' || chr(65039)"].map((nm, i) => must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${E}', '2000-90${i}', ${nm}, 'liability', 'credit', 'USD', '${parent}') RETURNING id`, old).rows[0]![0]!);
    setJournal(dir, full);
    const bad = migrateCli(old, dir);
    expect(bad.code).not.toBe(0);
    expect(`${bad.err}\n${bad.out}`).toMatch(/POLY-313: 3 account names hold a character that draws nothing/);
    // The failed run left nothing behind: the 0063 constraint (which accepts U+034F) and FORCE.
    expect(must(`SELECT (pg_get_constraintdef(oid) ~* 'u034f')::text || ' ' || convalidated::text FROM pg_constraint WHERE conrelid = 'public.ledger_account'::regclass AND conname = 'ledger_account_name_text_check'`, old).rows[0]![0], 'the old constraint after the failed run').toBe('false true');
    expect(must(`SELECT relforcerowsecurity::text FROM pg_class WHERE oid = 'public.ledger_account'::regclass`, old).rows[0]![0], 'FORCE after the failed run').toBe('true');
    // The count refuses to read through a policy: with the NO FORCE statement taken out of a copy of 0072, the run stops on the precheck.
    const real = readFileSync(join(dir, '0072_account_name_invisibles.sql'), 'utf8');
    const noForceOff = real.replace('ALTER TABLE public.ledger_account NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint\n', '');
    expect(noForceOff).not.toBe(real);
    rewrite(dir, '0072_account_name_invisibles', noForceOff);
    const blind = migrateCli(old, dir);
    expect(blind.code).not.toBe(0);
    expect(`${blind.err}\n${blind.out}`, 'the precheck').toMatch(/POLY-313: the count needs the owner with FORCE off on ledger_account \(found 0\)/); // the number: the failed statement's own text is printed too, with its placeholder
    rewrite(dir, '0072_account_name_invisibles', real);
    must(`UPDATE public.ledger_account SET name = 'Old name ' || number WHERE id IN ('${ids.join("', '")}')`, old);
    const good = migrateCli(old, dir);
    expect(good.code, good.err + good.out).toBe(0);
    expect(must(`SELECT convalidated::text FROM pg_constraint WHERE conrelid = 'public.ledger_account'::regclass AND conname = 'ledger_account_name_text_check'`, old).rows[0]![0]).toBe('true');
    expect(must(`SELECT relforcerowsecurity::text FROM pg_class WHERE oid = 'public.ledger_account'::regclass`, old).rows[0]![0]).toBe('true');
  }, 180_000);
});
