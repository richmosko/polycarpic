// POLY-215d: changing an account to or from contra (ruling §1, §2.3, §2.5 C0-C5, §3 editAccount; §7 A3, A4, A5, A6, A12's C1 part;
// seceng S5, S10 @ f48c8a16). Raw UPDATEs run as poly_app through a real session (the role the app holds), so a TS-only check cannot pass them.
// Texts and codes are the ruling's. Each case names its mutant. Red until migration 0059 and editAccount exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ID, fail, ledgerFixture, postEntry, type LedgerFx } from './helpers/ledger';
import { acct, entityOfType } from './helpers/chart';
import { plant } from './helpers/account';
import { must } from './helpers/pg';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });
const O = ID.owner;

const C1 = /^ledger account .+ is a system or custodial account; it cannot change to or from contra$/;
const C2 = /^ledger account .+ is under a contra account; it cannot change to or from contra$/;
const C3 = /^ledger account .+ has sub-accounts; it cannot change to or from contra$/;
const C4 = /^ledger account .+ has entries; it cannot change to or from contra$/;

const read = (id: string) => must(`SELECT normal_side, contra::text, name FROM public.ledger_account WHERE id = '${id}'`, f.db).rows[0];
const flipRaw = (e: string, id: string, contra: boolean) =>
  f.tenant(O, (tx) => f.q(tx, `UPDATE public.ledger_account SET contra = $2 WHERE entity_id = $1 AND id = $3`, [e, contra, id]));
const refusedRaw = async (e: string, id: string, contra: boolean, text: RegExp) => {
  const x = await fail(flipRaw(e, id, contra));
  expect(x.code, x.message).toBe('23514');
  expect(x.message).toMatch(text);
};
const ent = () => entityOfType(f, O, 'trust');
const hand = (e: string, number: string, parent: string, cls = 'asset', contra?: boolean) => plant(f.db, e, { number, parent, cls, contra });
/** One manual entry: `amount` on `account`, the other side on Suspense. */
const use = (e: string, account: string, amount = '7.0000') => f.tenant(O, (tx) => postEntry(f, tx, e, [{ account, amount }, { account: acct(f.db, e, 'suspense').id, amount: `-${amount}` }]));

describe('S5 / A5: poly_app flips an unused account and the trigger sets the side (the §2.5 privilege claim, measured)', () => {
  // Mutants: the trigger refuses or never assigns NEW.normal_side (the CHECK then refuses and the flip reads as "refused"); poly_app lacking UPDATE (contra).
  it('raw UPDATE SET contra = true on an unused plain asset succeeds; a raw read shows side credit, contra true', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    await flipRaw(e, id, true);
    expect(read(id)!.slice(0, 2)).toEqual(['credit', 'true']);
  });
  it('and back: SET contra = false restores side debit', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id, 'asset', true);
    await flipRaw(e, id, false);
    expect(read(id)!.slice(0, 2)).toEqual(['debit', 'false']);
  });
  it.each([['liabilities', 'liability', 'debit'], ['equity', 'equity', 'debit']] as const)('a plain account under %s flips to side %s', async (key, cls, side) => {
    const e = await ent();
    const id = hand(e, `${acct(f.db, e, key).number}-001`, acct(f.db, e, key).id, cls);
    await flipRaw(e, id, true);
    expect(read(id)!.slice(0, 2)).toEqual([side, 'true']);
  });
  // C0: a no-op SET (same value) is not a change, so it is admitted even on an account with entries.
  it('C0: SET contra = false on a plain account with entries is admitted (nothing changes)', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    await use(e, id);
    await flipRaw(e, id, false);
    expect(read(id)!.slice(0, 2)).toEqual(['debit', 'false']);
  });
});

