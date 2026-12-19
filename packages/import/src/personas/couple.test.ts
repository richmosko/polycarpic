// POLY-202: the couple persona (two Persons and a Household). Seam: process/cairn/reviews/POLY-202/test-seam.md. The expected pairs are
// checked against the rows by this file's own reading (account, date, amount), never by the fixture's code or the rows' payload.
// Titles end [red if: <wrong build>].
import { describe, expect, it, vi } from 'vitest';
import type { Opener, Sealed } from '@poly/secrets';
import type { Range, RawTxn } from '../adapter.ts';
import { COUPLE, COUPLE_HARD_CASES, coupleExpected, persona2a, persona2b, persona2h, type CoupleLeg, type CouplePair } from './couple.ts';
import { PERSONAS, personaAdapter } from './index.ts';
import type { PersonaProfile } from './profile.ts';
import { parseInput } from '@poly/parse';
import type { ImportAdapter } from '../../src/adapter.ts';

/** POLY-196: an adapter now fetches bytes; the rows are what the sandbox parses from them. */
const rowsOf = async (a: ImportAdapter, cred: Parameters<ImportAdapter['fetchTransactionInput']>[0], ref: string, r: Range): Promise<RawTxn[]> => {
  const input = await a.fetchTransactionInput(cred, ref, r);
  return parseInput(input.format, input.bytes) as RawTxn[];
};

// The first test generates every couple row on a cold runner: 272 ms here, 5,386 ms on CI (PR #261, run 50247793239). A wide margin, not a budget.
vi.setConfig({ testTimeout: 60_000 });

const SEALED: Sealed = { enc: new Uint8Array(0), ciphertext: new Uint8Array(0), key_id: 'k1', alg_version: 1 };
const opener = { use: vi.fn(async () => { throw new Error('a persona must not open anything'); }) } as unknown as Opener;
const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(ms(d) + n * DAY);
const weekday = (d: string) => new Date(ms(d)).getUTCDay();
const isWeekend = (d: string) => weekday(d) === 0 || weekday(d) === 6;
/** Weekdays after `from`, up to and including `to`. */
const businessDays = (from: string, to: string) => { let n = 0; for (let t = ms(from) + DAY; t <= ms(to); t += DAY) if (!isWeekend(iso(t))) n++; return n; };
/** The Monday of a date's Mon-Sun week. */
const monday = (d: string) => addDays(d, -((weekday(d) + 6) % 7));
const cents = (s: string) => Math.round(Number(s) * 100);
const TRANSFER = /^TRANSFER_(IN|OUT)_ACCOUNT_TRANSFER$/;
// A window well inside every profile's history, so a pair is never cut by a history edge; legs are compared inside it.
const W: Range = { from: '2024-01-01', to: '2027-12-31' };

const fetch = (p: PersonaProfile, ref: string, r: Range) => rowsOf(personaAdapter(p, opener), SEALED, ref, r);
const cache = new Map<string, Promise<RawTxn[]>>();
/** Every row of an account over the profile's whole history, read once per file. */
const history = (p: PersonaProfile, ref: string) => {
  const k = `${p.id}|${ref}`;
  if (!cache.has(k)) cache.set(k, fetch(p, ref, { from: p.historyFrom, to: p.historyTo }));
  return cache.get(k)!;
};
const allRows = async () => (await Promise.all(COUPLE.flatMap((p) => p.accounts.map(async (a) => (await history(p, a.ref)).map((r) => ({ p, r })))))).flat();
const profileOf = (provider: string) => COUPLE.find((p) => p.id === provider)!;
/** The rows at a leg's place: its provider's account, its date, its signed amount. */
const at = async (l: CoupleLeg) => (await history(profileOf(l.provider), l.accountRef)).filter((r) => r.postedDate === l.date && cents(r.amount) === l.amountCents);
const legKey = (provider: string, ref: string, date: string, c: number) => `${provider}|${ref}|${date}|${c}`;
const pairsIn = (r: Range) => coupleExpected(r).pairs;
/** How many expected legs (pairs and unmatched, sent from a fortnight before W) sit at a leg's place. */
let allLegs: CoupleLeg[] | undefined;
const legsAt = (l: CoupleLeg) => {
  if (!allLegs) { const { pairs, unmatched } = coupleExpected({ from: addDays(W.from, -14), to: W.to }); allLegs = [...pairs.flatMap((p) => [p.out, p.in]), ...unmatched.map((u) => u.out)]; }
  return allLegs.filter((x) => legKey(x.provider, x.accountRef, x.date, x.amountCents) === legKey(l.provider, l.accountRef, l.date, l.amountCents)).length;
};
const pairOf = (id: string): CouplePair[] => pairsIn(W).filter((p) => p.transferId === id);

