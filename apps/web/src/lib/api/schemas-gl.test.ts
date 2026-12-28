// POLY-206 (POLY-206d), seceng G6 and G13: the General Ledger read bodies are strict, so a key the read adds (an actorId on a trail entry, legs
// on a journal row, an id on a computed equity line) is a 500, never a leak. A guard, green on the seam; titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { accountRegister, chartTree, journalList, ledgerEntry } from './schemas.ts';

const U = '0f8e2b1c-4d3a-4b5c-8d6e-7f8091a2b3c4';
const leg = { accountId: U, number: '1460', path: 'Assets › Petty cash', side: 'debit', amount: '12.00', memo: null, taxTag: null, class: 'asset', normalSide: 'debit', contra: false, custodial: false };
const register = {
  account: { id: U, number: '1460', name: 'Petty cash', path: 'Assets › Petty cash', class: 'asset', normalSide: 'debit', contra: false, inactive: false, custodial: null },
  asOf: '2026-03-31', balance: '1758.51',
  rows: [{ entryId: U, journalNumber: '7', postingDate: '2026-02-15', description: 'x', status: 'posted', debit: '0.00', credit: '30.00', balance: '1758.51', lastOfYear: false, link: null }],
  page: 1, size: 25, total: 1,
};
const list = {
  rows: [{ entryId: U, journalNumber: '7', postingDate: '2026-02-15', description: 'x', postedBy: { kind: 'former' }, status: 'posted', amount: '30.00', reverses: null, reversedBy: null, corrects: [] }],
  from: '2026-01-01', to: '2026-03-31', sort: 'date_desc', page: 1, size: 25, total: 1, allTotal: 1,
};
const trail = { journalNumber: '5', role: 'original', depth: 1, postingDate: '2026-02-10', postedBy: { kind: 'former' }, postedAt: '2026-02-10T10:00:00.000Z', lines: [leg], replacedBy: [] };
const entry = {
  entryId: U, journalNumber: '7', postingDate: '2026-02-12', description: 'x', postedBy: { kind: 'former' }, postedAt: '2026-02-12T10:00:00.000Z',
  status: 'corrected', source: 'entry', amount: '70.00', lines: [leg], trail: [trail], reverses: null, reversedBy: null, canCorrect: false,
};
const plus = <T extends object>(o: T, k: string, v: unknown = 'x'): T => ({ ...o, [k]: v });

describe('G6: each GL body is strict at every level', () => {
  it('the samples parse (the control) [red if: the schema no longer admits the seam\'s shape]', () => {
    expect(accountRegister.safeParse(register).success).toBe(true);
    expect(journalList.safeParse(list).success).toBe(true);
    expect(ledgerEntry.safeParse(entry).success).toBe(true);
  });
  it('an actorId (or actor_id) anywhere in the entry is refused: top level, trail entry, leg [red if: a level is a plain z.object]', () => {
    for (const k of ['actorId', 'actor_id']) {
      expect(ledgerEntry.safeParse(plus(entry, k)).success, `entry.${k}`).toBe(false);
      expect(ledgerEntry.safeParse({ ...entry, trail: [plus(trail, k)] }).success, `trail.${k}`).toBe(false);
      expect(ledgerEntry.safeParse({ ...entry, lines: [plus(leg, k)] }).success, `leg.${k}`).toBe(false);
    }
  });
  it('a journal row with legs, and a register row with who posted, are refused [red if: the list carries lines (G9) or the register a postedBy (G4)]', () => {
    expect(journalList.safeParse({ ...list, rows: [plus(list.rows[0]!, 'lines', [leg])] }).success).toBe(false);
    expect(registerSafe(plus(register.rows[0]!, 'postedBy', { kind: 'former' }))).toBe(false);
  });
  it('a leg carries nothing of the custodial account but the boolean (Q-S1) [red if: a custodial object or mask reaches a leg]', () => {
    expect(ledgerEntry.safeParse({ ...entry, lines: [{ ...leg, custodial: { id: U } }] }).success).toBe(false);
    expect(ledgerEntry.safeParse({ ...entry, lines: [plus(leg, 'numberLast4', '1234')] }).success).toBe(false);
  });
  it('POLY-198: a postedBy is a member with a name or a former member with none; the nameless {kind:"manager"} is no longer an answer, and no id rides along [red if: the union keeps the viewer\'s variant or admits extra keys]', () => {
    const withBy = (postedBy: unknown) => journalList.safeParse({ ...list, rows: [{ ...list.rows[0]!, postedBy }] }).success;
    expect(withBy({ kind: 'member', name: 'Mara' }), 'member').toBe(true);
    expect(withBy({ kind: 'former' }), 'former').toBe(true);
    expect(withBy({ kind: 'manager' }), 'manager').toBe(false);
    expect(withBy({ kind: 'former', name: 'Mara' }), 'former with a name').toBe(false);
    expect(withBy({ kind: 'member', name: 'Mara', userId: U }), 'member with an id').toBe(false);
  });
  it('money is two decimals: 4 places and a bare integer are refused [red if: the money pattern widens]', () => {
    for (const balance of ['1758.5100', '1758', '1,758.51']) expect(accountRegister.safeParse({ ...register, balance }).success, balance).toBe(false);
  });
});

describe('G13: the computed equity lines are two figures and nothing else', () => {
  it('chartTree.equity refuses an id or any third key [red if: the equity object is not strict]', () => {
    const shape = (chartTree as any).shape?.equity ?? (chartTree as any)._def?.shape?.()?.equity;
    expect(shape, 'chartTree has an equity field').toBeDefined();
    expect(shape.safeParse({ retainedEarnings: '2400.00', netIncome: '-5491.49' }).success).toBe(true);
    expect(shape.safeParse({ retainedEarnings: '2400.00', netIncome: '-5491.49', id: U }).success).toBe(false);
  });
});

function registerSafe(row: unknown): boolean {
  return accountRegister.safeParse({ ...register, rows: [row] }).success;
}
