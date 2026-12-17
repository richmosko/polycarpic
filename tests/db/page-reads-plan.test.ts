// POLY-238 (the lead's plan on POLY-238.md, items 2 and 3; SECURITY C-97 "Timing"): a page's time must not follow rows of entities other
// than the page's own. The form is search's: every table read in a page's statements carries the page's entity filter, and the read's
// transaction sets enable_seqscan and jit off, transaction-local. Judged from plans, never from wall time, for every read of a public table
// the root layout load and the page's load send (streamed reads included), each planned in its own transaction just before it runs:
//   - no Seq Scan on raw_transaction, draft, journal_entry or journal_line;
//   - no scan node reads, in one loop, more rows of those tables than the page's entity holds there: the caller also holds a viewer seat in a
//     second entity with as many rows (the policy shows them, the page's filter does not) and three foreign entities hold at least as many;
//   - every such read runs with enable_seqscan and jit off.
// And for every page: no pooled connection keeps the settings afterwards, and no write transaction runs with them.
// Pages: Dashboard, General Ledger (chart, and an account's register), Transactions (plain, and ?posted=). Three fixtures, each its own
// database (helpers/page-reads.ts): a small share, a half share (Persona 1's ten years) and a small instance. Serial, ops area.
// QA_PAGE_READS_OUT=<file> writes every statement seen, with its source line and plan summary, for reads.md. Titles end [red if: <wrong build>].
import { writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withSession } from '../../packages/db/src/index.ts';
import { clientOf } from '../../packages/db/src/auth.ts';
import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect } from './helpers/web-api';
import { fedWorld } from './helpers/feeds';
import { handEntry, postedBank, seat } from './helpers/search';
import { count, one } from './helpers/posting';
import { personaBook } from './helpers/persona-book';
import { oneLine, PAGES, pageWorld, type Page, recordPage, scansOf, SIZES, tablesOf, visitPage, WATCHED, type PageWorld, type Stmt, type Target } from './helpers/page-reads';

const report: unknown[] = [];
afterAll(() => {
  if (process.env.QA_PAGE_READS_OUT) writeFileSync(process.env.QA_PAGE_READS_OUT, JSON.stringify(report, null, 1));
});

/** A node may read a table's rows of the page's entity at most this many times over all its loops (rows x loops): linear in the book, never its square. */
export const TOTAL_BOUND = 4;
/**
 * ...or this many rows, whichever is larger. A tiny book (the small instance: 21 entries, 20 drafts) is read by a nested loop over its own
 * few rows (C3: 441 journal_entry, 400 draft rows, all the page's own), which costs well under a millisecond and grows with nothing an
 * observer controls. The floor keeps the bound from flagging that; every fault seen at c991bd8b4 reads 9,000 rows or more.
 */
export const TOTAL_FLOOR = 1_000;
/**
 * Older reads that fail the bound on the parent (5b2d6ba83) too and that this issue does not rewrite. Each has its own bound, the shape it
 * really has, so it cannot get worse, and names its follow-up issue. A read this build made worse than the parent never goes here.
 * POLY-244 (the lead's plan, item 1): empty. The register's "or" lookup (649 x 25 journal_entry rows on the 12-month book) is now one lookup
 * per column and keeps the bound every other read keeps.
 */
export const KNOWN: { site: RegExp; relation: string; bound: (own: number) => number; issue: string; why: string }[] = [];
/** The bound a node's rows over all loops must keep. */
export const boundFor = (site: string, relation: string, own: number): { max: number; issue?: string } => {
  const k = KNOWN.find((x) => x.relation === relation && x.site.test(site));
  const base = Math.max(TOTAL_BOUND * own, TOTAL_FLOOR);
  return k ? { max: Math.max(base, k.bound(own)), issue: k.issue } : { max: base };
};

const watchedReads = (stmts: Stmt[]): Stmt[] => stmts.filter((s) => s.kind === 'read' && tablesOf(s.text).some((t) => (WATCHED as readonly string[]).includes(t)));

/**
 * POLY-244 (fail closed): the read sites each page must have planned, `file function`, seen on every fixture on the parent (5beba4a6c).
 * A read that drops out of the planned set (unclassified, or no longer sent) turns its page red here; recordPage throws on any statement
 * that names a public table and is neither a read nor a write. Data-dependent reads (seen on some fixtures only) are not pinned.
 */
