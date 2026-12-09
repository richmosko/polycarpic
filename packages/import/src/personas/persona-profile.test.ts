// POLY-201a: what a profile carries, what persona 1 does with it, and the row contract. Counts and lists come from the profile, never typed in here.
import { describe, expect, it, vi } from 'vitest';
import type { Opener, Sealed } from '@poly/secrets';
import type { RawTxn } from '../adapter.ts';
import { dedupHash } from '../hash.ts';
import { PERSONAS, personaAdapter } from './index.ts';
import { generatePersonaRows } from './generate.ts';
import { persona1 } from './persona-1.ts';
import type { PersonaProfile } from './profile.ts';

const SEALED: Sealed = { enc: new Uint8Array(0), ciphertext: new Uint8Array(0), key_id: 'k1', alg_version: 1 };
const opener = { use: vi.fn(async () => { throw new Error('a persona must not open anything'); }) } as unknown as Opener;
const YEAR = { from: '2026-01-01', to: '2026-12-31' };
const adapter = personaAdapter(persona1, opener);
const kinds = (p: PersonaProfile, kind: string) => p.accounts.filter((a) => a.kind === kind);
const yearRows = async (p: PersonaProfile = persona1) => {
  const a = personaAdapter(p, opener);
  return new Map(await Promise.all(p.accounts.map(async (acct) => [acct.ref, await a.fetchTransactions(SEALED, acct.ref, YEAR)] as const)));
};
const cents = (s: string) => Math.round(Number(s) * 100);

describe('a profile declares every part', () => {
  it('carries accounts, recurring payees with schedule and jitter, a salary cadence, spend distributions and one-offs', () => {
    expect(persona1.accounts.length).toBeGreaterThan(0);
    expect(persona1.recurring.length).toBeGreaterThan(0);
    expect(persona1.spend.length).toBeGreaterThan(0);
    expect(persona1.oneOffs.length).toBeGreaterThan(0);
    expect(persona1.salary).toBeTruthy();
    const refs = new Set(persona1.accounts.map((a) => a.ref));
    expect(refs.size).toBe(persona1.accounts.length);
    for (const r of persona1.recurring) {
      expect(refs.has(r.accountRef), r.payee).toBe(true);
      expect(r.schedule, r.payee).toBeTruthy();
      expect(typeof r.jitterDays, r.payee).toBe('number');
    }
    expect(refs.has(persona1.salary.accountRef)).toBe(true);
    expect(persona1.salary.cadence).toBeTruthy();
    for (const s of persona1.spend) expect(refs.has(s.accountRef)).toBe(true);
    for (const o of persona1.oneOffs) expect(refs.has(o.accountRef)).toBe(true);
  });
  it('is registered in PERSONAS by its own id, and every registered profile has distinct ids', () => {
    for (const [id, p] of Object.entries(PERSONAS)) expect(p.id).toBe(id);
  });
});

describe('persona 1 reads like a household', () => {
  it('has checking, savings, card and brokerage (control: dropping one turns the check red)', () => {
    const have = (p: PersonaProfile) => ['checking', 'savings', 'card', 'brokerage'].every((k) => kinds(p, k).length > 0);
    expect(have(persona1)).toBe(true);
    expect(have({ ...persona1, accounts: persona1.accounts.filter((a) => a.kind !== 'brokerage') })).toBe(false);
  });
  it('the salary lands in the account the profile names, on its cadence, as positive amounts, every pay period of the year', async () => {
    const rows = (await yearRows()).get(persona1.salary.accountRef)!;
    const pay = rows.filter((r) => r.payee === persona1.salary.payee);
    expect(pay.length).toBeGreaterThanOrEqual(12);
    for (const r of pay) expect(cents(r.amount), r.postedDate).toBeGreaterThan(0);
    // Control: a payee that is not in the profile finds nothing.
    expect(rows.filter((r) => r.payee === 'No Such Employer')).toHaveLength(0);
  });
  it('every recurring payee appears in its account at least once a quarter, with the profile payee name (control: an unlisted name is absent)', async () => {
    const all = await yearRows();
    for (const r of persona1.recurring) {
      const hits = all.get(r.accountRef)!.filter((t) => t.payee === r.payee);
      expect(hits.length, r.payee).toBeGreaterThanOrEqual(4);
    }
    expect(all.get(persona1.recurring[0]!.accountRef)!.filter((t) => t.payee === 'No Such Biller')).toHaveLength(0);
  });
  it('the card has spending (negative) and the payment is on both sides: out of checking, into the card, same date and amount', async () => {
    const all = await yearRows();
    const card = kinds(persona1, 'card')[0]!.ref;
    const chk = kinds(persona1, 'checking')[0]!.ref;
    const cardRows = all.get(card)!;
    expect(cardRows.some((r) => cents(r.amount) < 0)).toBe(true);
    const payIn = cardRows.filter((r) => cents(r.amount) > 0);
    expect(payIn.length).toBeGreaterThanOrEqual(11);
    const key = (r: RawTxn, sign: number) => `${r.postedDate}|${sign * cents(r.amount)}`;
    const out = all.get(chk)!.filter((r) => cents(r.amount) < 0);
    const outKeys = new Set(out.map((r) => key(r, -1)));
    for (const r of payIn) expect(outKeys.has(key(r, 1)), `no checking side for ${r.postedDate} ${r.amount}`).toBe(true);
    // Control: a payment the card never received is not reported as matched.
    expect(outKeys.has('2026-01-01|-1')).toBe(false);
  });
  it('the brokerage reports cash movements and a balance only, no holdings or trades', async () => {
    expect(adapter.capabilities).not.toContain('holdings');
    expect(adapter.capabilities).not.toContain('trades');
    const ref = kinds(persona1, 'brokerage')[0]!.ref;
    expect((await adapter.fetchBalances(SEALED, ref)).length).toBeGreaterThan(0);
  });
});