describe('the three profiles', () => {
  it('PERSONAS registers fake-persona-2a, 2b and 2h as COUPLE, beside persona 1 [red if: a profile is not registered]', () => {
    expect(COUPLE.map((p) => p.id)).toEqual(['fake-persona-2a', 'fake-persona-2b', 'fake-persona-2h']);
    expect([persona2a, persona2b, persona2h]).toEqual([...COUPLE]);
    for (const p of COUPLE) expect((PERSONAS as Record<string, PersonaProfile>)[p.id], p.id).toBe(p);
    expect(Object.keys(PERSONAS)).toContain('fake-persona-1');
  });
  it('each Person has their own salary into their own account, a card and spending on it [red if: one income is shared, or a person has no card]', async () => {
    for (const p of [persona2a, persona2b]) {
      expect(p.salary, p.id).toBeTruthy();
      const own = new Set(p.accounts.map((a) => a.ref));
      expect(own.has(p.salary!.accountRef), p.id).toBe(true);
      const pay = (await history(p, p.salary!.accountRef)).filter((r) => r.payee === p.salary!.payee && r.postedDate >= '2026-01-01' && r.postedDate <= '2026-12-31');
      expect(pay.length, `${p.id} paid in 2026`).toBeGreaterThanOrEqual(12);
      for (const r of pay) expect(cents(r.amount)).toBeGreaterThan(0);
      const cards = p.accounts.filter((a) => a.kind === 'card').map((a) => a.ref);
      expect(cards.length, p.id).toBeGreaterThan(0);
      expect(p.spend.some((s) => cards.includes(s.accountRef)), `${p.id} spends on a card`).toBe(true);
    }
    expect(persona2a.salary!.payee).not.toBe(persona2b.salary!.payee);
    // Control: no account ref is shared between the two people or with the household.
    const refs = COUPLE.flatMap((p) => p.accounts.map((a) => a.ref));
    expect(new Set(refs).size).toBe(refs.length);
  });
  it('the Household has a joint checking account, no salary, and pays rent, a utility and groceries from it [red if: the joint account carries no household costs]', async () => {
    const h = persona2h;
    expect(h.salary).toBeUndefined();
    const joint = h.accounts.filter((a) => a.kind === 'checking');
    expect(joint.length).toBeGreaterThan(0);
    const jointRefs = joint.map((a) => a.ref);
    const rent = h.recurring.find((r) => r.providerCategory === 'RENT_AND_UTILITIES_RENT' && jointRefs.includes(r.accountRef));
    expect(rent, 'rent from the joint account').toBeTruthy();
    expect(h.recurring.some((r) => r !== rent && /^RENT_AND_UTILITIES_/.test(r.providerCategory ?? '') && jointRefs.includes(r.accountRef)), 'a utility').toBe(true);
    expect(h.spend.some((s) => s.providerCategory === 'FOOD_AND_DRINK_GROCERIES' && jointRefs.includes(s.accountRef)), 'groceries').toBe(true);
    const rows = (await history(h, rent!.accountRef)).filter((r) => r.payee === rent!.payee && r.postedDate.startsWith('2026-'));
    expect(rows.length, 'rent paid each month of 2026').toBeGreaterThanOrEqual(11);
  });
  it("each person's contribution leaves their own account and arrives in the joint account, every month of 2026 [red if: a contribution has one side]", async () => {
    const y = pairsIn({ from: '2026-01-01', to: '2026-12-31' });
    for (const who of [persona2a, persona2b]) {
      // Contributions are the transfers into the joint checking account; the same-day transfer into joint savings is its own case.
      const mine = y.filter((p) => p.out.provider === who.id && p.in.provider === persona2h.id && persona2h.accounts.find((a) => a.ref === p.in.accountRef)?.kind === 'checking');
      expect(new Set(mine.map((p) => p.out.date.slice(0, 7))).size, who.id).toBe(12);
      for (const p of mine) {
        expect(who.accounts.some((a) => a.ref === p.out.accountRef)).toBe(true);
        expect(persona2h.accounts.find((a) => a.ref === p.in.accountRef)?.kind).toBe('checking');
        // Two expected legs may share a place (bothToHousehold arriving on one day): one row per expected leg there, no more, no fewer.
        expect(await at(p.out), `${p.transferId} out ${p.out.date}`).toHaveLength(legsAt(p.out));
        expect(await at(p.in), `${p.transferId} in ${p.in.date}`).toHaveLength(legsAt(p.in));
      }
    }
  });
});

