// POLY-215d: the audit of a contra change (ruling §2.6; §7 A13; seceng S1 @ f48c8a16). One audit_event row per attribute changed; the trigger's
// WHEN admits a contra-only UPDATE. Raw UPDATEs run as poly_app. Red on a build that widens only `OF`, and on a one-branch function.
// Red until migration 0059.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ID, ledgerFixture, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { createAccount, plant } from './helpers/account';
import { must } from './helpers/pg';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });
const O = ID.owner;

/** The account's audit rows other than account.created: [kind, sorted payload keys, payload.contra or ''], by kind, then by time (separate transactions differ in created_at). */
const audits = (id: string) => must(`SELECT kind, (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(payload) k), coalesce(payload->>'contra', '')
  FROM public.audit_event WHERE payload->>'account_id' = '${id}' AND kind <> 'account.created' ORDER BY kind, created_at`, f.db).rows;
const ent = () => entityOfType(f, O, 'trust');
const unused = async () => { const e = await ent(); return { e, id: plant(f.db, e, { number: '1000-001', parent: acct(f.db, e, 'assets').id, cls: 'asset' }) }; };
const upd = (e: string, set: string, id: string) => f.tenant(O, (tx) => f.q(tx, `UPDATE public.ledger_account SET ${set} WHERE entity_id = $1 AND id = $2`, [e, id]));

describe('A13 / S1: one row per attribute changed', () => {
  // Mutant: the WHEN clause left on name and inactive_at (a contra-only UPDATE writes nothing).
  it('raw SET contra = true, name unchanged: exactly one row, account.contra_changed, payload keys [account_id, contra], contra true', async () => {
    const { e, id } = await unused();
    await upd(e, 'contra = true', id);
    expect(audits(id)).toEqual([['account.contra_changed', 'account_id,contra', 'true']]);
  });
  it('and back: SET contra = false writes account.contra_changed with contra false', async () => {
    const { e, id } = await unused();
    await upd(e, 'contra = true', id);
    await upd(e, 'contra = false', id);
    expect(audits(id)).toEqual([['account.contra_changed', 'account_id,contra', 'true'], ['account.contra_changed', 'account_id,contra', 'false']]);
  });
  // Mutant: a first-matching-branch function (one row per statement).
  it('raw SET name = \'x\', contra = true: account.contra_changed and account.renamed', async () => {
    const { e, id } = await unused();
    await upd(e, `name = 'Renamed contra', contra = true`, id);
    expect(audits(id)).toEqual([['account.contra_changed', 'account_id,contra', 'true'], ['account.renamed', 'account_id', '']]);
  });
  it('raw SET inactive_at = now(), contra = true: account.contra_changed and account.inactivated', async () => {
    const { e, id } = await unused();
    await upd(e, 'inactive_at = now(), contra = true', id);
    expect(audits(id)).toEqual([['account.contra_changed', 'account_id,contra', 'true'], ['account.inactivated', 'account_id', '']]);
  });
  // Mutant: the WHEN widened to fire on any UPDATE OF contra (a no-op SET writes a row).
  it('a no-op SET contra = false on a plain account writes nothing', async () => {
    const { e, id } = await unused();
    await upd(e, 'contra = false', id);
    expect(audits(id)).toEqual([]);
  });
  // Mutant: editAccount always running UPDATE … SET name (the trigger then logs a rename the person never made).
  it('editAccount with the name unchanged writes account.contra_changed and no account.renamed', async () => {
    const { e, id } = await unused();
    const name = must(`SELECT name FROM public.ledger_account WHERE id = '${id}'`, f.db).rows[0]![0]!;
    await f.tenant(O, (tx) => L.editAccount(tx, e, id, { name, contra: true }));
    expect(audits(id)).toEqual([['account.contra_changed', 'account_id,contra', 'true']]);
  });
  // Addendum 2 point 5(d): a build that runs an unconditional UPDATE writes an audit row (a same-value name still fires the trigger's OF list) or bumps write_seq.
  it('editAccount with name and contra both equal to the row writes no audit_event and bumps no write_seq', async () => {
    const { e, id } = await unused();
    const name = must(`SELECT name FROM public.ledger_account WHERE id = '${id}'`, f.db).rows[0]![0]!;
    const seq = () => must(`SELECT coalesce((SELECT seq::text FROM app.entity_write_seq WHERE entity_id = '${e}'), 'none')`, f.db).rows[0]![0];
    const before = seq();
    await f.tenant(O, (tx) => L.editAccount(tx, e, id, { name, contra: false }));
    expect(audits(id)).toEqual([]);
    expect(seq()).toBe(before);
  });
  // A refused flip writes nothing (the audit is AFTER and rolls back with the statement).
  it('a refused flip (C4) writes no contra_changed row', async () => {
    const { e, id } = await unused();
    const { postEntry } = await import('./helpers/ledger');
    await f.tenant(O, (tx) => postEntry(f, tx, e, [{ account: id, amount: '3.0000' }, { account: acct(f.db, e, 'suspense').id, amount: '-3.0000' }]));
    await upd(e, 'contra = true', id).catch(() => {});
    expect(audits(id)).toEqual([]);
  });
});

describe('account.created carries contra (ruling §2.6)', () => {
  // Mutant: the created payload left at 0052's five keys.
  it('payload keys are exactly account_id, class, contra, number, parent_id, tax_tag; contra is the stored flag', async () => {
    const e = await ent();
    const { id } = await f.tenant(O, (tx) => createAccount(tx, e, { parentId: acct(f.db, e, 'assets').id, name: 'Accumulated depreciation', contra: true }));
    expect(must(`SELECT (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(payload) k), payload->>'contra' FROM public.audit_event WHERE kind = 'account.created' AND payload->>'account_id' = '${id}'`, f.db).rows)
      .toEqual([['account_id,class,contra,number,parent_id,tax_tag', 'true']]);
  });
});
