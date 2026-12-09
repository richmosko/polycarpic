// POLY-110 R8a (arch-ruling.md; Addendum 1 RV5; security-conditions A4, C1): the owners' email. The exporter's name is read at SEND time by
// app.export_mail_actor (poly_worker only), stripped and capped there, and plain text (Addendum E withdrew the HTML escaping). Planted name, red first: unescaped, or in the Subject.
// This file imports no ledger or web code (it lives in the auth area, tests/ci/db-filter-imports): the entity is a Business made through poly_app
// with no entries, so the head is null here; the head's text in the mail is pinned by export-definers (payload) and the template's own unit test.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated, dbEnv } from './helpers/api';
import { must as sql } from './helpers/sql';
import { ENTER_SESSION, sessionWithHandle } from './helpers/handle';
import { company, member, seatAs } from './helpers/locked';
import { pgmod } from './helpers/second-step';
import { url } from './helpers/pg';

type Sent = { to: string; subject: string; text: string };
const memMailer = () => { const m = { sent: [] as Sent[], async send(x: Sent) { m.sent.push(x); } }; return m; };

let db: string;
let e: string;
let owner: { id: string; handle: string; name: string; email: string };
let co: { id: string; email: string };
beforeAll(async () => {
  db = cloneMigrated();
  const c = await company(db);
  e = c.entity;
  const row = sql(`SELECT name, email FROM public."user" WHERE id = '${c.owner}'`, db).rows[0]!;
  owner = { id: c.owner, handle: sessionWithHandle(db, c.owner, { fresh: true }).handle, name: row[0]!, email: row[1]! };
  const m = await member(db);
  seatAs(db, e, m.id, 'owner');
  co = { id: m.id, email: m.email };
});
afterAll(async () => { await (await import('../../packages/db/src/startup.ts')).close(); });

const SHA = 'c'.repeat(64);
// C1's planted name: CR LF header injection, a right-to-left override, markup. Bidi written as an escape (no raw bidi character in this file).
const PLANTED = 'Mallory\r\nBcc: x@example.com\u202E<b>x</b>';
const ORIGIN = 'https://app.qa.test';

/** A real export at the database level (begin, complete, commit) as the owner; returns the event id. */
async function exportOnce(): Promise<string> {
  const c = new pgmod.Client({ connectionString: url('poly_app', db) });
  await c.connect();
  const q = async (text: string, values?: unknown[]) => (await c.query({ text, values, queryMode: 'extended' })).rows as any[];
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await q(ENTER_SESSION, [owner.handle]);
    await q('SELECT * FROM app.begin_export($1)', [e]);
    const id = (await q('SELECT app.complete_export($1, $2, $3) AS id', [e, SHA, 100]))[0].id as string;
    await c.query('COMMIT');
    return id;
  } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
}
const actor = async (outbox: string): Promise<{ is_exporter: boolean; name: string | null }[]> => {
  const c = new pgmod.Client({ connectionString: url('poly_worker', db) });
  await c.connect();
  try { await c.query('BEGIN'); return (await c.query({ text: 'SELECT * FROM app.export_mail_actor($1)', values: [outbox], queryMode: 'extended' })).rows; } finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
};
const outboxOf = (event: string, user: string): string => sql(`SELECT id FROM app.mail_outbox WHERE kind = 'export_completed' AND payload ->> 'event_id' = '${event}' AND user_id = '${user}'`, db).rows[0]![0]!;
const drain = async (mailer: ReturnType<typeof memMailer>) => {
  const st = await import('../../packages/db/src/startup.ts');
  st.configure({ app: dbEnv('poly_app', db), worker: dbEnv('poly_worker', db), max: 2 });
  return ((await import('../../apps/worker/src/jobs/mail.ts')) as any).drainMail({ mailer, origin: ORIGIN, limit: 500 });
};
const setName = (id: string, name: string) => sql(`UPDATE public."user" SET name = $q$${name}$q$ WHERE id = '${id}'`, db);
const clearOutbox = () => sql(`DELETE FROM app.mail_outbox`, db);