describe('the expected pairs, checked against the rows', () => {
  it('every expected pair crosses two profiles and has a row on each side at its account, date and amount [red if: a side is missing or moved]', async () => {
    const pairs = pairsIn(W);
    expect(pairs.length).toBeGreaterThan(24);
    for (const p of pairs) {
      expect(p.out.provider, p.transferId).not.toBe(p.in.provider);
      expect(p.out.amountCents, p.transferId).toBeLessThan(0);
      expect((await at(p.out)).length, `${p.transferId} out ${p.out.date}`).toBeGreaterThan(0);
      expect((await at(p.in)).length, `${p.transferId} in ${p.in.date}`).toBeGreaterThan(0);
    }
    // Control: a leg moved a month earlier finds no row.
    const p0 = pairs[0]!;
    expect(await at({ ...p0.in, date: addDays(p0.in.date, -30) })).toHaveLength(0);
  });
  it('both sides of every pair agree in amount [red if: a side is drawn separately]', () => {
    for (const p of pairsIn(W)) expect(p.in.amountCents, `${p.transferId} ${p.out.date}`).toBe(-p.out.amountCents);
  });
  it("every transfer-category row of the three profiles is either inside one profile (its own transfers) or exactly one expected leg, and every leg is a row [red if: a leg is generated outside the fixture, or the list omits one]", async () => {
    const { pairs, unmatched } = coupleExpected({ from: addDays(W.from, -14), to: W.to });
    const legs = [...pairs.flatMap((p) => [p.out, p.in]), ...unmatched.map((u) => u.out)].filter((l) => l.date >= W.from && l.date <= W.to);
    const want = legs.map((l) => legKey(l.provider, l.accountRef, l.date, l.amountCents)).sort();
    const got: string[] = [];
    for (const { p, r } of await allRows()) {
      if (r.postedDate < W.from || r.postedDate > W.to || !TRANSFER.test(r.providerCategory ?? '')) continue;
      if (p.transfers.some((t) => t.id === (r.payload as { key?: string }).key)) continue; // a profile's own same-day transfer
      got.push(legKey(p.id, r.providerAccountRef, r.postedDate, cents(r.amount)));
    }
    expect(got.length).toBeGreaterThan(0);
    expect(got.sort()).toEqual(want);
  });
  it('the lag is 1 to 3 business days (0 for the same-day transfer alone), at least two lags occur, and no leg lands on a Saturday or Sunday [red if: the lag is fixed, unbounded or lands on a weekend]', () => {
    const pairs = pairsIn(W).filter((p) => p.transferId !== COUPLE_HARD_CASES.sameDay);
    const lags = new Set<number>();
    for (const p of pairs) {
      const lag = businessDays(p.out.date, p.in.date);
      expect(lag, `${p.transferId} ${p.out.date} -> ${p.in.date}`).toBeGreaterThanOrEqual(1);
      expect(lag, `${p.transferId} ${p.out.date} -> ${p.in.date}`).toBeLessThanOrEqual(3);
      expect(isWeekend(p.out.date), `${p.transferId} out ${p.out.date}`).toBe(false);
      expect(isWeekend(p.in.date), `${p.transferId} in ${p.in.date}`).toBe(false);
      lags.add(lag);
    }
    for (const u of coupleExpected(W).unmatched) expect(isWeekend(u.out.date), u.transferId).toBe(false);
    expect(lags.size).toBeGreaterThanOrEqual(2);
    // Control: the helper counts a Friday-to-Monday arrival as one business day.
    expect(businessDays('2026-12-11', '2026-12-14')).toBe(1);
  });
});