describe('A6 / S5: poly_app never writes normal_side', () => {
  const cols = (role: string, p: string) => must(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.ledger_account'::regclass AND attnum > 0 AND NOT attisdropped
    AND has_column_privilege('${role}', 'public.ledger_account', attname, '${p}') ORDER BY 1`, f.db).rows.map((r) => r[0]);
  // Mutants: UPDATE (normal_side) granted to make the trigger's assignment "work"; UPDATE widened in any other way.
  it('poly_app UPDATE is exactly [contra, inactive_at, name]; has_column_privilege(poly_app, normal_side, UPDATE) is false', () => {
    expect(cols('poly_app', 'UPDATE')).toEqual(['contra', 'inactive_at', 'name']);
    expect(must(`SELECT has_column_privilege('poly_app', 'public.ledger_account', 'normal_side', 'UPDATE')`, f.db).rows[0]![0]).toBe('f');
  });
  // A consistent value: the CHECK would pass it, so only the missing privilege refuses it.
  it('a consistent raw SET normal_side = \'debit\' on a plain asset is 42501 for poly_app', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    const x = await fail(f.tenant(O, (tx) => f.q(tx, `UPDATE public.ledger_account SET normal_side = 'debit' WHERE entity_id = $1 AND id = $2`, [e, id])));
    expect(x.code).toBe('42501');
    expect(x.message).toBe('permission denied for table ledger_account');
  });
});

describe('C1 (A12\'s UPDATE part): system and custodial accounts never change', () => {
  // Mutant: C1 missing; the shape of the account left to the UI.
  it('raw SET contra = true on a system account (Suspense, Assets) ends in C1\'s text', async () => {
    const e = await ent();
    for (const k of ['suspense', 'assets']) await refusedRaw(e, acct(f.db, e, k).id, true, C1);
  });
  it('raw SET contra = true on a custodial sub-account ends in C1\'s text, not R8 or 42501', async () => {
    const e = await ent();
    const { id: cust } = await f.tenant(O, (tx) => L.createCustodialAccount(tx, { entityId: e, name: 'C1 Checking', institution: 'Bank Y', accountType: 'checking' }));
    const sub = must(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${cust}'`, f.db).rows[0]![0]!;
    await refusedRaw(e, sub, true, C1);
    expect(read(sub)!.slice(0, 2)).toEqual(['debit', 'false']);
  });
});

describe('C2: a sub-account of a contra account cannot leave it', () => {
  // Mutant: C2 missing (R7 is insert-only, so the child would turn plain under a contra parent).
  it('raw SET contra = false on a contra child of a contra parent ends in C2\'s text', async () => {
    const e = await ent();
    const p = hand(e, '1000-001', acct(f.db, e, 'assets').id, 'asset', true);
    const c = hand(e, '1000-001-001', p, 'asset', true);
    await refusedRaw(e, c, false, C2);
    expect(read(c)!.slice(0, 2)).toEqual(['credit', 'true']);
  });
});

