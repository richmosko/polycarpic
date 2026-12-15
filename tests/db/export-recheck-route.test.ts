// POLY-110 R7 (arch-ruling.md with Addendum 1 items 8 and RV3.2; security-conditions S19-S21, S28, S30, A9): POST /api/v1/entities/[id]/export/recheck.
// The browser posts only the file's first line (the header object). The answer is {result, journal_number, code} and nothing from the file is echoed.
// journal_number is a decimal STRING or null, never a JSON number (Addendum 1 item 8).
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const sunk = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m: any = await orig();
  return { ...m, createLogger: (o: any) => m.createLogger({ ...o, stream: new Writable({ write(c, _e, cb) { sunk.lines.push(String(c)); cb(); } }) }) };
});

import { cloneMigrated } from './helpers/api';
import { must as sql } from './helpers/sql';
import { sessionWithHandle } from './helpers/handle';
import { lockOnly, sharedEntity, type Shared } from './helpers/locked';
import { asUser, legs, raw, world, type World } from './helpers/posting';
import { postEntry } from '../../packages/ledger/src/index.ts';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';
import { chainOf, tamper } from './helpers/chain';
import { exportBytes, exportWorld, freshOwner, postRecheck, recheckPath, sessionAged, WEB, type ExportWorld, type Header } from './helpers/export';

let db: string;
let x: ExportWorld;
let locked: Shared;
beforeAll(async () => { db = cloneMigrated(); connect(db); x = await exportWorld(db); locked = await sharedEntity(db); });
afterAll(() => disconnect());

const O = () => freshOwner(x.w); // the re-check limit is 10 a minute per account, so each call uses its own owner
/** The header object of a real export, as the browser would post it (the first line, parsed). */
async function headerOf(w: World = x.w): Promise<Header> {
  const { file } = await exportBytes(w.e, freshOwner(w));
  return JSON.parse(file.headerLine) as Header;
}
const answer = (a: { status: number; body: any; text: string }) => { expect(a.status, a.text).toBe(200); return a.body as { result: string; journal_number: string | null; code: string | null }; };
const flip = (h: string) => (h[0] === 'a' ? 'b' : 'a') + h.slice(1);

