// POLY-110 R8 (arch-ruling.md; Addendum 1 items 8-9, RV2, RV6, RV7; security-conditions S1, S2, S18): the Export page's load and the receipt read.
//  - who reaches the page: owner of the entity in the caller's list, else error(404), identical for a viewer, manager, non-member, unknown id and a
//    foreign ?entity= (never the shell's fallback to another entity), without a redirect;
//  - lastExport(tx, entityId): the latest export.completed row, with the file name rebuilt from the entity id and `at`; `at` equals the header's
//    exported_at AS STRINGS (the page's #done test, item 9), and a second export whose complete_export fails leaves the first receipt, so `at` differs.
// The load event is built as custodial-api.test.ts builds one (locals.handle, parent() with current and switcher).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must as sql } from './helpers/sql';
import { sessionWithHandle } from './helpers/handle';
import { asUser, world, type User, type World } from './helpers/posting';
import { api, connect, disconnect } from './helpers/web-api';
import * as ledger from '../../packages/ledger/src/index.ts';
import { exportBytes, exportEvents, exportPath, exportWorld, fileNameRe, freshOwner, sha256hex, storedHead, type ExportWorld } from './helpers/export';

let db: string;
let x: ExportWorld;
beforeAll(async () => { db = cloneMigrated(); connect(db); x = await exportWorld(db); });
afterAll(() => disconnect());

type Ev = { handle: string; current: string; switcher: { id: string; name: string; type: string; role: string }[]; entity?: string | null };
const ev = (e: Ev) => ({
  locals: { handle: e.handle },
  parent: async () => ({ current: e.current, switcher: e.switcher }),
  url: new URL(`http://x/settings/export${e.entity ? `?entity=${e.entity}` : ''}`),
  cookies: { get: () => undefined },
});
const load = async (e: Ev): Promise<any> => ((await import('../../apps/web/src/routes/settings/export/+page.server.ts')) as any).load(ev(e));
const entry = (id: string, role: string) => ({ id, name: 'E', type: 'trust', role });
/** The failure a load throws, as { status, body }, or null when it returned. */
const thrown = async (p: Promise<unknown>) => p.then(() => null, (e: any) => ({ status: e?.status, body: JSON.stringify(e?.body ?? null), redirect: e?.location ?? null }));

describe('R8 / S1 / S2 / RV6: who reaches the page', () => {
  it('an owner of the entity gets the page data for exactly that entity, with or without ?entity=', async () => {
    for (const entity of [x.w.e, null]) {
      const d = await load({ handle: x.w.owner.handle, current: x.w.e, switcher: [entry(x.w.e, 'owner'), entry(x.b.e, 'owner')], entity });
      expect(JSON.stringify(d)).toContain(x.w.e);
      expect(JSON.stringify(d)).not.toContain(x.b.e);
    }
  });
  it('a viewer, a manager, a non-member, an unknown id: each error(404), the same status and body, no redirect  [red: the shell\'s fallback to another entity answers 200]', async () => {
    const cases: [string, Ev][] = [
      ['viewer', { handle: x.w.viewer.handle, current: x.w.e, switcher: [entry(x.w.e, 'viewer')], entity: x.w.e }],
      ['manager', { handle: x.w.manager.handle, current: x.w.e, switcher: [entry(x.w.e, 'manager')], entity: x.w.e }],
      ['non-member', { handle: x.w.outsider.handle, current: 'own', switcher: [entry('own', 'owner')], entity: x.w.e }],
      ['unknown id', { handle: x.w.owner.handle, current: x.w.e, switcher: [entry(x.w.e, 'owner')], entity: crypto.randomUUID() }],
    ];
    const got = [];
    for (const [label, c] of cases) { const t = await thrown(load(c)); expect(t, label).not.toBeNull(); expect(t!.status, label).toBe(404); expect(t!.redirect, label).toBeNull(); got.push(t!.body); }
    expect(new Set(got).size, 'one body for all four').toBe(1);
  });
  it('RV6: ?entity= naming an entity where the caller is a viewer, while the caller owns another entity, is 404, never the other entity\'s page', async () => {
    const t = await thrown(load({ handle: x.w.owner.handle, current: x.b.e, switcher: [entry(x.b.e, 'owner'), entry(x.w.e, 'viewer')], entity: x.w.e }));
    expect(t?.status).toBe(404);
  });
  it('a present but foreign or malformed ?entity= is 404 even when the shell\'s current entity is owned', async () => {
    for (const entity of [crypto.randomUUID(), 'not-a-uuid', '../x']) {
      const t = await thrown(load({ handle: x.w.owner.handle, current: x.w.e, switcher: [entry(x.w.e, 'owner')], entity }));
      expect(t?.status, entity).toBe(404);
    }
  });
  it('with no ?entity=, the shell\'s current entity decides: owned loads, viewer 404', async () => {
    expect((await thrown(load({ handle: x.w.viewer.handle, current: x.w.e, switcher: [entry(x.w.e, 'viewer')] })))?.status).toBe(404);
    expect(await thrown(load({ handle: x.w.owner.handle, current: x.w.e, switcher: [entry(x.w.e, 'owner')] }))).toBeNull();
  });
});

