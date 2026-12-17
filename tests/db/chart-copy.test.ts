// POLY-209d: the copy of another entity's chart at setup (ruling §2 copy steps 1 to 6, T3, T5's import half; seceng-209-read.md W5, W6 and
// the note on a contra account with children). The source is changed only through the product functions of @poly/ledger as its owner,
// except where a title says a superuser plant (a row the product cannot make). Expected rows are the source's own, read back, never a
// literal list. Titles end [red if: <mutation>].
// Red before the build: copyChart, copySources and COPY_ROW_CAP do not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, runAs, type LedgerFx } from './helpers/ledger';
import { acct } from './helpers/chart';
import { CORP_LABELS, copyAs, createAs, ledgerRefusal, sideOf, tplName } from './helpers/chart-templates';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });

const O = ID.owner;
const rows = (sql: string) => must(sql, f.db).rows;
const val = (sql: string) => rows(sql)[0]![0]!;
const idOf = (e: string, number: string) => val(`SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND number = '${number}'`);
const as = <T>(fn: (tx: any) => Promise<T>) => f.tenant(O, fn);
const entities = () => Number(val(`SELECT count(*) FROM public.entity`));

/** The copyable rows of a source (ruling §2 step 4): active, no system_key, no custodial account. [number, name, parent number, class, side, contra, tag]. */
const copyable = (e: string) => rows(`SELECT a.number, a.name, p.number, a.class, a.normal_side, a.contra::text, coalesce(a.tax_tag, '')
    FROM public.ledger_account a JOIN public.ledger_account p ON p.id = a.parent_id
    WHERE a.entity_id = '${e}' AND a.system_key IS NULL AND a.custodial_account_id IS NULL AND a.inactive_at IS NULL ORDER BY a.number COLLATE "C"`);
/** Every row of the chart's own making in a target (it holds no custodial or inactive row after a copy). */
const ownRows = (e: string) => rows(`SELECT a.number, a.name, p.number, a.class, a.normal_side, a.contra::text, coalesce(a.tax_tag, '')
    FROM public.ledger_account a JOIN public.ledger_account p ON p.id = a.parent_id
    WHERE a.entity_id = '${e}' AND a.system_key IS NULL ORDER BY a.number COLLATE "C"`);
const groupNames = (e: string) => rows(`SELECT system_key, number, name FROM public.ledger_account WHERE entity_id = '${e}' AND system_key IS NOT NULL ORDER BY number COLLATE "C"`);

/**
 * The T3 source: a Trust changed every way the ruling names.
 *  renamed 5205; removed 5180; inactive 7065; added rows in income, 5000, equity and assets; a custodial account;
 *  5150 Rental property emptied, flipped to contra (editAccount), an account added under it after the flip, and the template child 5155
 *  re-added under it with its template number (superuser plant: Add account never takes a number).
 */