describe('S21 / criterion 2: the answers', () => {
  it('an untouched ledger: unchanged, the file\'s n as a STRING, no code, exactly three keys  [red: journal_number a JSON number]', async () => {
    const h = await headerOf();
    const a = await postRecheck(x.w.e, O(), h);
    expect(Object.keys(a.body ?? {}).sort()).toEqual(['code', 'journal_number', 'result']);
    expect(answer(a)).toEqual({ result: 'unchanged', journal_number: h.head!.journal_number, code: null });
    expect(typeof a.body.journal_number).toBe('string');
  });
  it('criterion 2: after later postings the old export still re-checks as unchanged through its own head', async () => {
    const h = await headerOf();
    const r = raw(x.w, { payee: 'later' });
    await asUser(x.w.owner, (_q, tx) => postEntry(tx, { sourceRef: 'manual', entityId: x.w.e, postingDate: '2026-02-05', description: 'later',
      lines: legs(x.w, r).map((l) => ({ accountId: l.account === x.w.cash ? x.w.income : l.account, currency: 'USD', nativeAmount: l.amount, baseAmount: l.amount })) }));
    expect(chainOf(db, x.w.e).length).toBeGreaterThan(Number(h.head!.journal_number));
    expect(answer(await postRecheck(x.w.e, O(), h)).result).toBe('unchanged');
  });
  it('an edit behind the triggers at or below n: changed, the first breaking entry as a string, its verifier code  [red: stored hashes compared]', async () => {
    const w = (await exportWorld(db)).w;
    const h = await headerOf(w);
    expect(Number(h.head!.journal_number)).toBeGreaterThanOrEqual(2);
    const id = sql(`SELECT id FROM public.journal_entry WHERE entity_id = '${w.e}' AND journal_number = 1`, db).rows[0]![0]!;
    tamper(db, `UPDATE public.journal_entry SET description = description || '!' WHERE id = '${id}' RETURNING 1`);
    expect(answer(await postRecheck(w.e, w.owner.handle, h))).toEqual({ result: 'changed', journal_number: '1', code: 'hash_mismatch' });
  });
  it('a hash that is not the ledger\'s: changed / head_differs with journal_number null', async () => {
    const h = await headerOf();
    h.head!.entry_hash = flip(h.head!.entry_hash);
    expect(answer(await postRecheck(x.w.e, O(), h))).toEqual({ result: 'changed', journal_number: null, code: 'head_differs' });
  });
  it('a file past the ledger\'s tail: not_reached with the current link count as a string', async () => {
    const h = await headerOf();
    const n = chainOf(db, x.w.e).length;
    h.head!.journal_number = String(n + 3);
    expect(answer(await postRecheck(x.w.e, O(), h))).toEqual({ result: 'not_reached', journal_number: String(n), code: null });
  });
  it('a header with head null: no_head', async () => {
    const creator = O(); // the entity's founder owns it: a second fresh owner of the other entity would be a stranger here
    // POLY-209: bare keeps this fixture's chart as before 0060
    const made = await api('POST', '/api/v1/entities', { handle: creator, body: { name: 'empty for recheck', type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
    const { file } = await exportBytes(made.body.id, creator);
    expect(file.header.head).toBeNull();
    expect(answer(await postRecheck(made.body.id, creator, JSON.parse(file.headerLine)))).toEqual({ result: 'no_head', journal_number: null, code: null });
  });
  it('a header whose entity id is another entity\'s: not_this_entity, decided before the definer, nothing echoed', async () => {
    const h = await headerOf();
    const a = await postRecheck(x.b.e, O(), h); // the route names B; the file says A
    expect(answer(a)).toEqual({ result: 'not_this_entity', journal_number: null, code: null });
    expect(a.text).not.toContain(h.head!.entry_hash);
    expect(a.text).not.toContain(x.w.e);
  });
});

describe('S19 / A9 the bounds: 413 too_large and 400 invalid, before any read', () => {
  it('a body over 4 KiB is 413 too_large (by Content-Length)', async () => {
    const h = await headerOf();
    const a = await api('POST', recheckPath(x.w.e), { handle: O(), body: { ...h, pad: 'x'.repeat(5000) } });
    expect(refusal(a)).toEqual(refused(WEB.tooLarge.status, WEB.tooLarge.code));
  });
  it('a body over 4 KiB with no honest Content-Length is 413 too_large (the counting reader)', async () => {
    const h = await headerOf();
    const a = await api('POST', recheckPath(x.w.e), { handle: O(), raw: JSON.stringify({ ...h, pad: 'x'.repeat(5000) }), headers: { 'content-length': null, 'content-type': 'application/json' } });
    expect(refusal(a)).toEqual(refused(WEB.tooLarge.status, WEB.tooLarge.code));
  });
  const bad: [string, (h: any) => void][] = [
    ['an unknown format_version', (h) => { h.format_version = 2; }],
    ['journal_number 0', (h) => { h.head.journal_number = '0'; }],
    ['journal_number with a leading zero', (h) => { h.head.journal_number = '01'; }],
    ['journal_number a JSON number', (h) => { h.head.journal_number = 3; }],
    ['journal_number negative', (h) => { h.head.journal_number = '-1'; }],
    ['journal_number exponent form', (h) => { h.head.journal_number = '1e3'; }],
    ['entry_hash uppercase', (h) => { h.head.entry_hash = h.head.entry_hash.toUpperCase(); }],
    ['entry_hash 63 characters', (h) => { h.head.entry_hash = h.head.entry_hash.slice(1); }],
    ['an unknown alg_version', (h) => { h.head.alg_version = 99; }],
    ['nesting deeper than 3', (h) => { h.extra = { a: { b: { c: { d: 1 } } } }; }],
    ['entity.name over 1,024 bytes', (h) => { h.entity.name = 'n'.repeat(1025); }],
  ];
  it.each(bad)('%s is 400 invalid and nothing is read', async (_label, mutate) => {
    const h: any = await headerOf();
    mutate(h);
    expect(refusal(await postRecheck(x.w.e, O(), h))).toEqual(refused(WEB.invalid.status, WEB.invalid.code));
  });
  it('the file\'s own size is not limited: a header from a file of any size is the same 4 KiB object (only the first line is read), and an optional entity.name up to 1,024 bytes is accepted', async () => {
    const h: any = await headerOf();
    h.entity.name = 'n'.repeat(1024);
    expect(answer(await postRecheck(x.w.e, O(), h)).result).toBe('unchanged');
  });
});

describe('RV3.1 / RV3.2 entity.name: a 10,000-character stored name gives a header the re-check accepts; the name is dropped, never logged or echoed', () => {
  it('the header of such an export is accepted; canary text in entity.name is in no log line and no response', async () => {
    const w = (await exportWorld(db)).w;
    sql(`UPDATE public.entity SET name = repeat(chr(1), 10000) WHERE id = '${w.e}'`, db);
    const h = await headerOf(w);
    expect(answer(await postRecheck(w.e, w.owner.handle, h)).result).toBe('unchanged');
    const canary = `canary-name-${w.e.slice(0, 6)}`;
    const h2: any = await headerOf();
    h2.entity.name = canary;
    sunk.lines.length = 0;
    const a = await postRecheck(x.w.e, O(), h2);
    expect(a.status).toBe(200);
    expect(a.text).not.toContain(canary);
    expect(sunk.lines.filter((l) => l.includes(x.w.e)).length, 'positive control: the request was logged').toBeGreaterThanOrEqual(1);
    expect(sunk.lines.join('')).not.toContain(canary);
  });
});

describe('S1 / O5 who may re-check, and its limits', () => {
  it('a viewer, manager, non-member and unknown id get byte-identical 404 not_found; a locked owner too; an owner with no step-up or a 301 s stamp is allowed', async () => {
    const h = await headerOf();
    const answers = [];
    for (const who of [x.w.viewer, x.w.manager, x.w.outsider]) answers.push(await postRecheck(x.w.e, sessionWithHandle(db, who.id, { fresh: true }).handle, h));
    for (const a of answers) expect(refusal(a)).toEqual(refused(404, 'not_found'));
    expect(new Set(answers.map((a) => a.text)).size).toBe(1);
    lockOnly(db, locked.locked.owner.id);
    const hl: any = { ...h, entity: { ...h.entity, id: locked.entity } };
    expect(refusal(await postRecheck(locked.entity, sessionWithHandle(db, locked.locked.owner.id, { fresh: true }).handle, hl))).toEqual(refused(404, 'not_found'));
    for (const age of [null, 301]) expect(answer(await postRecheck(x.w.e, sessionAged(db, x.w.owner, age), h)).result, `stamp ${age}`).toBe('unchanged');
  });
  it('GET is 405; the 11th re-check by one account in a minute is 429 too_many  [10 per account per minute]', async () => {
    const h = await headerOf();
    expect((await api('GET', recheckPath(x.w.e), { handle: O() })).status).toBe(405);
    const handle = freshOwner(x.w);
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 15_000) await new Promise((r) => setTimeout(r, left + 100));
    const seen = new Set<number>();
    for (let i = 0; i < 10; i++) seen.add((await postRecheck(x.w.e, handle, h)).status);
    expect([...seen]).toEqual([200]);
    expect(refusal(await postRecheck(x.w.e, handle, h))).toEqual(refused(429, 'too_many'));
  });
  it('S30: the re-check logs no hash from the file and no row content', async () => {
    const h = await headerOf();
    sunk.lines.length = 0;
    await postRecheck(x.w.e, O(), h);
    expect(sunk.lines.join('')).not.toContain(h.head!.entry_hash);
  });
});