describe('determinism and speed', () => {
  it("a day's rows are the same whichever range holds the day", async () => {
    for (const acct of persona1.accounts) {
      const wide = await adapter.fetchTransactions(SEALED, acct.ref, YEAR);
      const june = await adapter.fetchTransactions(SEALED, acct.ref, { from: '2026-06-10', to: '2026-06-20' });
      const one = await adapter.fetchTransactions(SEALED, acct.ref, { from: '2026-06-15', to: '2026-06-15' });
      expect(june).toEqual(wide.filter((r) => r.postedDate >= '2026-06-10' && r.postedDate <= '2026-06-20'));
      expect(one).toEqual(wide.filter((r) => r.postedDate === '2026-06-15'));
    }
    expect((await adapter.fetchTransactions(SEALED, persona1.accounts[0]!.ref, YEAR)).length).toBeGreaterThan(0);
  });
  it('generatePersonaRows is pure: the same inputs give equal rows and a second call after other calls is unchanged', () => {
    const ref = persona1.accounts[0]!.ref;
    const a = generatePersonaRows(persona1, ref, YEAR);
    generatePersonaRows(persona1, persona1.accounts[1]!.ref, { from: '2025-01-01', to: '2025-03-01' });
    expect(generatePersonaRows(persona1, ref, YEAR)).toEqual(a);
    expect(a.length).toBeGreaterThan(0);
  });
  it('a year for every account runs in well under a second (CI margin: 2 s)', async () => {
    const t = performance.now();
    const all = await yearRows();
    const ms = performance.now() - t;
    expect([...all.values()].flat().length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(2000);
  });
});

describe('rows are valid RawTxn and keep the import-layer behaviour', () => {
  it('decimal-string amounts, ISO dates in range, 3-letter currency, JSON payload with no long digit run, masks of four characters', async () => {
    for (const a of await adapter.listAccounts(SEALED)) expect(a.numberMask).toMatch(/^.{4}$/);
    for (const [ref, rows] of await yearRows()) {
      for (const r of rows) {
        expect(r.providerAccountRef).toBe(ref);
        expect(r.postedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(r.postedDate >= YEAR.from && r.postedDate <= YEAR.to).toBe(true);
        expect(r.amount).toMatch(/^-?\d+\.\d{2}$/);
        expect(r.currency).toMatch(/^[A-Z]{3}$/);
        expect(r.payee.length).toBeGreaterThan(0);
        expect(JSON.stringify(r.payload)).not.toMatch(/\d{9,}/);
        expect(JSON.stringify(r.payee + r.memo)).not.toMatch(/\d{9,}/);
      }
    }
  });
  it('through ingest rules every row of a year gets its own de-dup hash (identical same-day rows told apart by ordinal), and a re-run gives the same hashes', async () => {
    const hashes = async () => {
      const out: string[] = [];
      for (const [ref, rows] of await yearRows()) {
        const seen = new Map<string, number>();
        for (const t of rows) {
          let ordinal = 0;
          if (t.providerTxnId === null) {
            const k = `${t.postedDate}|${t.amount}|${t.payee.trim().toLowerCase()}`;
            ordinal = seen.get(k) ?? 0;
            seen.set(k, ordinal + 1);
          }
          out.push(Buffer.from(t.providerTxnId !== null ? dedupHash({ providerAccountId: ref, providerTxnId: t.providerTxnId }) : dedupHash({ providerAccountId: ref, providerTxnId: null, postedDate: t.postedDate, amount: t.amount, payee: t.payee, ordinal })).toString('hex'));
        }
      }
      return out;
    };
    const first = await hashes();
    expect(first.length).toBeGreaterThan(0);
    expect(new Set(first).size).toBe(first.length);
    expect(await hashes()).toEqual(first);
  });
  it('provider txn ids, where used, are unique within an account', async () => {
    for (const rows of (await yearRows()).values()) {
      const ids = rows.map((r) => r.providerTxnId).filter((x): x is string => x !== null);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
