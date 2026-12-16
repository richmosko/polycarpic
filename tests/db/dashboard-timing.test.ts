// POLY-63 criterion 10 (PRD NFR; ARCH §6.1 running-balance deferral): the per-entity dashboard renders in under 2 s of server time on
// Persona 1 imported and posted over 12 months, on CI hardware. A miss reopens ARCH §6.1's row (lead's plan item 5: the index fix is a
// migration and waits for the migration lane).
//
// How it is measured: server time is the wall time of the real root layout load followed by the dashboard page load, with every streamed
// promise settled, in this process against the test database (no browser, no network). One warm-up visit, then five timed visits as the
// manager; every one of the five must be under 2000 ms, and the file prints the median and the max. It runs in db-serial (SERIAL in
// tests/db/vitest.config.ts), so no other file contends for the database while it is timed. On CI it runs in the db job's shard, which is
// the CI hardware the criterion names.
//
// The data: Persona 1's own generator (packages/import/src/personas), all four accounts, the 12 months ending today (UTC), inserted as bank
// rows and each posted as its own entry through @poly/ledger as the manager, with its draft linked, as handPost does.
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generatePersonaRows, persona1 } from '../../packages/import/src/personas/index.ts';
import { postEntry } from '../../packages/ledger/src/index.ts';
import { cloneMigrated } from './helpers/api';
import { fedWorld, plantRange } from './helpers/feeds';
import { must } from './helpers/sql';
import { asUser, count, custodialOf, one, providerAccountOf, type User, type World } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';

