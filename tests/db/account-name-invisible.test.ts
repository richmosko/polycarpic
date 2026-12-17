// POLY-190 C8 (ruling §3 C8, seceng A5): an account name holds none of U+200B, U+2060, U+FEFF, U+00AD, U+180E, in the database
// (ledger_account_name_text_check, added NOT VALID, then validated) and in the route (bad_name, 422 — the status every bad_name has today; lead's decision on the ruling's "400"); a custodial name (which becomes a
// sub-account name) is refused at the route as a bidi name is, never a 500. ZWNJ (U+200C) and ZWJ (U+200D) stay allowed. Every character
// in this file is written as an escape. Titles end [red if: <fault>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { createAccount, insSuper, plant } from './helpers/account';
import { acct } from './helpers/chart';
import { asUser, one, world, type World } from './helpers/posting';
import { psql } from './helpers/pg';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';

const INVISIBLE: [string, string][] = [['U+200B', '​'], ['U+2060', '⁠'], ['U+FEFF', '﻿'], ['U+00AD', '­'], ['U+180E', '᠎']];
const JOINERS: [string, string][] = [['U+200C', '‌'], ['U+200D', '‍']];
const MSG = 'name takes no control, bidirectional or invisible characters';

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
