// profile + seed + range -> RawTxn[]. Pure: no clock, no Math.random. Every draw is a hash of (seed, a label, a date or month), so a day's
// rows are the same whichever range holds the day. The card's payment is the one row that looks back: it totals the previous month's
// purchases, which are themselves drawn from their own dates.
import { createHash } from 'node:crypto';
import type { Range, RawTxn } from '../adapter.ts';
import type { PersonaProfile, Schedule } from './profile.ts';

const DAY = 86_400_000;
const iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
const ms = (d: string): number => Date.parse(`${d}T00:00:00Z`);
const daysInMonth = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
const cents = (n: number): string => `${n < 0 ? '-' : ''}${Math.trunc(Math.abs(n) / 100)}.${String(Math.abs(n) % 100).padStart(2, '0')}`;
const ymd = (date: string): [number, number, number] => [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];

/** A uniform draw in [0, 1) from the hash of its labels. */
function draw(seed: string, ...labels: string[]): number {
  const d = createHash('sha256').update([seed, ...labels].join('|')).digest();
  return d.readUIntBE(0, 6) / 2 ** 48;
}
const pick = (n: number, u: number): number => Math.min(n - 1, Math.floor(u * n));
/** An integer in [lo, hi], inclusive. */
const between = (lo: number, hi: number, u: number): number => lo + pick(hi - lo + 1, u);

function lands(profile: PersonaProfile, key: string, s: Schedule, jitterDays: number, date: string): boolean {
  const [y, m, d] = ymd(date);
  const dim = daysInMonth(y, m);
  switch (s.every) {
    case 'month': {
      const jit = jitterDays ? between(-jitterDays, jitterDays, draw(profile.seed, 'day', key, date.slice(0, 7))) : 0;
      return d === Math.min(dim, Math.max(1, s.day + jit));
    }
    case 'semimonthly':
      return s.days.some((x) => d === Math.min(dim, x));
    case 'biweekly':
      return ((((ms(date) - ms(s.anchor)) / DAY) % 14) + 14) % 14 === 0;
    case 'week':
      return new Date(ms(date)).getUTCDay() === s.weekday;
  }
}

/** The signed cents of one draw: the base, off by up to `jitter` either way. */
const jittered = (profile: PersonaProfile, key: string, date: string, base: number, jitter: number): number =>
  jitter === 0 ? base : base + between(-jitter, jitter, draw(profile.seed, 'amt', key, date));

function txnId(profile: PersonaProfile, ref: string, key: string, date: string): string {
  return `p-${createHash('sha256').update([profile.seed, ref, key, date].join('|')).digest('hex').slice(0, 12)}`;
}

/** Purchases on one account on one day (no payments). */
function spendOn(profile: PersonaProfile, ref: string, date: string): { key: string; payee: string; cents: number; category?: string }[] {
  const out: { key: string; payee: string; cents: number; category?: string }[] = [];
  for (const c of profile.spend) {
    if (c.accountRef !== ref || draw(profile.seed, 'spend', c.id, date) >= c.perDay) continue;
    out.push({
      key: c.id,
      category: c.providerCategory,
      payee: c.payees[pick(c.payees.length, draw(profile.seed, 'payee', c.id, date))]!,
      cents: -between(c.minCents, c.maxCents, draw(profile.seed, 'size', c.id, date)),
    });
  }
  return out;
}

function monthSpend(profile: PersonaProfile, ref: string, y: number, m: number): number {
  let total = 0;
  for (let d = 1; d <= daysInMonth(y, m); d++) {
    const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (date < profile.historyFrom || date > profile.historyTo) continue; // a day with no rows owes nothing
    for (const s of spendOn(profile, ref, date)) total += s.cents;
    for (const r of profile.recurring) {
      if (r.accountRef === ref && r.amountCents < 0 && lands(profile, r.id, r.schedule, r.jitterDays, date)) total += jittered(profile, r.id, date, r.amountCents, r.amountJitterCents);
    }
    for (const o of profile.oneOffs) if (o.accountRef === ref && o.date === date && o.amountCents < 0) total += o.amountCents;
  }
  return total;
}