const LIMIT_MS = 2000;
const RUNS = 5;
let db: string;
let w: World;
let rows = 0;
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
const iso = (d: Date) => d.toISOString().slice(0, 10);

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await fedWorld(db);
  const today = new Date();
  const from = new Date(Date.UTC(today.getUTCFullYear() - 1, today.getUTCMonth(), today.getUTCDate() + 1));
  const range = { from: iso(from), to: iso(today) };
  // the world's checking is Persona 1's checking; the other three are made through the product route and given a feed range
  const bankLeg: Record<string, string> = { 'p1-chk': w.cash };
  const providerAcct: Record<string, string> = { 'p1-chk': w.providerAccount };
  for (const [ref, type] of [['p1-sav', 'savings'], ['p1-crd', 'credit_card'], ['p1-brk', 'brokerage']] as const) {
    const c = await custodialOf(db, w.e, w.owner.handle, type, `Persona ${type}`);
    bankLeg[ref] = c.account!;
    providerAcct[ref] = providerAccountOf(db, w.e, w.connection, c.custodial, `qa-${ref}`);
    // POLY-226: the range carries its connection, as the map route writes it, so lastFed reads a real feed for these three
    plantRange(db, w, { custodial: c.custodial, kind: 'backfilled', start: '2000-01-01', actor: null, provider: { connection: w.connection, providerAccount: providerAcct[ref]! } });
  }
  for (const a of persona1.accounts) {
    const txns = generatePersonaRows(persona1, a.ref, range);
    if (txns.length === 0) continue;
    // one statement per account: the bank rows and their payloads
    const values = txns.map((t) => `('${w.e}', '${w.connection}', '${w.batch}', '${providerAcct[a.ref]}', DATE '${t.postedDate}', ${t.amount}, 'USD', ${q(t.payee)}, ${t.memo ? q(t.memo) : 'NULL'}, sha256(convert_to(gen_random_uuid()::text, 'UTF8')))`).join(',\n');
    must(`WITH ins AS (INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, dedup_hash) VALUES ${values} RETURNING id, entity_id)
      INSERT INTO public.raw_transaction_payload (raw_transaction_id, entity_id, payload) SELECT id, entity_id, '{"source":"qa-persona-1"}'::jsonb FROM ins`, db);
  }
  const legByProvider = Object.fromEntries(Object.entries(providerAcct).map(([ref, id]) => [id, bankLeg[ref]!]));
  const bank = must(`SELECT r.id, r.posted_date::text, r.amount::text, r.provider_account_id FROM public.raw_transaction r JOIN public.provider_account p ON p.id = r.provider_account_id
    WHERE r.entity_id = '${w.e}' ORDER BY r.posted_date, r.id`, db).rows;
  rows = bank.length;
  // posted in chunks, one transaction each: the draft, the entry (bank leg + income or expense), the draft linked
  for (let i = 0; i < bank.length; i += 100) {
    await asUser(w.manager, async (qq, tx) => {
      for (const [id, date, amount, pa] of bank.slice(i, i + 100)) {
        await qq(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ($1, $2)`, [w.e, id]);
        const neg = amount!.startsWith('-');
        const e = await postEntry(tx, {
          entityId: w.e, postingDate: date!, description: 'persona', sourceRef: 'import',
          lines: [
            { accountId: legByProvider[pa!]!, currency: 'USD', nativeAmount: amount!, baseAmount: amount! },
            { accountId: neg ? w.expenses : w.income, currency: 'USD', nativeAmount: neg ? amount!.slice(1) : `-${amount}`, baseAmount: neg ? amount!.slice(1) : `-${amount}` },
          ],
        });
        await qq(`UPDATE public.draft SET entry_id = $1 WHERE raw_transaction_id = $2`, [e.id, id]);
      }
    });
  }
}, 600_000);
afterAll(() => disconnect());

async function settle(v: unknown): Promise<unknown> {
  if (v instanceof Promise) return settle(await v);
  if (Array.isArray(v)) return Promise.all(v.map(settle));
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await settle(x)])));
  return v;
}
async function visit(u: User): Promise<{ ms: number; wire: string }> {
  const { load: layoutLoad } = (await import('../../apps/web/src/routes/+layout.server.ts')) as any;
  const { load: pageLoad } = (await import('../../apps/web/src/routes/dashboard/+page.server.ts')) as any;
  const { ENTITY_HINT } = await import('../../apps/web/src/lib/shell/shell-data.ts');
  const event = {
    locals: { handle: u.handle, session: { user: { id: u.id, name: u.name, image: null }, expiresAt: new Date(Date.now() + 3_600_000) } },
    url: new URL(`https://app.qa.test/dashboard?entity=${w.e}`),
    cookies: { get: (name: string) => (name === ENTITY_HINT ? w.e : undefined) }, params: {}, depends: () => {}, setHeaders: () => {},
  };
  const t0 = performance.now();
  const layout = await layoutLoad(event);
  const page = await settle(await pageLoad({ ...event, parent: async () => layout }));
  const ms = performance.now() - t0;
  return { ms, wire: JSON.stringify(page) };
}

describe('criterion 10: the dashboard in under 2 s of server time on Persona 1 over 12 months', () => {
  it('the data is a year of Persona 1: every bank row posted, every account fed', () => {
    expect(rows, 'Persona 1 makes several hundred rows a year').toBeGreaterThan(400);
    expect(count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`)).toBe(rows);
    expect(count(db, `SELECT count(*) FROM public.raw_transaction r JOIN public.draft d ON d.raw_transaction_id = r.id WHERE r.entity_id = '${w.e}' AND d.entry_id IS NOT NULL`)).toBe(rows);
    expect(one(db, `SELECT count(DISTINCT provider_account_id) FROM public.raw_transaction WHERE entity_id = '${w.e}'`)).toBe('4');
  });
  it(`every one of ${RUNS} visits (after one warm-up) is under ${LIMIT_MS} ms`, async () => {
    const warm = await visit(w.manager);
    expect(warm.wire.length, 'the page carries its figures').toBeGreaterThan(200);
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) times.push((await visit(w.manager)).ms);
    const sorted = [...times].sort((x, y) => x - y);
    process.stdout.write(`[POLY-63 criterion 10] rows=${rows} warm=${warm.ms.toFixed(0)}ms runs=${times.map((t) => t.toFixed(0)).join(',')}ms median=${sorted[Math.floor(RUNS / 2)]!.toFixed(0)}ms max=${sorted.at(-1)!.toFixed(0)}ms limit=${LIMIT_MS}ms\n`);
    for (const t of times) expect(t).toBeLessThan(LIMIT_MS);
  }, 120_000);
  // POLY-226: the timed page is the one with each row's series and last fed, so the figure above is the "after" figure once this is green
  it('the timed page carries each row\'s series for both ranges and the fed lines (POLY-226)', async () => {
    const page = JSON.parse((await visit(w.manager)).wire);
    const rows = page.dash.accounts.flatMap((g: any) => g.accounts.map((r: any) => ({ g: g.key, ...r })));
    const cash = rows.filter((r: any) => r.g === 'cash' || r.g === 'credit_card');
    expect(cash.length, 'checking, savings, the brokerage\'s cash and the card').toBeGreaterThanOrEqual(4);
    for (const r of cash) expect(r.spark['1m'].length, r.name).toBeGreaterThan(20);
    expect(rows.filter((r: any) => r.fed !== null && r.fed.at !== null).length, 'savings, card and brokerage are fed on the world\'s connection').toBeGreaterThanOrEqual(3);
  }, 120_000);
});
