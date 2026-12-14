// POLY-219: correcting a posted imported entry, the thin slice end to end (ruling §1, §3, §4; §8.1, §8.2, §8.5).
// The ledger call (correctImportEntry) and the route (POST …/correct kind 'import'). Texts and codes: ruling @ 739064d4.
// Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world } from './helpers/feeds';
import { draftOf, statusOf, type World } from './helpers/posting';
import { CORRECTED_201, line } from './helpers/manual';
import { bankLinesOf, bankTotal, correctImport, correctImportRoute, draftsOf, importBody, linkOf, managerLinesOf, newCategory, postedImport, reversalOf } from './helpers/import-correct';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => { await disconnect(); });

describe('correctImportEntry: the category change of one imported row (D1, ruling §3)', () => {
  it('reverses E and posts R marked import, replacing E, dated as E, with the new category; the draft moves to R and the row stays posted  [red if: no correctImportEntry, R written manual, E left live, the draft left on E]', async () => {
    const E = await postedImport(w, 1);
    const dining = await newCategory(w);
    const out = await correctImport(w, w.manager, E.entry, importBody([line(dining, 'debit', bankTotal(E.rows))], 'Dinner, not groceries'));
    expect(out).toEqual(CORRECTED_201);
    const R = out.replacement.entryId;
    expect(reversalOf(db, E.entry), 'E is reversed by the reversal the call returned').toBe(out.reversal.entryId);
    expect(linkOf(db, R)).toEqual({ sourceRef: 'import', replaces: E.entry, reverses: '', date: linkOf(db, E.entry).date });
    expect(draftsOf(db, E.entry), 'no draft is left on E').toEqual([]);
    expect(draftOf(db, E.rows[0]!.id)!.entryId).toBe(R);
    expect(statusOf(db, E.rows[0]!.id)).toBe('posted');
    expect(managerLinesOf(db, R).map((l) => [l[0], Number(l[2]).toFixed(2)])).toEqual([[dining, bankTotal(E.rows)]]); // numeric(20,4) reads 10.2500
  });
});

describe('a replacement of an import is itself correctable (the Principal\'s walk, finding 4)', () => {
  it('R1, the import replacement of E, is corrected again: R2 is import, replaces R1, R1 reversed, every draft on R2, E untouched  [red if: R1 refused as not_correctable, or a second change goes nowhere]', async () => {
    const E = await postedImport(w, 1);
    const first = await newCategory(w);
    const second = await newCategory(w);
    const one = await correctImport(w, w.manager, E.entry, importBody([line(first, 'debit', bankTotal(E.rows))]));
    const R1 = one.replacement.entryId;
    const two = await correctImport(w, w.manager, R1, importBody([line(second, 'debit', bankTotal(E.rows))]));
    expect(two).toEqual(CORRECTED_201);
    const R2 = two.replacement.entryId;
    expect(reversalOf(db, R1), 'R1 is reversed by the second call').toBe(two.reversal.entryId);
    expect(linkOf(db, R2)).toEqual({ sourceRef: 'import', replaces: R1, reverses: '', date: linkOf(db, E.entry).date });
    expect(draftsOf(db, R1)).toEqual([]);
    expect(draftOf(db, E.rows[0]!.id)!.entryId).toBe(R2);
    expect(statusOf(db, E.rows[0]!.id)).toBe('posted');
    expect(bankLinesOf(db, R2)).toEqual(bankLinesOf(db, E.entry));
    expect(managerLinesOf(db, R2).map((l) => l[0])).toEqual([second]);
  });
});

describe('a grouped entry moves whole (ruling §8.1, T1)', () => {
  it('every draft of a 3-row grouped entry links R after the correction; the count equals the bank rows  [red if: only some drafts move, LIMIT 1]', async () => {
    const E = await postedImport(w, 3);
    expect(draftsOf(db, E.entry)).toHaveLength(3);
    const out = await correctImport(w, w.manager, E.entry, importBody([line(w.suspense, 'debit', bankTotal(E.rows))]));
    expect(draftsOf(db, out.replacement.entryId)).toEqual([...E.drafts].sort());
    expect(draftsOf(db, E.entry)).toEqual([]);
  });
});

describe('the bank lines come from E, never from the body (ruling §8.2, M5, T14)', () => {
  it('a body carrying bank amount, account, memo and date fields (cast) changes nothing: R\'s bank lines equal E\'s byte for byte, in E\'s order  [red if: a bank line built from the request]', async () => {
    const E = await postedImport(w, 2, { amounts: ['-40.00', '-2.50'] });
    const before = bankLinesOf(db, E.entry);
    expect(before).toHaveLength(2);
    const body = {
      ...importBody([line(w.suspense, 'debit', bankTotal(E.rows))]),
      bankLines: [{ accountId: w.expenses, amount: '-999.00', memo: 'planted' }], amount: '-999.00', accountId: w.expenses, memo: 'planted', postingDate: '2026-01-20',
    };
    const out = await correctImport(w, w.manager, E.entry, body);
    expect(bankLinesOf(db, out.replacement.entryId)).toEqual(before);
    expect(linkOf(db, out.replacement.entryId).date).toBe(linkOf(db, E.entry).date);
  });
});

describe('the route: POST …/correct with kind import (ruling §4)', () => {
  it('a manager gets 201 {reversal, replacement}; R is import and replaces E; E is reversed  [red if: the route does not dispatch kind import, or posts a manual reclassification (§8.5)]', async () => {
    const E = await postedImport(w, 1);
    const a = await correctImportRoute(w, w.manager, E.entry, importBody([line(w.income, 'debit', bankTotal(E.rows))], 'Refund misfiled'));
    expect(a.status, a.text).toBe(201);
    expect(a.body).toEqual(CORRECTED_201);
    expect(linkOf(db, a.body.replacement.entryId)).toMatchObject({ sourceRef: 'import', replaces: E.entry });
    expect(reversalOf(db, E.entry)).toBe(a.body.reversal.entryId);
    expect(draftOf(db, E.rows[0]!.id)!.entryId).toBe(a.body.replacement.entryId);
  });
  it('an unknown field in the body is 400 invalid (z.strictObject) and writes nothing  [red if: the route schema is not strict]', async () => {
    const E = await postedImport(w, 1);
    const a = await correctImportRoute(w, w.manager, E.entry, { ...importBody([line(w.income, 'debit', bankTotal(E.rows))]), bankLines: [] });
    expect(a.status, a.text).toBe(400);
    expect(a.body).toEqual({ code: 'invalid' });
    expect(reversalOf(db, E.entry)).toBeNull();
  });
});