describe('A4 / S10: C3 and C4 each on their own', () => {
  // Mutant: C4 tested only through a parent whose child has the lines (C3 speaks first). Here: lines and no children.
  it('A3: an account with one line and no children: raw SET contra = true as poly_app ends in C4\'s text; nothing changes', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    await use(e, id);
    await refusedRaw(e, id, true, C4);
    expect(read(id)!.slice(0, 2)).toEqual(['debit', 'false']);
  });
  it('an account with children and no lines ends in C3\'s text', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    hand(e, '1000-001-001', id);
    await refusedRaw(e, id, true, C3);
  });
  // Mutant: C3 counting active children only.
  it('S10: an inactive sub-account counts for C3', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    const c = hand(e, '1000-001-001', id);
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${c}'`, f.db);
    await refusedRaw(e, id, true, C3);
  });
  // Mutants: C4 reading the balance (zero after a reversal) or skipping reversed and reversal lines.
  it('S10: an account whose only lines are in a corrected (reversed) entry and its reversal ends in C4\'s text', async () => {
    const e = await ent();
    const x = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    const y = hand(e, '1000-002', acct(f.db, e, 'assets').id);
    const z = hand(e, '3000-001', acct(f.db, e, 'equity').id, 'equity');
    const today = must(`SELECT ((statement_timestamp() AT TIME ZONE 'UTC')::date)::text`, f.db).rows[0]![0]!;
    const orig = await f.tenant(O, (tx) => L.postManualEntry(tx, e, { postingDate: today, description: 'qa original', lines: [
      { accountId: x, side: 'debit', amount: '5.00', memo: null }, { accountId: z, side: 'credit', amount: '5.00', memo: null }] }));
    await f.tenant(O, (tx) => L.correctManualEntry(tx, e, orig.entryId, { kind: 'entry', postingDate: today, description: 'qa replacement', lines: [
      { accountId: y, side: 'debit', amount: '5.00', memo: null }, { accountId: z, side: 'credit', amount: '5.00', memo: null }] }));
    expect(must(`SELECT count(*), coalesce(sum(base_amount), 0)::numeric(20,4)::text FROM public.journal_line WHERE account_id = '${x}'`, f.db).rows).toEqual([['2', '0.0000']]);
    await refusedRaw(e, x, true, C4);
  });
  it('the passing twin: the same shape with no line and no child flips', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    await flipRaw(e, id, true);
    expect(read(id)!.slice(0, 2)).toEqual(['credit', 'true']);
  });
});

describe('editAccount (ruling §3): one transaction, codes mapped, the name rolled back with a refusal', () => {
  const edit = (e: string, id: string, b: { name: string; contra: boolean }) => f.tenant(O, (tx) => L.editAccount(tx, e, id, b));
  const code = async (p: Promise<unknown>) => { const x: any = await p.then(() => null, (err) => err); return x?.code ?? null; };
  // Mutant: editAccount writing the name only, or the flag without the trigger's side.
  it('an unused plain asset: name and contra change together; side credit', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    await edit(e, id, { name: 'Boat depreciation', contra: true });
    expect(read(id)).toEqual(['credit', 'true', 'Boat depreciation']);
  });
  it('the name unchanged and contra unchanged is a quiet success', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    const name = read(id)![2]!;
    await edit(e, id, { name, contra: false });
    expect(read(id)).toEqual(['debit', 'false', name]);
  });
  // Mutants: a refusal mapped to the wrong code; the rename committed before the refused flip.
  it('has entries -> contra_has_entries, and the new name is not saved', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    const before = read(id);
    await use(e, id);
    expect(await code(edit(e, id, { name: 'Renamed too', contra: true }))).toBe('contra_has_entries');
    expect(read(id)).toEqual(before);
  });
  it('has sub-accounts -> contra_has_children, the name not saved', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    hand(e, '1000-001-001', id);
    const before = read(id);
    expect(await code(edit(e, id, { name: 'Renamed too', contra: true }))).toBe('contra_has_children');
    expect(read(id)).toEqual(before);
  });
  it('under a contra account -> contra_parent', async () => {
    const e = await ent();
    const p = hand(e, '1000-001', acct(f.db, e, 'assets').id, 'asset', true);
    const c = hand(e, '1000-001-001', p, 'asset', true);
    expect(await code(edit(e, c, { name: read(c)![2]!, contra: false }))).toBe('contra_parent');
  });
  it('a system or custodial account -> not_editable (as renameAccount)', async () => {
    const e = await ent();
    expect(await code(edit(e, acct(f.db, e, 'suspense').id, { name: 'x', contra: true }))).toBe('not_editable');
  });
  it('a name rename alone on an account with entries still works (the lock is on the flag only)', async () => {
    const e = await ent();
    const id = hand(e, '1000-001', acct(f.db, e, 'assets').id);
    await use(e, id);
    await edit(e, id, { name: 'Only the name', contra: false });
    expect(read(id)).toEqual(['debit', 'false', 'Only the name']);
  });
});