const LEDGER = 'packages/ledger/src', POSTING = 'packages/posting/src', LIST = 'packages/tenancy/src/entities.ts listMyEntities';
const TX = [`${LEDGER}/manual-reads.ts bankLinesOf`, `${LEDGER}/manual-reads.ts entryAccounts`, `${LEDGER}/manual-reads.ts entryTrails`, `${LEDGER}/manual-reads.ts manualEntries`,
  `${LEDGER}/manual-reads.ts manualEntryCount`, `${LEDGER}/reads.ts entrySummaries`, `${LEDGER}/reads.ts postableAccounts`, `${POSTING}/list.ts forReviewRows`,
  `${POSTING}/list.ts postedRows`, `${POSTING}/list.ts reviewList`, LIST];
export const PLANNED: Record<Page, string[]> = {
  dashboard: [`${LEDGER}/custodial.ts natureTotals`, ...['accountGroups', 'balanceSheet', 'classSums', 'lastFed', 'liabilityAccounts', 'netWorth', 'netWorthSeries', 'recentHandEntries', 'rowSeries'].map((f) => `${LEDGER}/dashboard.ts ${f}`),
    `${LEDGER}/reads.ts entrySummaries`, `${POSTING}/recent.ts recentActivity`, LIST],
  'general-ledger': [`${LEDGER}/chart.ts chartTree`, `${LEDGER}/gl-reads.ts chartBalances`, `${LEDGER}/manual-reads.ts entryAccounts`, `${LEDGER}/manual-reads.ts liveOpenings`, `${LEDGER}/reads.ts postableAccounts`, LIST],
  register: [`${LEDGER}/gl-reads.ts accountRegister`, LIST],
  transactions: TX,
  'transactions-posted': TX,
};
const unplanned = (page: Page, stmts: Stmt[]): string[] => PLANNED[page].filter((pin) => {
  const [file, fn] = pin.split(' ');
  const re = new RegExp(`^${file!.replace(/[.]/g, '\\.')}:\\d+ (?:Module\\.)?${fn}$`);
  return !stmts.some((s) => s.plan && re.test(s.site));
});

/**
 * POLY-244 item 1: the register's link lookups (the entry a row reverses, the entry that reverses it) each go by one key, so every scan of
 * journal_entry the register repeats per row reads at most one row a loop. The "or" across the two columns read the entity's entries per
 * row: 21 a loop on the small instance analyzed, 649 a loop (x 25 rows) on Persona 1's 12-month book unanalyzed, both on the parent.
 */
const registerLinkMisses = (stmts: Stmt[]): string[] => stmts.filter((s) => s.plan && /\baccountRegister$/.test(s.site)).flatMap((s) =>
  scansOf(s.plan).filter((n) => n.relation === 'journal_entry' && n.read / Math.max(n.perLoop, 1) > 1 && n.perLoop > 1)
    .map((n) => `${s.site}: ${n.type} on journal_entry read ${n.perLoop} rows a loop over ${n.read / n.perLoop} loops`));