describe('the hard cases, by name', () => {
  it('sameDay: a monthly transfer between two entities whose send and arrival share one bank date, on a business day [red if: it lags, or it stays inside one entity]', () => {
    const ps = pairOf(COUPLE_HARD_CASES.sameDay);
    expect(new Set(ps.filter((p) => p.out.date.startsWith('2026-')).map((p) => p.out.date.slice(0, 7))).size, 'every month of 2026').toBe(12);
    for (const p of ps) {
      expect(p.in.date, `${p.out.date}`).toBe(p.out.date);
      expect(isWeekend(p.out.date), p.out.date).toBe(false);
      expect(p.out.provider).not.toBe(p.in.provider);
    }
    // Control: no other transfer settles on its send date.
    expect(pairsIn(W).filter((p) => p.transferId !== COUPLE_HARD_CASES.sameDay && p.in.date === p.out.date)).toHaveLength(0);
  });
  it('monthEnd: a monthly transfer whose arrival falls in the month after its send, every month [red if: no pair spans a month end]', () => {
    const ps = pairOf(COUPLE_HARD_CASES.monthEnd);
    expect(new Set(ps.filter((p) => p.out.date.startsWith('2026-')).map((p) => p.out.date.slice(0, 7))).size, 'every month of 2026').toBe(12);
    for (const p of ps) expect(p.in.date.slice(0, 7), `${p.out.date} -> ${p.in.date}`).not.toBe(p.out.date.slice(0, 7));
  });
  it('sameAmountOneWeek: two transfers of one amount between the same accounts within a week, both arriving [red if: one arrival is missing]', async () => {
    const [a, b] = COUPLE_HARD_CASES.sameAmountOneWeek;
    expect(a).not.toBe(b);
    const [pa] = pairOf(a); const [pb] = pairOf(b);
    expect(pa, a).toBeTruthy(); expect(pb, b).toBeTruthy();
    expect([pb!.out.provider, pb!.out.accountRef, pb!.in.provider, pb!.in.accountRef, pb!.out.amountCents]).toEqual([pa!.out.provider, pa!.out.accountRef, pa!.in.provider, pa!.in.accountRef, pa!.out.amountCents]);
    expect(Math.abs(ms(pa!.out.date) - ms(pb!.out.date)) / DAY).toBeLessThanOrEqual(6);
    // Both arrivals: the receiving account holds two rows of that amount in the span of the two arrivals.
    const lo = [pa!.in.date, pb!.in.date].sort()[0]!; const hi = [pa!.in.date, pb!.in.date].sort()[1]!;
    const inRows = (await history(profileOf(pa!.in.provider), pa!.in.accountRef)).filter((r) => r.postedDate >= lo && r.postedDate <= hi && cents(r.amount) === pa!.in.amountCents);
    expect(inRows).toHaveLength(2);
  });
  it('neverArrives: a small monthly send in an amount no other transfer has, in the unmatched list and no pair, one in every 30-day import, and no other side in any profile [red if: its arrival is generated, or a 30-day import can miss it]', async () => {
    const id = COUPLE_HARD_CASES.neverArrives;
    expect(pairOf(id)).toHaveLength(0);
    const sends = coupleExpected({ from: addDays(W.from, -40), to: W.to }).unmatched.filter((x) => x.transferId === id).map((x) => x.out);
    expect(sends.length).toBeGreaterThan(24);
    for (const out of sends) {
      expect(out.amountCents, out.date).toBeLessThan(0);
      if (out.date >= W.from) expect(await at(out), `the out leg on ${out.date} is a row`).toHaveLength(1);
    }
    // Its amount is its own: no pair and no profile's own transfer carries it.
    const amounts = new Set(sends.map((o) => -o.amountCents));
    for (const p of pairsIn(W)) expect(amounts.has(p.in.amountCents), `${p.transferId} ${p.out.date}`).toBe(false);
    for (const p of COUPLE) for (const t of p.transfers) expect(amounts.has(t.amountCents), `${p.id} ${t.id}`).toBe(false);
    // Every worker window (lastDays(now, 30): now-30 through now) from W's start on holds a send.
    const dates = sends.map((o) => o.date).sort();
    for (let t = ms(W.from); t <= ms(W.to); t += DAY) {
      const to = iso(t); const from = addDays(to, -30);
      expect(dates.some((d) => d >= from && d <= to), `window ${from}..${to}`).toBe(true);
    }
    // No incoming transfer of any of its amounts anywhere in the couple, over the whole history (an own reading, not the list).
    const other = (await allRows()).filter(({ r }) => /^TRANSFER_IN_/.test(r.providerCategory ?? '') && amounts.has(cents(r.amount)));
    expect(other).toHaveLength(0);
    // Control: the same reading finds the arrival of a matched pair.
    const p = pairsIn(W)[0]!;
    expect((await allRows()).filter(({ r }) => /^TRANSFER_IN_/.test(r.providerCategory ?? '') && cents(r.amount) === p.in.amountCents).length).toBeGreaterThan(0);
  });
  it('betweenPeople: a pair from one person to the other [red if: every transfer goes to the household]', () => {
    const ps = pairOf(COUPLE_HARD_CASES.betweenPeople);
    expect(ps.length).toBeGreaterThan(0);
    for (const p of ps) expect([p.out.provider, p.in.provider].sort()).toEqual([persona2a.id, persona2b.id]);
  });
  it('bothToHousehold: one from each person into the household, the same amount, in the same Mon-Sun week [red if: the two differ in amount or week]', () => {
    const [a, b] = COUPLE_HARD_CASES.bothToHousehold;
    const [pa] = pairOf(a); const [pb] = pairOf(b);
    expect(pa, a).toBeTruthy(); expect(pb, b).toBeTruthy();
    expect([pa!.out.provider, pb!.out.provider].sort()).toEqual([persona2a.id, persona2b.id]);
    expect([pa!.in.provider, pb!.in.provider]).toEqual([persona2h.id, persona2h.id]);
    expect(pa!.out.amountCents).toBe(pb!.out.amountCents);
    expect(monday(pa!.out.date)).toBe(monday(pb!.out.date));
  });
});