describe('R8 the receipt (S18, A6) and the #done rule (Addendum 1 item 9)', () => {
  const lastExport = (handle: string, e: string): Promise<any> => asUser({ handle } as User, (_q, tx) => (ledger as any).lastExport(tx, e));
  it('before any export the receipt is null (the page\'s #first)', async () => {
    const w = await world(db);
    expect(await lastExport(w.owner.handle, w.e)).toBeNull();
  });
  it('after an export: {at, actorUserId, fileName, sha256, bytes, head}; fileName is rebuilt from the entity id and at; sha256 and bytes are the received bytes\'; at equals the header\'s exported_at as strings  [red: at a Date, or taken from the clock again]', async () => {
    const w = (await exportWorld(db)).w; // posted entries, so the head is a real one: a null head would pass the comparison below vacuously
    const { answer, file } = await exportBytes(w.e, w.owner.handle);
    const r = await lastExport(w.owner.handle, w.e);
    const bytes = Buffer.from(answer.text, 'utf8');
    expect(Object.keys(r).sort()).toEqual(['actorUserId', 'at', 'bytes', 'fileName', 'head', 'sha256']);
    expect(r).toMatchObject({ actorUserId: w.owner.id, sha256: sha256hex(bytes), bytes: bytes.length,
      head: { journalNumber: file.header.head!.journal_number, entryHash: file.header.head!.entry_hash, algVersion: file.header.head!.alg_version } }); // ChainHead is camelCase (chain.ts; ruling R8 names no other form)
    expect(typeof r.at).toBe('string');
    expect(r.at, 'item 9: the page compares these two strings').toBe(file.header.exported_at);
    expect(r.fileName).toMatch(fileNameRe(w.e));
    expect(answer.headers.get('content-disposition')).toContain(r.fileName);
  });
  it('item 9: export twice with the ledger unchanged, the second complete_export fails: the receipt is still the FIRST (same bytes length, different at), so the second download is not a completed export', async () => {
    const w = await world(db);
    const first = await exportBytes(w.e, w.owner.handle);
    const hdl = freshOwner(w);
    sql(`CREATE FUNCTION public.qa_refuse_export2() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'qa fault' USING ERRCODE = 'XX001'; END $$;
         CREATE TRIGGER qa_refuse_export2 BEFORE INSERT ON public.audit_event FOR EACH ROW WHEN (NEW.kind = 'export.completed' AND NEW.entity_id = '${w.e}') EXECUTE FUNCTION public.qa_refuse_export2()`, db);
    let text = '';
    let clean = true;
    try {
      const res = await api('POST', exportPath(w.e), { handle: hdl, body: {}, stream: true });
      expect(res.status).toBe(200);
      const reader = res.response!.body!.getReader();
      try { for (;;) { const { done, value } = await reader.read(); if (done) break; text += Buffer.from(value).toString('utf8'); } } catch { clean = false; }
    } finally { sql(`DROP TRIGGER qa_refuse_export2 ON public.audit_event; DROP FUNCTION public.qa_refuse_export2()`, db); }
    expect(clean, 'the fault fired: the second stream ended in an error').toBe(false);
    expect(exportEvents(db, w.e), 'still exactly the first event').toHaveLength(1);
    const r = await lastExport(w.owner.handle, w.e);
    expect(r.at).toBe(first.file.header.exported_at);
    const header2 = JSON.parse(text.split('\n')[0]!) as { exported_at: string };
    expect(r.at, 'the second header\'s exported_at is not the receipt\'s, so the page shows #dropped').not.toBe(header2.exported_at);
    expect(r.bytes, 'same content, same byte count: bytes alone would pass a dropped second download').toBe(Buffer.byteLength(first.answer.text));
  });
  it('"entries since the last export": the current head minus the receipt\'s head, numbering being gapless', async () => {
    const w = (await exportWorld(db)).w;
    const { file } = await exportBytes(w.e, w.owner.handle);
    const r = await lastExport(w.owner.handle, w.e);
    expect(Number(storedHead(db, w.e)!.journal_number) - Number(r.head!.journalNumber)).toBe(0);
    expect(r.head!.journalNumber).toBe(file.header.head!.journal_number);
  });
  it('S18: a viewer, manager or non-member reads no receipt row (the audit_event select policy)', async () => {
    const w = x.w;
    await exportBytes(w.e, freshOwner(w));
    for (const u of [w.viewer, w.manager, w.outsider]) expect(await lastExport(sessionWithHandle(db, u.id, { fresh: true }).handle, w.e), u.name).toBeNull();
  });
});

describe('R8 card counts are current, over the derived list', () => {
  it('the page data names Accounts, Journal entries, Raw imports and Drafts with the live counts for the entity, and "N records in all" over the derived tables (POLY-204: entity_import_settings is one)', async () => {
    const w: World = x.w;
    const d = await load({ handle: w.owner.handle, current: w.e, switcher: [entry(w.e, 'owner')], entity: w.e });
    const text = JSON.stringify(d);
    const count = (t: string) => Number(sql(`SELECT count(*) FROM ${t} WHERE entity_id = '${w.e}'`, db).rows[0]![0]);
    const total = ['public.journal_entry', 'public.journal_line', 'public.journal_chain', 'public.entity_journal_counter', 'public.ledger_account', 'public.custodial_account', 'public.raw_transaction', 'public.raw_transaction_payload', 'public.import_batch', 'public.provider_account', 'public.provider_connection', 'public.draft', 'public.draft_line', 'public.rule', 'public.provider_category_map', 'public.custodial_feed_range', 'public.journal_entry_original', 'public.entity_import_settings'].reduce((n, t) => n + count(t), 0);
    for (const n of [count('public.ledger_account'), count('public.journal_entry'), count('public.raw_transaction'), count('public.draft'), total]) expect(text, `the count ${n}`).toContain(String(n));
    // the substring check above can be met by a uuid or a timestamp; the named fields are compared exactly (R8 once stayed green on a stale total of 46 against 47)
    expect((d as any).counts, 'the counts by name, the total a number').toEqual({ accounts: count('public.ledger_account'), journalEntries: count('public.journal_entry'), rawImports: count('public.raw_transaction'), drafts: count('public.draft'), total });
  });
});
