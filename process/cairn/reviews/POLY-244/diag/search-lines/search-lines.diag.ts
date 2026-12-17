// POLY-244: searchPosted on POLY-206's 100,000-line book (qa-244's measure.diag.ts seed: 40,000 manual entries "bench <i>"), autovacuum off.
// Two forms: f64378ee2's (search-f64378ee2.ts, a copy) and the build's (packages/ledger/src/search.ts). Two words: "ben" matches every
// entry, "3999" eleven. Per form and word, with no statistics and then after ANALYZE: EXPLAIN (ANALYZE, BUFFERS) of every statement the
// call sends (statement_timeout raised to 300 s, the read settings on), then DIAG_RUNS timed calls; the build's answer must equal the old
// one. Then the build through the route (3 s timeout, every statement of header search). Writes DIAG_OUT/search-lines.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ensureBootstrapLockDir } from '../../../../../../tests/db/helpers/bootstrap-lock.ts';
import { cloneMigrated } from '../../../../../../tests/db/helpers/api';
import { connect, disconnect } from '../../../../../../tests/db/helpers/web-api';
import { must } from '../../../../../../tests/db/helpers/sql';
import { asUser, one, type World } from '../../../../../../tests/db/helpers/posting';
import { fedWorld } from '../../../../../../tests/db/helpers/feeds';
import { plantCategory } from '../../../../../../tests/db/helpers/chart';
import { utcToday } from '../../../../../../tests/db/helpers/manual';
import { recordPage } from '../../../../../../tests/db/helpers/page-reads';
import { searchRoute } from '../../../../../../tests/db/helpers/search';
import { entityReadSettings, sql } from '../../../../../../packages/db/src/index.ts';
import * as OLD from './search-f64378ee2.ts';

const RUNS = Number(process.env.DIAG_RUNS ?? 5);
const OUT = process.env.DIAG_OUT ?? 'temp/search-lines';
const WORDS = ['ben', '3999'];
let db: string;
let w: World;
let L: any;

async function seed(): Promise<void> {
  w = await fedWorld(db);
  const today = utcToday(db);
  const mk = (key: string, n: string, name: string, cls: string, side: string) =>
    one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${w.e}', '${n}', '${name}', '${cls}', '${side}', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = '${key}' RETURNING id`);
  const petty = mk('assets', '1460', 'Petty cash', 'asset', 'debit');
  const others = [
    ...['Safe', 'Car', 'Art', 'Loan to Ann', 'Deposit'].map((n, i) => mk('assets', `${1610 + i * 10}`, n, 'asset', 'debit')),
    ...['Boat loan', 'Tax due'].map((n, i) => mk('liabilities', `${2450 + i * 10}`, n, 'liability', 'credit')),
    ...['Partner capital', 'Gifts in'].map((n, i) => mk('equity', `${3450 + i * 10}`, n, 'equity', 'credit')),
    ...['Fees', 'Rents', 'Royalties', 'Prizes'].map((n) => plantCategory(db, w.e, 'income', n, 'ordinary_income')),
    ...['Food', 'Travel', 'Books', 'Clubs'].map((n) => plantCategory(db, w.e, 'living_expense', n, 'not_deductible')),
  ];
  const back = (d: number) => new Date(Date.parse(`${today}T00:00:00Z`) - d * 86_400_000).toISOString().slice(0, 10);
  const amt = (i: number) => (((i * 7919) % 100000) / 100 + 1).toFixed(2);
  for (let b = 0; b < 40_000; b += 500) {
    const es = [];
    for (let i = b; i < b + 500; i++) {
      const a = amt(i), o1 = others[i % others.length]!, o2 = others[(i * 3 + 1) % others.length]!, a2 = (Number(a) * 2).toFixed(2);
      const lines = i % 2 === 0
        ? [{ accountId: petty, nativeAmount: a, baseAmount: a }, { accountId: o1, nativeAmount: `-${a}`, baseAmount: `-${a}` }]
        : [{ accountId: petty, nativeAmount: a, baseAmount: a }, { accountId: o1, nativeAmount: a, baseAmount: a }, { accountId: o2, nativeAmount: `-${a2}`, baseAmount: `-${a2}` }];
      es.push({ entityId: w.e, postingDate: back(i % 1095), description: `bench ${i}`, sourceRef: 'manual', lines: lines.map((l) => ({ ...l, currency: 'USD' })) });
    }
    await asUser(w.manager, (_q, tx) => L.postEntries(tx, es));
  }
}