describe('what a matcher may and may not lean on', () => {
  it('interchangeable groups: pairs whose arrivals are identical rows (account, amount, payee) and could be swapped without an arrival before its send are in one group, and every group is such pairs [red if: the answer pins one pairing where the data cannot]', async () => {
    const { pairs, groups: g0 } = coupleExpected(W);
    const interchangeable = g0.map((g) => g.pairs);
    const payeeIn = async (p: CouplePair) => (await at(p.in))[0]!.payee;
    const id = (p: CouplePair) => `${p.transferId}|${p.out.date}`;
    const groupOf = new Map<string, number>();
    interchangeable.forEach((g, i) => { expect(g.length, `group ${i}`).toBeGreaterThanOrEqual(2); for (const p of g) { expect(groupOf.has(id(p)), `${id(p)} in two groups`).toBe(false); groupOf.set(id(p), i); } });
    const swappable = async (p: CouplePair, q: CouplePair) => p.in.provider === q.in.provider && p.in.accountRef === q.in.accountRef && p.in.amountCents === q.in.amountCents
      && (await payeeIn(p)) === (await payeeIn(q)) && p.in.date >= q.out.date && q.in.date >= p.out.date;
    // Every member of a group is swappable with another member of it (a group is a connected set of swappable pairs).
    for (const g of interchangeable) for (const p of g) {
      let any = false;
      for (const q of g) if (q !== p && (await swappable(p, q))) any = true;
      expect(any, `${id(p)} is swappable with no other member of its group`).toBe(true);
    }
    // Every swappable couple of pairs (an own reading over the pairs, sends within a week) shares a group.
    const sorted = [...pairs].sort((a, b) => (a.out.date < b.out.date ? -1 : 1));
    let found = 0;
    for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length && sorted[j]!.out.date <= addDays(sorted[i]!.out.date, 7); j++) {
      if (!(await swappable(sorted[i]!, sorted[j]!))) continue;
      found++;
      expect(groupOf.get(id(sorted[i]!)), `${id(sorted[i]!)} ~ ${id(sorted[j]!)}`).toBeDefined();
      expect(groupOf.get(id(sorted[i]!))).toBe(groupOf.get(id(sorted[j]!)));
    }
    expect(found, 'the household contributions are swappable every month').toBeGreaterThanOrEqual(12);
  });
  it("no leg's stored payload names its pair: the transfer id appears in neither, and the two legs' payloads share no value beyond source, kind and date [red if: the payload carries the answer]", async () => {
    let seen = 0;
    for (const p of pairsIn({ from: '2026-01-01', to: '2026-12-31' })) {
      for (const o of await at(p.out)) for (const i of await at(p.in)) {
        seen++;
        expect(JSON.stringify(o.payload), `${p.transferId} out`).not.toContain(p.transferId);
        expect(JSON.stringify(i.payload), `${p.transferId} in`).not.toContain(p.transferId);
        const po = o.payload as Record<string, unknown>; const pi = i.payload as Record<string, unknown>;
        for (const k of Object.keys(po)) if (!['source', 'kind', 'date'].includes(k)) expect(pi[k], `${p.transferId} ${p.out.date} payload ${k}`).not.toEqual(po[k]);
      }
    }
    expect(seen).toBeGreaterThan(24);
  });
});

