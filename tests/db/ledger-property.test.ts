// POLY-107c: the trial balance is zero after random postings (G2; arch-ruling assertion 18, security-conditions R7).
// A generated plan of 200+ operations over two entities: balanced postings of 2 to 5 lines, refused unbalanced attempts, and corrections
// (reversal plus replacement). After each run: per entity the balances sum to zero, at least one balance is not zero (so a balances() that
// returns nothing cannot pass), and every balance equals an independent sum read as the superuser. The seed is logged and can be replayed with
// POLY_PROP_SEED. fast-check is an exact-pinned root devDependency (R7) and appears in no runtime dependency list.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, scratchEntity, type LedgerFx } from './helpers/ledger';

let f: LedgerFx;
let L: typeof import('../../packages/ledger/src/index.ts');
const O = ID.owner;
let tag = 0;

beforeAll(async () => {
  f = await ledgerFixture();
  L = await import('../../packages/ledger/src/index.ts');
});
afterAll(async () => { await f?.close(); });

const cents = (c: number) => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}00`;
const signed = (c: number) => (c < 0 ? `-${cents(-c)}` : cents(c));

type Op =
  | { kind: 'post'; entity: 0 | 1; amounts: number[]; day: number }
  | { kind: 'bad'; entity: 0 | 1; amounts: number[]; skew: number }
  | { kind: 'correct'; entity: 0 | 1; pick: number; amounts: number[]; day: number };

const amount = fc.integer({ min: 1, max: 5_000_000 }).chain((n) => fc.boolean().map((neg) => (neg ? -n : n)));
const amounts = fc.array(amount, { minLength: 1, maxLength: 4 });
const entity = fc.constantFrom<0 | 1>(0, 1);
const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 6, arbitrary: fc.record({ kind: fc.constant('post' as const), entity, amounts, day: fc.integer({ min: 1, max: 27 }) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('bad' as const), entity, amounts, skew: fc.integer({ min: 1, max: 99_999 }) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('correct' as const), entity, pick: fc.nat(1000), amounts, day: fc.integer({ min: 1, max: 27 }) }) },
);

/** The N-1 chosen amounts plus a closing line that makes the entry sum to zero; never a zero line (a zero native amount is refused). */
function balanced(a: number[]): number[] {
  let sum = a.reduce((x, y) => x + y, 0);
  const lines = a.slice();
  if (sum === 0) { const d = lines[0] === -7 ? 8 : 7; lines[0] = lines[0]! + d; sum += d; }
  if (lines.some((x) => x === 0)) throw new Error('generator produced a zero line');
  return [...lines, -sum];
}

describe('the trial balance is zero after random postings', () => {
  it('over 200+ operations per run, two entities, with refused attempts and corrections', async () => {
    const seed = process.env.POLY_PROP_SEED ? Number(process.env.POLY_PROP_SEED) : Date.now() % 2_147_483_647;
    console.info(`ledger-property seed: ${seed} (replay with POLY_PROP_SEED=${seed})`);
    const plan = fc.array(op, { minLength: 200, maxLength: 260 });
    await fc.assert(fc.asyncProperty(plan, async (ops) => {
      const ents = [await scratchEntity(f, O), await scratchEntity(f, O)];
      const accts = ents.map((e) => ['1000', '1100', '4000', '5000'].map((n) => must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${e}', '${n}-${++tag % 900 + 100}', 'a-${n}', 'asset', 'debit', 'USD', (SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND system_key = 'assets')) RETURNING id`, f.db).rows[0][0]!));
      const lines = (i: number, a: number[]) => a.map((c, k) => ({ accountId: accts[i]![k % 4]!, currency: 'USD', nativeAmount: signed(c), baseAmount: signed(c) }));
      const date = (d: number) => `2026-03-${String(d).padStart(2, '0')}`;
      const plain: string[][] = [[], []]; // entries that may still be corrected (posted, not reversals, not yet corrected)
      let posted = 0, refused = 0, corrected = 0;
      // two guaranteed uncorrected postings per entity so that the books are never empty
      for (const i of [0, 1] as const) for (const c of [12_345, 777]) {
        await f.tenant(O, (tx) => L.postEntry(tx, { sourceRef: 'manual', entityId: ents[i]!, postingDate: date(1), description: 'seed', lines: lines(i, [c, -c]) }));
        posted++;
      }
      for (const o of ops) {
        const i = o.entity;
        if (o.kind === 'post') {
          const p = await f.tenant(O, (tx) => L.postEntry(tx, { sourceRef: 'manual', entityId: ents[i]!, postingDate: date(o.day), description: 'p', lines: lines(i, balanced(o.amounts)) }));
          plain[i]!.push(p.id); posted++;
        } else if (o.kind === 'bad') {
          // unbalanced by `skew` cents: refused by the package's own check, and (raw, around the package) by the database at commit
          const bad = [...balanced(o.amounts)];
          bad[bad.length - 1] = bad[bad.length - 1]! - o.skew;
          const before = Number(must(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${ents[i]}'`, f.db).rows[0][0]);
          await expect(f.tenant(O, (tx) => L.postEntry(tx, { sourceRef: 'manual', entityId: ents[i]!, postingDate: date(1), description: 'bad', lines: lines(i, bad) }))).rejects.toThrow();
          const raw = await f.tenant(O, async (tx) => {
            const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-03-01', 'raw-bad', 'manual') RETURNING id`, [ents[i]]))[0].id;
            for (let k = 0; k < bad.length; k++)
              await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5, $5)`, [id, ents[i], k + 1, accts[i]![k % 4], signed(bad[k]!)]);
          }).then(() => 'committed', (e: any) => e?.code ?? e?.cause?.code ?? String(e));
          expect(raw, 'an unbalanced entry never commits').toBe('23514');
          expect(Number(must(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${ents[i]}'`, f.db).rows[0][0]), 'nothing of a refused attempt persists').toBe(before);
          refused++;
        } else {
          const pool = plain[i]!; // the two guaranteed postings are not in it, so they are never corrected
          if (pool.length === 0) continue;
          const original = pool[o.pick % pool.length]!;
          const r = await f.tenant(O, (tx) => L.correctEntry(tx, original, { sourceRef: 'manual', postingDate: date(o.day), description: 'fix', lines: lines(i, balanced(o.amounts)) }));
          plain[i] = plain[i]!.filter((x) => x !== original);
          plain[i]!.push(r.replacement!.id); // a replacement may itself be corrected
          corrected++; posted += 2;
        }
      }
      // the trial balance
      let nonZero = 0;
      for (const [i, e] of ents.entries()) {
        const bal = await f.tenant(O, (tx) => L.balances(tx, e!, '2999-12-31'));
        const scaled = bal.map((b) => BigInt(b.balance.replace('.', '')) * (/\./.test(b.balance) ? 1n : 10_000n));
        expect(scaled.reduce((x, y) => x + y, 0n), `entity ${i}: the balances sum to zero`).toBe(0n);
        nonZero += scaled.filter((x) => x !== 0n).length;
        expect(bal.filter((b) => b.balance !== '0.0000' && BigInt(b.balance.replace('.', '')) !== 0n).length, `entity ${i} has a non-zero balance`).toBeGreaterThan(0);
        for (const b of bal) {
          const sql = must(`SELECT coalesce(sum(l.base_amount), 0)::text FROM public.journal_line l JOIN public.journal_entry j ON j.id = l.entry_id WHERE l.account_id = '${b.accountId}' AND j.entity_id = '${e}' AND j.posting_date <= '2999-12-31'`, f.db).rows[0][0];
          expect(Number(b.balance), `balance of ${b.accountId} equals the independent sum`).toBe(Number(sql));
        }
        expect(must(`SELECT coalesce(sum(l.base_amount), 0)::text FROM public.journal_line l WHERE l.entity_id = '${e}'`, f.db).rows[0][0], `entity ${i}: all lines sum to zero in SQL`).toMatch(/^0(\.0+)?$/);
        const n = Number(must(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${e}'`, f.db).rows[0][0]);
        const numbers = must(`SELECT journal_number FROM public.journal_entry WHERE entity_id = '${e}' ORDER BY 1`, f.db).rows.map((r) => Number(r[0]));
        expect(numbers, `entity ${i}: numbers are 1..n with no gap`).toEqual(Array.from({ length: n }, (_, k) => k + 1));
      }
      expect(nonZero).toBeGreaterThan(0);
      expect(posted + refused + corrected, 'the plan ran 200+ operations').toBeGreaterThanOrEqual(200);
    }), { seed, numRuns: 3, verbose: 0, endOnFailure: true });
  }, 600_000);
});