async function t3Source(): Promise<string> {
  const s = await createAs(f, O, 'trust');
  await as((tx) => L.renameAccount(tx, s, idOf(s, '5205'), 'Corporate trustee fees'));
  for (const num of ['5180', '5175', '5170', '5165', '5160', '5155']) await as((tx) => L.removeAccount(tx, s, idOf(s, num)));
  await as((tx) => L.setAccountInactive(tx, s, idOf(s, '7065'), true));
  await as((tx) => L.createAccount(tx, s, { parentId: idOf(s, '5200'), name: 'Investment committee stipend', taxTag: 'fiduciary_fee' }));
  await as((tx) => L.createAccount(tx, s, { parentId: idOf(s, '4400'), name: 'Treasury bill interest', taxTag: 'interest' }));
  await as((tx) => L.createAccount(tx, s, { parentId: idOf(s, '3300'), name: 'Forgiven family loan' }));
  await as((tx) => L.createAccount(tx, s, { parentId: acct(f.db, s, 'assets').id, name: 'Sailboat' }));
  await as((tx) => L.createCustodialAccount(tx, { entityId: s, name: 'Trust checking', institution: 'Bank Q', accountType: 'checking' }));
  await as((tx) => L.editAccount(tx, s, idOf(s, '5150'), { name: 'Rental property', contra: true }));
  await as((tx) => L.createAccount(tx, s, { parentId: idOf(s, '5150'), name: 'Tenant reimbursements', taxTag: 'rental_expense' }));
  must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, contra, currency, parent_id, tax_tag)
    VALUES ('${s}', '5155', 'Repairs and maintenance', 'expense', 'credit', true, 'USD', '${idOf(s, '5150')}', 'rental_expense')`, f.db);
  return s;
}

describe('T3: copy fidelity, row for row', () => {
  let s: string;
  let t: { id: string; categories: number; others: number };
  beforeAll(async () => { s = await t3Source(); t = await copyAs(f, O, 'trust', s); });

  // Mutants: renumbering (Add account per row); matching without the parent or contra terms; an inactive or custodial row copied;
  // a removed template row left in the target; a rename not carried.
  it('the target\'s own rows equal the source\'s copyable rows on number, name, parent number, class, side, contra and tag [red if: any row differs]', () => {
    expect(ownRows(t.id)).toEqual(copyable(s));
  });
  it('the flipped 5150 is contra in the target with its accounts under it, and 5155 sits under it contra with its template number [red if: the copy flips contra with editAccount (C3 refuses), or matches 5155 without the contra term]', () => {
    const got = rows(`SELECT a.number, a.contra::text, a.normal_side, p.number FROM public.ledger_account a JOIN public.ledger_account p ON p.id = a.parent_id
      WHERE a.entity_id = '${t.id}' AND p.number = '5150' ORDER BY a.number COLLATE "C"`);
    expect(got.map((r) => r[0])).toContain('5155');
    for (const r of got) expect([r[1], r[2]], r[0]).toEqual(['true', sideOf('expense', true)]);
    expect(val(`SELECT contra::text FROM public.ledger_account WHERE entity_id = '${t.id}' AND number = '5150'`)).toBe('true');
  });
  it('the source\'s system rows (group names) are the target\'s, and the target records the source\'s effective template [red if: group names are not copied, or chart_template is not the source\'s]', () => {
    expect(groupNames(t.id).map((r) => [r[0], r[2]])).toEqual(groupNames(s).map((r) => [r[0], r[2]]));
    expect(val(`SELECT coalesce(chart_template, 'NULL') FROM public.entity WHERE id = '${t.id}'`)).toBe('trust');
  });
  it('nothing custodial, nothing inactive and no 5180 or 7065 in the target [red if: a skipped row is copied, or a removed template row is left]', () => {
    expect(val(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${t.id}' AND (custodial_account_id IS NOT NULL OR inactive_at IS NOT NULL)`)).toBe('0');
    expect(val(`SELECT count(*) FROM public.custodial_account WHERE entity_id = '${t.id}'`)).toBe('0');
    expect(rows(`SELECT number FROM public.ledger_account WHERE entity_id = '${t.id}' AND number IN ('5180', '7065')`)).toEqual([]);
  });
  it('copyChart\'s counts: categories = income and expense rows copied, others = the rest [red if: the counts are of the template, or include system rows]', () => {
    const c = copyable(s);
    expect([t.categories, t.others]).toEqual([c.filter((r) => r[3] === 'income' || r[3] === 'expense').length, c.filter((r) => r[3] !== 'income' && r[3] !== 'expense').length]);
  });
});

describe('copies across templates and balance-sheet contra', () => {
  // A Corporation's group names travel with the copy into a Trust-typed target (the target takes the source's effective template).
  it('a Trust-typed entity copying an unchanged Corporation gets the Corporation rows and group names [red if: the target\'s type map wins]', async () => {
    const s = await createAs(f, O, 'business');
    const t = await copyAs(f, O, 'trust', s);
    expect(ownRows(t.id)).toEqual(copyable(s));
    for (const [key, [, name]] of Object.entries(CORP_LABELS)) expect(acct(f.db, t.id, key).name, key).toBe(name);
    expect([t.categories, t.others]).toEqual([64, 6]);
  });
  it('a hand-added contra account is copied as contra (the skipped-contra toast is not built, ruling §6) [red if: a contra row is skipped]', async () => {
    const s = await createAs(f, O, 'business');
    const a = await as((tx) => L.createAccount(tx, s, { parentId: idOf(s, '1600'), name: 'Accumulated depreciation vehicles', contra: true }));
    const t = await copyAs(f, O, 'business', s);
    expect(rows(`SELECT contra::text FROM public.ledger_account WHERE entity_id = '${t.id}' AND number = '${a.number}'`)).toEqual([['true']]);
  });
});

