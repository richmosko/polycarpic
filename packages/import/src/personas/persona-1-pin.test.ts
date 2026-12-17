// POLY-202 plan item 2: making salary and cardPayment optional must not move persona 1's data. The hash covers every row of every account
// over the whole history and every reported balance; it was taken on b7c5c4286, before the type change.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { balanceAt, generatePersonaRows } from './generate.ts';
import { persona1 } from './persona-1.ts';

const PIN = 'a172e8680f9c378ac4bdf90a67454aa18940c7e2a3aa95e5d7b9d5c6541f7c9f';

const digest = (p: typeof persona1): string => {
  const h = createHash('sha256');
  for (const a of p.accounts) {
    h.update(JSON.stringify(generatePersonaRows(p, a.ref, { from: p.historyFrom, to: p.historyTo })));
    h.update(JSON.stringify(balanceAt(p, a.ref)));
  }
  return h.digest('hex');
};

describe('persona 1 is pinned', () => {
  it('every row over the whole history and every balance hash to the value taken before the change [red if: the type change moves a row]', () => {
    expect(digest(persona1)).toBe(PIN);
  });
  it('control: one cent on one recurring payee moves the hash', () => {
    const r0 = persona1.recurring[0]!;
    expect(digest({ ...persona1, recurring: [{ ...r0, amountCents: r0.amountCents - 1 }, ...persona1.recurring.slice(1)] })).not.toBe(PIN);
  });
});