describe('determinism', () => {
  it('a range that holds only the arrival has the arrival [red if: an arrival is generated from the send inside the range]', async () => {
    const p = pairsIn(W).find((x) => x.out.date !== x.in.date)!;
    const only = { from: p.in.date, to: p.in.date };
    const got = await fetch(profileOf(p.in.provider), p.in.accountRef, only);
    expect(got.filter((r) => cents(r.amount) === p.in.amountCents && TRANSFER.test(r.providerCategory ?? '')).length).toBeGreaterThan(0);
    // Every arrival of a sample of pairs, read alone, matches the whole history's rows for that day.
    for (const q of pairsIn({ from: '2026-01-01', to: '2026-03-31' })) {
      const day = await fetch(profileOf(q.in.provider), q.in.accountRef, { from: q.in.date, to: q.in.date });
      expect(day, `${q.transferId} ${q.in.date}`).toEqual((await history(profileOf(q.in.provider), q.in.accountRef)).filter((r) => r.postedDate === q.in.date));
    }
  });
  it('two reads of overlapping ranges agree on the days they share, for every account of the three [red if: a row depends on the range]', async () => {
    const A = { from: '2026-02-20', to: '2026-03-20' }; const B = { from: '2026-03-09', to: '2026-04-08' };
    let shared = 0;
    for (const p of COUPLE) for (const acct of p.accounts) {
      const a = (await fetch(p, acct.ref, A)).filter((r) => r.postedDate >= B.from);
      const b = (await fetch(p, acct.ref, B)).filter((r) => r.postedDate <= A.to);
      expect(b, `${p.id} ${acct.ref}`).toEqual(a);
      shared += a.length;
    }
    expect(shared).toBeGreaterThan(0);
  });
  it('the same seed gives identical rows across all three entities from new instances; another seed gives different rows for each [red if: a draw uses the clock or Math.random]', async () => {
    const r = { from: '2026-01-01', to: '2026-06-30' };
    const read = async (ps: readonly PersonaProfile[]) => Promise.all(ps.map(async (p) => Promise.all(p.accounts.map((a) => fetch(p, a.ref, r)))));
    const one = await read(COUPLE);
    expect(one.flat(2).length).toBeGreaterThan(0);
    expect(await read(COUPLE)).toEqual(one);
    // Another seed moves the draws themselves, not only the provider ids hashed from the seed.
    const bare = (x: RawTxn[][][]) => x.map((p) => p.map((a) => a.map(({ providerTxnId: _id, ...rest }) => rest)));
    const other = bare(await read(COUPLE.map((p) => ({ ...p, seed: `${p.seed}-x` }))));
    for (let i = 0; i < COUPLE.length; i++) expect(other[i], COUPLE[i]!.id).not.toEqual(bare(one)[i]);
  });
});

describe('balances', () => {
  it('no account drifts far below zero over the history: above -$1,000 for a bank account, -$10,000 for a card [red if: outflows outrun income]', async () => {
    for (const p of COUPLE) for (const acct of p.accounts) {
      const floor = acct.kind === 'card' ? -1_000_000 : -100_000;
      let bal = acct.openingCents; let min = bal; let when = p.historyFrom;
      for (const r of [...(await history(p, acct.ref))].sort((x, y) => (x.postedDate < y.postedDate ? -1 : x.postedDate > y.postedDate ? 1 : 0))) {
        bal += cents(r.amount);
        if (bal < min) { min = bal; when = r.postedDate; }
      }
      expect(min, `${p.id} ${acct.ref} lowest ${min} on ${when}`).toBeGreaterThan(floor);
    }
  });
});

describe('speed', () => {
  it('a year of all three runs in well under a second (CI margin: 2 s)', async () => {
    const t = performance.now();
    for (const p of COUPLE) for (const a of p.accounts) await fetch(p, a.ref, { from: '2026-01-01', to: '2026-12-31' });
    expect(performance.now() - t).toBeLessThan(2000);
  });
});