for (const fx of SIZES) {
  describe(`POLY-238 with ${fx.label}: own ${fx.own} posted and ${fx.ownWaiting} waiting, a seated entity as large, foreign ${fx.foreign} and ${fx.foreignWaiting}`, () => {
    let db: string;
    let pw: PageWorld;
    beforeAll(async () => {
      db = cloneMigrated();
      connect(db);
      pw = await pageWorld(db, fx);
      process.stdout.write(`[POLY-238 fixture] ${fx.label}: ${pw.seconds.toFixed(1)} s\n`);
    }, 600_000);
    afterAll(async () => { await disconnect(); });

    it.each(PAGES)('%s: no Seq Scan on raw_transaction, draft, journal_entry or journal_line, and no node reads a row of another entity  [red if: a read drops the entity filter, or the settings are removed]', async (page) => {
      const { result, stmts } = await recordPage(() => visitPage(pw.me.manager, page, pw.target), { explain: true });
      expect(JSON.stringify(result).length, `${page}: the page carries its data`).toBeGreaterThan(100);
      report.push({ size: fx.label, page, own: pw.own, stmts: stmts.map((s) => ({
        client: s.client, tx: s.tx, kind: s.kind, site: s.site, caller: s.caller, text: oneLine(s.text, 400), tables: tablesOf(s.text), settings: s.settings,
        scans: s.plan ? scansOf(s.plan).map((n) => `${n.type} ${n.relation} ${n.perLoop}x${n.read / Math.max(n.perLoop, 1)}`) : undefined })) });
      const reads = watchedReads(stmts);
      expect(reads.length, `${page}: the page reads the ledger`).toBeGreaterThan(0);
      expect(unplanned(page, stmts), `${page}: pinned read sites not planned`).toEqual([]);
      const misses: string[] = [];
      for (const s of reads) {
        for (const x of scansOf(s.plan).filter((n) => (WATCHED as readonly string[]).includes(n.relation))) {
          if (x.type === 'Seq Scan') misses.push(`${s.site}: Seq Scan on ${x.relation}  | ${oneLine(s.text, 90)}`);
          else if (!x.index && x.perLoop > pw.own[x.relation]!) misses.push(`${s.site}: ${x.type} on ${x.relation} read ${x.perLoop} rows in one loop, the page's entity holds ${pw.own[x.relation]}  | ${oneLine(s.text, 90)}`);
          else if (x.read > boundFor(s.site, x.relation, pw.own[x.relation]!).max) misses.push(`${s.site}: ${x.type} on ${x.relation} read ${x.read} rows over its loops, over its bound ${boundFor(s.site, x.relation, pw.own[x.relation]!).max} (own ${pw.own[x.relation]})  | ${oneLine(s.text, 90)}`);
        }
      }
      expect(misses, `${page}: reads that scan whole tables or read other entities' rows`).toEqual([]);
    }, 180_000);

    it('register: each link lookup on journal_entry reads at most one row a loop  [red if: the register\'s link lookup is an "or" across two columns]', async () => {
      const { stmts } = await recordPage(() => visitPage(pw.me.manager, 'register', pw.target), { explain: true });
      expect(stmts.some((s) => s.plan && /\baccountRegister$/.test(s.site)), 'the register was planned').toBe(true);
      // where the entity holds no more than TOTAL_FLOOR entries, either form reads them all through the policy's index (backend-244, the
      // small instance: 21 a loop for the OR and for one lookup per column); tests/layers/poly-244-register-link.test.ts holds the form there
      if (pw.own.journal_entry! > TOTAL_FLOOR) expect(registerLinkMisses(stmts)).toEqual([]);
    }, 180_000);

    it.each(PAGES)('%s: every read of the four tables runs with enable_seqscan off and jit off  [red if: the settings are removed]', async (page) => {
      const { stmts } = await recordPage(() => visitPage(pw.me.manager, page, pw.target), { explain: true });
      const reads = watchedReads(stmts);
      expect(reads.length).toBeGreaterThan(0);
      expect(reads.filter((s) => s.settings?.enable_seqscan !== 'off' || s.settings?.jit !== 'off').map((s) => `${s.site} ${JSON.stringify(s.settings)}`), page).toEqual([]);
    }, 180_000);
  });
}