describe('copy_row (Addendum 1 §3): each ruled reason names the source row, and the whole creation rolls back', () => {
  const totals = () => [entities(), Number(val(`SELECT count(*) FROM public.membership`)), Number(val(`SELECT count(*) FROM public.ledger_account`))];
  /** Copy `s` as a `type`; expect copy_row with exactly this row and reason, and nothing written. */
  async function refusedRow(s: string, type: string, row: { number: string; name: string; reason: string }): Promise<void> {
    const before = totals();
    const name = tplName('qa-copy-row');
    expect(await ledgerRefusal(copyAs(f, O, type, s, name))).toEqual({ code: 'copy_row', row });
    expect(totals(), 'no entity, membership or account written').toEqual(before);
    expect(val(`SELECT count(*) FROM public.entity WHERE name = '${name}'`)).toBe('0');
  }
  // bad_number: a template row outside the four groups re-created because its contra differs; P7 refuses its 4-digit number to poly_app.
  // (Inside a group the re-creation passes: T3's 5150.)
  it('bad_number: a Corporation source with 1605 made non-contra [red if: the re-creation passes silently renumbered, or another reason or row is named]', async () => {
    const s = await createAs(f, O, 'business');
    await as((tx) => L.editAccount(tx, s, idOf(s, '1605'), { name: 'Accumulated depreciation', contra: false }));
    await refusedRow(s, 'business', { number: '1605', name: 'Accumulated depreciation', reason: 'bad_number' });
  });
  it('bad_number: a Trust source with 3400 made non-contra [red if: as above]', async () => {
    const s = await createAs(f, O, 'trust');
    await as((tx) => L.editAccount(tx, s, idOf(s, '3400'), { name: 'Distributions to beneficiaries', contra: false }));
    await refusedRow(s, 'trust', { number: '3400', name: 'Distributions to beneficiaries', reason: 'bad_number' });
  });
  it('bad_number (Addendum 2 point 7): a Corporation source with 2200 Shareholder loans made contra, a liability outside the groups [red if: as above]', async () => {
    const s = await createAs(f, O, 'business');
    await as((tx) => L.editAccount(tx, s, idOf(s, '2200'), { name: 'Shareholder loans', contra: true }));
    await refusedRow(s, 'business', { number: '2200', name: 'Shareholder loans', reason: 'bad_number' });
  });
  // duplicate: two template rows' names swapped in the source; renaming 5205 meets 5210, which still holds that name.
  it('duplicate: 5205 and 5210\'s names swapped in the source [red if: the rename passes by a temporary name, or another row or reason is named]', async () => {
    const s = await createAs(f, O, 'trust');
    await as((tx) => L.renameAccount(tx, s, idOf(s, '5205'), 'Swap holder'));
    await as((tx) => L.renameAccount(tx, s, idOf(s, '5210'), 'Trustee fees'));
    await as((tx) => L.renameAccount(tx, s, idOf(s, '5205'), 'Co-trustee and special trustee fees'));
    await refusedRow(s, 'trust', { number: '5205', name: 'Co-trustee and special trustee fees', reason: 'duplicate' });
  });
  // bad_name: a source name today's rule refuses. Superuser fixture (the product refuses to write it): a left-to-right mark (U+200E) in 5205's name. 0050's CHECK is NOT VALID, so a row written before 0050 can hold one: the plant drops the CHECK, writes, and re-adds it NOT VALID in one transaction, as 0050 left it.
  it('bad_name: a source row whose name holds a hidden character [red if: the name is copied, or another reason is named]', async () => {
    const s = await createAs(f, O, 'trust');
    const hidden = `Trustee${String.fromCodePoint(0x200e)}fees`;
    const r = runAs(f.db, null, `BEGIN; ALTER TABLE public.ledger_account DROP CONSTRAINT ledger_account_name_text_check; UPDATE public.ledger_account SET name = 'Trustee' || chr(8206) || 'fees' WHERE entity_id = '${s}' AND number = '5205'; ALTER TABLE public.ledger_account ADD CONSTRAINT ledger_account_name_text_check CHECK (name !~ '[\\x01-\\x1f\\x7f-\\x9f\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]') NOT VALID; COMMIT;`);
    expect(r.ok, `fixture: the superuser rename: ${r.err}`).toBe(true);
    await refusedRow(s, 'trust', { number: '5205', name: hidden, reason: 'bad_name' });
  });
});

describe('copy_source at the ledger (T4 / W5; the route\'s byte-equal bodies are chart-copy-routes.test.ts)', () => {
  // M is manager and V viewer of the seed's E; X is no member. A viewer passes a check written as has_role(…, 'viewer').
  it.each([['a viewer', ID.viewer], ['a non-member', ID.outsider]] as const)('%s of the source gets copy_source and nothing is created [red if: the check is visibility, not manager]', async (_l, uid) => {
    const before = entities();
    const r = await ledgerRefusal(copyAs(f, uid, 'trust', f.S.entity));
    expect(r).toEqual({ code: 'copy_source' });
    expect(entities()).toBe(before);
  });
  it('positive: the manager of the same source copies it [red if: the check asks for owner]', async () => {
    const t = await copyAs(f, ID.manager, 'business', f.S.entity);
    expect(ownRows(t.id)).toEqual(copyable(f.S.entity));
  });
});