/** The rows one account has on one day. */
export function rowsOn(profile: PersonaProfile, ref: string, date: string): RawTxn[] {
  if (date < profile.historyFrom || date > profile.historyTo) return [];
  const acct = profile.accounts.find((a) => a.ref === ref);
  if (!acct) return [];
  const out: RawTxn[] = [];
  const add = (key: string, kind: string, payee: string, amountCents: number, memo = '', category?: string): void => {
    out.push({
      providerAccountRef: ref,
      postedDate: date,
      amount: cents(amountCents),
      currency: 'USD',
      payee,
      memo,
      ...(category === undefined ? {} : { providerCategory: category }),
      providerTxnId: acct.txnIds ? txnId(profile, ref, key, date) : null,
      payload: { source: 'fake-persona', persona: profile.id, kind, key, date },
    });
  };
  const s = profile.salary;
  if (s.accountRef === ref && lands(profile, 'salary', s.cadence, 0, date)) add('salary', 'salary', s.payee, s.amountCents, s.memo, s.providerCategory);
  for (const r of profile.recurring) {
    if (r.accountRef === ref && lands(profile, r.id, r.schedule, r.jitterDays, date)) add(r.id, 'recurring', r.payee, jittered(profile, r.id, date, r.amountCents, r.amountJitterCents), r.memo, r.providerCategory);
  }
  for (const sp of spendOn(profile, ref, date)) add(sp.key, 'purchase', sp.payee, sp.cents, '', sp.category);
  for (const o of profile.oneOffs) if (o.accountRef === ref && o.date === date) add(o.id, 'one-off', o.payee, o.amountCents, o.memo, o.providerCategory);
  for (const t of profile.transfers) {
    if (!lands(profile, t.id, t.schedule, 0, date)) continue;
    if (t.from === ref) add(t.id, 'transfer', t.payeeOut, -t.amountCents, '', 'TRANSFER_OUT_ACCOUNT_TRANSFER');
    if (t.to === ref) add(t.id, 'transfer', t.payeeIn, t.amountCents, '', 'TRANSFER_IN_ACCOUNT_TRANSFER');
  }
  const p = profile.cardPayment;
  const [y, m, d] = ymd(date);
  if ((p.from === ref || p.card === ref) && d === Math.min(daysInMonth(y, m), p.day)) {
    const owed = -monthSpend(profile, p.card, m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1);
    if (owed > 0) {
      if (p.from === ref) add('card-payment', 'card-payment', p.payeeOut, -owed, '', 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT');
      if (p.card === ref) add('card-payment', 'card-payment', p.payeeIn, owed, '', 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT');
    }
  }
  return out;
}

export function generatePersonaRows(profile: PersonaProfile, ref: string, range: Range): RawTxn[] {
  const out: RawTxn[] = [];
  // Clamp to the history so a wide range costs only the days that can hold rows.
  const from = Math.max(ms(range.from), ms(profile.historyFrom));
  const to = Math.min(ms(range.to), ms(profile.historyTo));
  for (let t = from; t <= to; t += DAY) out.push(...rowsOn(profile, ref, iso(t)));
  return out;
}

/** The balance an account reports: its opening plus every row through `balanceAsOf`. */
export function balanceAt(profile: PersonaProfile, ref: string): { asOf: string; amount: string } {
  const acct = profile.accounts.find((a) => a.ref === ref);
  if (!acct) throw new Error(`persona ${profile.id}: unknown account ${ref}`);
  let total = acct.openingCents;
  for (const r of generatePersonaRows(profile, ref, { from: profile.historyFrom, to: profile.balanceAsOf })) total += Math.round(Number(r.amount) * 100);
  return { asOf: profile.balanceAsOf, amount: cents(total) };
}