// A new book before autovacuum has analyzed it: Persona 1's own rows as the product posts them (helpers/persona-book.ts), no ANALYZE,
// at 12 and 24 months. With no statistics the planner guesses, and a page's read must still stay linear in the page's own rows.
// At 12 months (seceng-238 F3, security-review.md @ 413170c2b) the instance also holds a second book of the same size with the caller
// seated in it (viewer: the policy shows it, the page's filter does not) and a foreign one with no seat, so a full index scan the planner
// chooses without statistics is checked for rows of another entity too.
for (const months of [12, 24]) {
  describe(`POLY-238 on an unanalyzed book: Persona 1 over ${months} months, no ANALYZE`, () => {
    let db: string;
    let t: Target;
    const own: Record<string, number> = {};
    beforeAll(async () => {
      db = cloneMigrated();
      connect(db);
      const { w } = await personaBook(db, months);
      if (months === 12) {
        const seated = (await personaBook(db, months)).w;
        seat(seated, w.manager, 'viewer');
        await personaBook(db, months);
        const seen = await withSession(w.manager.handle, async (tx) => Number((await clientOf(tx as never).query('SELECT count(*)::int AS n FROM public.journal_line WHERE entity_id = $1', [seated.e])).rows[0].n));
        expect(seen, 'the fixture: the caller reads the seated book\'s lines under the policy').toBe(count(db, `SELECT count(*) FROM public.journal_line WHERE entity_id = '${seated.e}'`));
        expect(seen, 'the fixture: the seated book is as large').toBeGreaterThanOrEqual(count(db, `SELECT count(*) FROM public.journal_line WHERE entity_id = '${w.e}'`));
      }
      t = { entity: w.e, account: w.cash, postedRaw: one(db, `SELECT r.id FROM public.raw_transaction r JOIN public.draft d ON d.raw_transaction_id = r.id WHERE r.entity_id = '${w.e}' AND d.entry_id IS NOT NULL ORDER BY r.posted_date, r.id LIMIT 1`) };
      for (const x of WATCHED) own[x] = count(db, `SELECT count(*) FROM public.${x} WHERE entity_id = '${w.e}'`);
      expect(one(db, "SELECT count(*) FROM pg_stat_user_tables WHERE relname IN ('journal_entry', 'journal_line', 'raw_transaction', 'draft') AND (last_analyze IS NOT NULL OR last_autoanalyze IS NOT NULL)"), 'the fixture: no statistics yet').toBe('0');
      user = w.manager;
    }, 600_000);
    let user: PageWorld['me']['manager'];
    afterAll(async () => { await disconnect(); });

    it.each(PAGES)(`%s: no node reads a row of another entity in one loop, nor more than ${TOTAL_BOUND} x the page's own rows (at least ${TOTAL_FLOOR}) of a table over its loops, or its KNOWN bound, and no Seq Scan  [red if: a join re-reads the entity's rows once per outer row, or a read drops the entity filter]`, async (page) => {
      const { stmts } = await recordPage(() => visitPage(user, page, t), { explain: true });
      report.push({ size: `unanalyzed ${months} months`, page, own, stmts: stmts.map((s) => ({ client: s.client, tx: s.tx, kind: s.kind, site: s.site, caller: s.caller, text: oneLine(s.text, 400), tables: tablesOf(s.text), settings: s.settings,
        scans: s.plan ? scansOf(s.plan).map((n) => `${n.type} ${n.relation} ${n.perLoop}x${n.read / Math.max(n.perLoop, 1)}`) : undefined })) });
      expect(unplanned(page, stmts), `${page}: pinned read sites not planned`).toEqual([]);
      const misses: string[] = [];
      for (const s of watchedReads(stmts)) for (const x of scansOf(s.plan).filter((n) => (WATCHED as readonly string[]).includes(n.relation))) {
        if (x.type === 'Seq Scan') misses.push(`${s.site}: Seq Scan on ${x.relation}`);
        else if (!x.index && x.perLoop > own[x.relation]!) misses.push(`${s.site}: ${x.type} on ${x.relation} read ${x.perLoop} rows in one loop, the page's entity holds ${own[x.relation]}`);
        else if (x.read > boundFor(s.site, x.relation, own[x.relation]!).max) misses.push(`${s.site}: ${x.type} on ${x.relation} read ${x.perLoop} x ${x.read / Math.max(x.perLoop, 1)} loops = ${x.read}, own ${own[x.relation]}`);
      }
      expect(misses, page).toEqual([]);
    }, 180_000);

    it('register: each link lookup on journal_entry reads at most one row a loop  [red if: the register\'s link lookup is an "or" across two columns]', async () => {
      const { stmts } = await recordPage(() => visitPage(user, 'register', t), { explain: true });
      expect(stmts.some((s) => s.plan && /\baccountRegister$/.test(s.site)), 'the register was planned').toBe(true);
      if (own.journal_entry! > TOTAL_FLOOR) expect(registerLinkMisses(stmts)).toEqual([]);
    }, 180_000);
  });
}