describe('§2 reads: copySources', () => {
  it('lists the entities the caller manages or owns with their copyable counts, a zero total included; never a viewer seat or a purged entity [red if: a viewer seat is listed, or an empty source is dropped]', async () => {
    const empty = await createAs(f, O, 'holding');
    const full = await createAs(f, O, 'trust');
    const gone = await createAs(f, O, 'trust');
    must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${gone}'`, f.db);
    const mine: any[] = await as((tx) => L.copySources(tx));
    const byId = new Map(mine.map((x) => [x.id, x]));
    expect([byId.get(empty)?.categories, byId.get(empty)?.others]).toEqual([0, 0]);
    expect([byId.get(full)?.categories, byId.get(full)?.others, byId.get(full)?.type]).toEqual([49, 6, 'trust']);
    expect(byId.has(gone)).toBe(false);
    const viewer: any[] = await f.tenant(ID.viewer, (tx) => L.copySources(tx));
    expect(viewer.map((x) => x.id)).not.toContain(f.S.entity);
    const manager: any[] = await f.tenant(ID.manager, (tx) => L.copySources(tx));
    expect(manager.map((x) => x.id)).toContain(f.S.entity);
  });
});

// Addendum 8 @ 8f57e8b3: an active row under an inactive parent (L4 reactivates a child with no parent condition) is skipped with its parent.
// 5205 and 5210 go inactive, then 5200 (L2 met), then 5205 is reactivated (since POLY-190 C9, planted: see the case). copyable is recursive, so copyChart, copyPreview and copySources agree.
describe('Addendum 8: an active child under an inactive parent', () => {
  it('the copy succeeds; 5200 and 5205 are absent from the target, from Copy Preview and from copySources\' counts [red if: copyable is not recursive (the copy answers 500)]', async () => {
    const s = await createAs(f, O, 'trust');
    for (const n of ['5205', '5210', '5200']) await as((tx) => L.setAccountInactive(tx, s, idOf(s, n), true));
    // POLY-190 C9 refuses this reactivation now; the state stays reachable from rows written before 0063 (a restore), so it is planted the way such
    // a row arrives: the lifecycle trigger off for one superuser statement, then put back in the mode it had.
    const mode = val(`SELECT tgenabled FROM pg_trigger WHERE tgrelid = 'public.ledger_account'::regclass AND tgname = 'ledger_account_45_lifecycle'`);
    must(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_45_lifecycle;
      UPDATE public.ledger_account SET inactive_at = NULL WHERE id = '${idOf(s, '5205')}';
      ALTER TABLE public.ledger_account ${mode === 'A' ? 'ENABLE ALWAYS' : 'ENABLE'} TRIGGER ledger_account_45_lifecycle; COMMIT;`, f.db);
    // the fixture's own check: the state Addendum 8 §1 says is reachable
    expect(rows(`SELECT number, (inactive_at IS NULL)::text FROM public.ledger_account WHERE entity_id = '${s}' AND number IN ('5200', '5205', '5210') ORDER BY number`))
      .toEqual([['5200', 'false'], ['5205', 'true'], ['5210', 'false']]);
    const pv = await as((tx) => L.copyPreview(tx, s));
    const pvNumbers = pv.rows.map((r: { number: string }) => r.number);
    for (const n of ['5200', '5205', '5210']) expect(pvNumbers, `preview ${n}`).not.toContain(n);
    expect([pv.categories, pv.others]).toEqual([49 - 3, 6]);
    const src = (await as((tx) => L.copySources(tx)) as any[]).find((x) => x.id === s);
    expect([src.categories, src.others]).toEqual([pv.categories, pv.others]);
    const t = await copyAs(f, O, 'trust', s);
    expect([t.categories, t.others]).toEqual([pv.categories, pv.others]);
    expect(val(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${t.id}' AND number IN ('5200', '5205', '5210')`)).toBe('0');
  });
});

describe('T5 (import half): the number is taken only on the copy\'s own path', () => {
  it('createAccountAt is exported from neither @poly/ledger nor @poly/ledger/chart; copyChart and COPY_ROW_CAP are [red if: createAccountAt is exported]', async () => {
    const chart: any = await import('../../packages/ledger/src/chart-types.ts'); // the package's ./chart subpath
    expect('createAccountAt' in L).toBe(false);
    expect('createAccountAt' in chart).toBe(false);
    expect(typeof L.copyChart).toBe('function');
    expect(L.COPY_ROW_CAP).toBe(500);
  });
});