beforeAll(async () => {
  ensureBootstrapLockDir();
  db = cloneMigrated();
  connect(db);
  L = await import('../../../../../../packages/ledger/src/index.ts');
  for (const x of ['journal_entry', 'journal_line', 'ledger_account', 'raw_transaction', 'draft']) must(`ALTER TABLE public.${x} SET (autovacuum_enabled = false)`, db);
  await seed();
  mkdirSync(OUT, { recursive: true });
}, 3_600_000);
afterAll(() => disconnect());

const NEW = { searchPosted: (...a: any[]) => L.searchPosted(...a) };
const call = (form: { searchPosted: (...a: any[]) => Promise<any> }, word: string) => asUser(w.manager, async (_q, tx) => {
  await entityReadSettings(tx, sql`pg_catalog.set_config('statement_timeout', '300000', true)`);
  return form.searchPosted(tx, [w.e], { tsquery: `${word}:*`, prefix: word }, 8);
});
const blocks = (p: any) => (p?.['Shared Hit Blocks'] ?? 0) + (p?.['Shared Read Blocks'] ?? 0);

async function phase(label: string) {
  const out: Record<string, unknown> = {};
  for (const word of WORDS) for (const [name, form] of [['f64378ee2', OLD], ['build', NEW]] as const) {
    const { result, stmts } = await recordPage(() => call(form, word), { explain: true, buffers: true });
    const plans = stmts.filter((s) => s.plan).map((s) => ({ site: s.site, ms: s.plan['Actual Total Time'], buffers: blocks(s.plan), plan: s.plan }));
    const times: number[] = [];
    for (let i = 0; i < (name === 'f64378ee2' && label === 'before' ? 1 : RUNS); i++) { const t0 = performance.now(); await call(form, word); times.push(+(performance.now() - t0).toFixed(1)); }
    times.sort((a, b) => a - b);
    out[`${word} ${name}`] = { total: result.total, rows: result.rows.map((r: any) => r.entryId), median: times[Math.floor(times.length / 2)], times, plans };
    process.stdout.write(`[POLY-244 search-lines ${label}] "${word}" ${name}: total ${result.total} median ${times[Math.floor(times.length / 2)]} ms; ${plans.map((p) => `${p.site} ${p.ms.toFixed(0)} ms ${p.buffers} buf`).join(' | ')}\n`);
  }
  for (const word of WORDS) {
    const o = out[`${word} f64378ee2`] as any, n = out[`${word} build`] as any;
    expect([n.total, n.rows], `"${word}": the build answers as f64378ee2`).toEqual([o.total, o.rows]);
  }
  const route: Record<string, unknown> = {};
  for (const word of WORDS) {
    await searchRoute(w.manager, { q: word });
    const times: number[] = []; const statuses: number[] = [];
    for (let i = 0; i < RUNS; i++) { const t0 = performance.now(); statuses.push((await searchRoute(w.manager, { q: word })).status); times.push(+(performance.now() - t0).toFixed(1)); }
    times.sort((a, b) => a - b);
    route[word] = { median: times[Math.floor(times.length / 2)], times, statuses };
    process.stdout.write(`[POLY-244 search-lines ${label}] route "${word}": median ${times[Math.floor(times.length / 2)]} ms statuses ${[...new Set(statuses)].join(',')}\n`);
  }
  return { forms: out, route };
}

it('searchPosted on 100,000 lines: f64378ee2 against the build, before and after ANALYZE', async () => {
  const before = await phase('before');
  must('ANALYZE', db);
  const after = await phase('after');
  writeFileSync(join(OUT, 'search-lines.json'), JSON.stringify({ at: new Date().toISOString(), before, after }, null, 1));
}, 3_600_000);