describe('the bound and its list', () => {
  it('the floor and the named list hold their shape  [red if: the list names no issue, or the floor swallows a fault seen at c991bd8b4]', () => {
    for (const k of KNOWN) { expect(k.issue).toMatch(/^POLY-\d+$/); expect(k.why.length).toBeGreaterThan(20); }
    expect(boundFor('packages/ledger/src/review-reads.ts:12 adjustmentMatches', 'journal_line', 9_002).max, 'adjustmentMatches at the half share read 2,025,000').toBeLessThan(2_025_000);
    expect(boundFor('packages/ledger/src/dashboard.ts:291 liabilityAccounts', 'journal_entry', 649).max, 'liabilityAccounts unanalyzed read 10,124,400').toBeLessThan(10_124_400);
    expect(boundFor('packages/ledger/src/review-reads.ts:32 openingsBefore', 'journal_entry', 301).max, 'openingsBefore at the small share read 9,000').toBeLessThan(9_000);
    // POLY-244 item 1: no named exception is left; the register keeps the common bound, which 649 x 25 (the parent's lookup) breaks
    expect(KNOWN.map((k) => `${k.issue} ${k.relation} ${k.site}`), 'POLY-244: the named list is empty').toEqual([]);
    expect(boundFor('packages/ledger/src/gl-reads.ts:221 accountRegister', 'journal_entry', 649).max, 'POLY-244: the register keeps 4 x own').toBe(2_596);
    expect(boundFor('packages/ledger/src/gl-reads.ts:221 accountRegister', 'journal_entry', 649).max, 'POLY-244: 649 x 25 is outside').toBeLessThan(649 * 25);
  });
});

describe('POLY-238 the settings stay in the page\'s transaction', () => {
  let db: string;
  let pw: PageWorld;
  beforeAll(async () => {
    db = cloneMigrated();
    connect(db);
    pw = await pageWorld(db, SIZES[2]!);
  }, 600_000);
  afterAll(async () => { await disconnect(); });

  it('after every page, the pooled connections read enable_seqscan and jit at their defaults  [red if: a session-level SET, or the settings set once per connection]', async () => {
    for (const page of PAGES) await visitPage(pw.me.manager, page, pw.target);
    // as many sessions at once as the pool holds (helpers/web-api.ts connect: max 4), so every connection a page used is among them
    let ready = 0;
    const seen = await Promise.all(Array.from({ length: 4 }, () => withSession(pw.me.manager.handle, async (tx) => {
      const c = clientOf(tx as never);
      ready++;
      for (let i = 0; i < 200 && ready < 4; i++) await new Promise((r) => setTimeout(r, 10));
      return (await c.query("SELECT pg_backend_pid() AS pid, name, setting, reset_val FROM pg_catalog.pg_settings WHERE name IN ('enable_seqscan', 'jit')")).rows as { pid: number; name: string; setting: string; reset_val: string }[];
    })));
    expect(new Set(seen.map((rows) => rows[0]!.pid)).size, 'four distinct pooled connections').toBe(4);
    for (const rows of seen) {
      expect(rows.map((r) => r.name).sort()).toEqual(['enable_seqscan', 'jit']);
      for (const r of rows) expect(r.setting, `${r.name} on connection ${r.pid}`).toBe(r.reset_val);
    }
  }, 120_000);

  it('no write transaction runs with enable_seqscan or jit off: a bank row posted, a hand entry, a request through the hooks, between page visits  [red if: the settings are set for every transaction, or on a write path]', async () => {
    // a world with no bulk rows: the bulk copies take journal numbers without moving the entity's counter
    const w = await fedWorld(db);
    const { stmts } = await recordPage(async () => {
      await visitPage(pw.me.manager, 'transactions', pw.target);
      await postedBank(w, 'qa write probe');
      await visitPage(pw.me.manager, 'dashboard', pw.target);
      await handEntry(w, 'qa write probe entry');
      expect((await api('GET', '/api/v1/entities', { handle: w.manager.handle })).status).toBe(200);
    }, { explain: false });
    const writes = stmts.filter((s) => s.kind === 'write');
    expect(writes.length, 'the probe saw the writes (a posted row and a hand entry write several tables)').toBeGreaterThanOrEqual(3);
    expect(writes.filter((s) => s.settings?.enable_seqscan !== 'on' || s.settings?.jit !== 'on').map((s) => `${s.site} ${JSON.stringify(s.settings)} ${oneLine(s.text, 80)}`)).toEqual([]);
    // and no statement that sets them shares a transaction with a write
    const key = (s: Stmt) => `${s.client}/${s.tx}`;
    const writeTx = new Set(writes.map(key));
    expect(stmts.filter((s) => writeTx.has(key(s)) && /enable_seqscan|\bjit\b/i.test(s.text)).map((s) => `${s.site} ${oneLine(s.text, 80)}`)).toEqual([]);
  }, 120_000);
});