describe('RV5 export_mail_actor: zero rows for anything but an export_completed row; name only; return type pinned', () => {
  it('returns (is_exporter, name) for the exporter\'s own row and for a co-owner\'s row; never an email address  [red: the "you" flag taken from the payload]', async () => {
    const ev = await exportOnce();
    const mine = await actor(outboxOf(ev, owner.id));
    const theirs = await actor(outboxOf(ev, co.id));
    expect(mine).toEqual([{ is_exporter: true, name: owner.name }]);
    expect(theirs).toEqual([{ is_exporter: false, name: owner.name }]);
    expect(JSON.stringify([mine, theirs])).not.toContain('@');
  });
  it('an unknown id and a row of another kind return zero rows  [red: called on another kind\'s row]', async () => {
    const other = sql(`INSERT INTO app.mail_outbox (user_id, kind, to_address, payload) VALUES ('${owner.id}', 'password_changed', '${owner.email}', '{"exporter_user_id":"${owner.id}"}'::jsonb) RETURNING id`, db).rows[0]![0]!;
    expect(await actor(other)).toEqual([]);
    expect(await actor(crypto.randomUUID())).toEqual([]);
  });
  it('the return type is exactly (is_exporter boolean, name text)', () => {
    expect(sql(`SELECT pg_get_function_result(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname = 'export_mail_actor'`, db).rows[0]![0]).toBe('TABLE(is_exporter boolean, name text)');
  });
  it('C1 in the definer: controls (U+0000-U+001F, U+007F) and bidi characters stripped, capped at 64 characters with …, an all-stripped or empty name comes back null or empty', async () => {
    const run = async (name: string) => { setName(owner.id, name); const ev = await exportOnce(); return (await actor(outboxOf(ev, co.id)))[0]!.name; };
    expect(await run(PLANTED)).toBe('MalloryBcc: x@example.com<b>x</b>');
    const long = await run('N'.repeat(100));
    expect([...long!].length).toBeLessThanOrEqual(64);
    expect(long!.endsWith('…')).toBe(true);
    expect(long!.startsWith('N'.repeat(10))).toBe(true);
    for (const empty of ['\u202E\u202D\r\n', '']) expect([null, '']).toContain(await run(empty));
    setName(owner.id, owner.name);
  });
});

describe('R8a the mail the worker sends  [red: name unescaped, the name in the Subject, the "you" flag trusted from the payload]', () => {
  const sendFor = async (name: string) => {
    setName(owner.id, name);
    clearOutbox();
    await exportOnce();
    const mm = memMailer();
    await drain(mm);
    return mm.sent;
  };
  it('every owner gets one mail; the exporter\'s says You, the co-owner\'s names the exporter; Subject and recipients are the same for a plain name and the planted one', async () => {
    const plain = await sendFor('Olive Plain');
    const bad = await sendFor(PLANTED);
    expect(plain).toHaveLength(2);
    expect(bad).toHaveLength(2);
    expect(bad.map((m) => m.subject).sort(), 'Subject unchanged by the planted name').toEqual(plain.map((m) => m.subject).sort());
    expect(bad.map((m) => m.to.toLowerCase()).sort()).toEqual([owner.email, co.email].map((s) => s.toLowerCase()).sort());
    const own = bad.find((m) => m.to.toLowerCase() === owner.email.toLowerCase())!;
    const other = bad.find((m) => m !== own)!;
    expect(own.text).toMatch(/\bYou\b/);
    expect(own.text).not.toContain('Mallory');
    expect(other.text).toContain('Mallory');
  });
  it('Addendum E: a single text/plain part; the planted name arrives as exactly MalloryBcc: x@example.com<b>x</b> (stripped in the definer, plain text, no HTML escaping), with no CR, no Bcc line, no bidi character; Subject and recipients byte-identical to a plain "Mallory"\'s  [red: no stripping in the definer, or the name in the Subject]', async () => {
    const plain = await sendFor('Mallory');
    const sent = await sendFor(PLANTED);
    for (const m of sent) expect(Object.keys(m).sort(), 'one text part: no html, no attachments').toEqual(['idempotencyKey', 'subject', 'text', 'to']);
    const other = sent.find((m) => m.text.includes('Mallory'))!;
    expect(other).toBeDefined();
    expect(other.text).toContain('MalloryBcc: x@example.com<b>x</b>');
    expect(other.text).not.toMatch(/\r/);
    expect(other.text).not.toMatch(/^Bcc:/m);
    expect(other.text).not.toMatch(/[\u202A-\u202E\u2066-\u2069\u200E\u200F]/);
    expect(sent.map((m) => m.subject).sort(), 'Subject byte-identical to a plain name\'s').toEqual(plain.map((m) => m.subject).sort());
    for (const m of sent) expect(m.subject).not.toContain('Mallory');
  });
  it('an entity with no posted entries says so in the mail (no JE number), and the body carries the file\'s SHA-256, the entity name and a time', async () => {
    const sent = await sendFor('Olive Plain');
    const t = sent[0]!.text;
    expect(t).toMatch(/no posted entries/i);
    expect(t).not.toMatch(/JE-\d/);
    expect(t).toContain(SHA);
    expect(t).toContain(sql(`SELECT name FROM public.entity WHERE id = '${e}'`, db).rows[0]![0]!);
    expect(t).toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});
