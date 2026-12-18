// POLY-85 R6 / criterion 4: structured JSON logs to a committed schema; allowlist first, redaction as backstop (C-33).
// Surface assumed (reconcile in `make` only): `createLogger({ service, stream })` from ./log.ts (= @poly/config/log);
// `log.<level>(event, fields?)`; stream is any Writable receiving one JSON line per call.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import { CANARIES, assertNoCanary } from '../../../tests/log/canary.ts';
import { createLogger } from './log.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = join(HERE, '..', 'log.schema.json');
const schema = () => JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
const validate = (() => {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  addFormats.default ? (addFormats as any).default(ajv) : (addFormats as any)(ajv);
  return ajv.compile(schema());
})();

const make = (service: 'web' | 'worker' | 'migrate' = 'web') => {
  const lines: string[] = [];
  const stream = new Writable({ write(c, _e, cb) { lines.push(...String(c).split('\n').filter(Boolean)); cb(); } });
  const log: any = createLogger({ service, stream } as any);
  return { log, lines, out: () => lines.join('\n'), json: () => lines.map((l) => JSON.parse(l)) };
};
const UUID = '3f2b8c1e-9d4a-4e6b-8a57-0c1d2e3f4a5b';

describe('the committed schema', () => {
  it('is JSON Schema 2020-12 with top-level additionalProperties:false', () => {
    const s = schema();
    expect(s.$schema).toMatch(/2020-12/);
    expect(s.additionalProperties).toBe(false);
  });
  it('requires exactly ts, level, service, event', () => expect([...schema().required].sort()).toEqual(['event', 'level', 'service', 'ts']));
  it('declares exactly the allowed fields (SECURITY 9 "Logged" list + R3/R4 needs), and no free-text msg', () => {
    const keys = Object.keys(schema().properties).sort();
    expect(keys).toEqual(['commit', 'connection_id', 'count', 'deadline', 'deleted', 'dropped', 'entity_id', 'err', 'event', 'failed', 'fault', 'job', 'kind', 'latency_ms', 'level', 'method', 'migration', 'ms', 'outcome', 'passkey_id', 'peak_waiting', 'per_address', 'queue_full', 'req_id', 'route', 'run_id', 'sent', 'service', 'status', 'ts', 'user_id', 'var',
      // POLY-191: posting.gate_failed (D30) and posting.bulk (D40); `entity_id` and `failed` were already declared
      'gate', 'draft_count', 'requested', 'count_posted', 'count_changed', 'count_already_posted', 'count_needs_review', 'count_not_attempted', 'count_failed',
      // POLY-109 ruling §5.4: ledger_verify.run, four counts
      'live', 'ok', 'broken', 'unreadable',
      // POLY-190 C12a: ledger_verify.run's entities tombstoned during the run
      'gone',
      // POLY-205 ruling §4, §9: credential_keyring.state, credential_keys.published and the web's link.key_state
      'key_id', 'key_ids', 'replaced', 'state', 'published', 'retired', 'flagged', 'restored',
      // POLY-211 ruling Addendum 3: journal.manual_posted and journal.manual_corrected
      'entry_kind', 'line_count',
      // POLY-222 ruling §5 (SC8): journal.import_ungrouped
      'entry_count',
      // POLY-253 seams §2: provider_account.map_refused
      'refusal',
      // POLY-196 ruling §3: import_poll.target's failure record
      'failure_code', 'failure_rows', 'index', 'field'].sort());
    expect(keys).not.toContain('msg');
    expect(keys).not.toContain('message');
    // D30, D40: nothing that could carry a payee, memo, amount, account or database text
    expect(keys.filter((k) => /payee|memo|amount|account(?!_)|name|description|pattern|journal|detail|text/i.test(k))).toEqual([]);
  });
  // POLY-211 ruling Addendum 3: two new keys; the two lines carry exactly these and nothing else.
  it('POLY-211: journal.manual_posted and journal.manual_corrected arrive whole with entry_kind and line_count  [red if: the allowlist drops either key]', () => {
    expect(schema().properties.entry_kind).toEqual({ type: 'string', enum: ['entry', 'opening', 'adjustment', 'import'] }); // POLY-216 §5: gains 'adjustment'; POLY-219 SC1: gains 'import'
    expect(schema().properties.line_count).toEqual({ type: 'integer', minimum: 2, maximum: 50 });
    const posted = { entity_id: UUID, entry_kind: 'entry', line_count: 3 };
    const corrected = { entity_id: UUID, entry_kind: 'opening' };
    for (const [event, fields] of [['journal.manual_posted', posted], ['journal.manual_corrected', corrected]] as const) {
      const { log, json } = make();
      log.info(event, fields);
      const { ts: _ts, level: _l, service: _s, event: _e, ...rest } = json()[0];
      expect(rest).toEqual(fields);
      expect(validate(json()[0]), JSON.stringify(validate.errors)).toBe(true);
    }
    const line = { ts: '2026-12-06T12:00:00.000Z', level: 'info', service: 'web', event: 'journal.manual_posted' };
    expect(validate({ ...line, ...posted })).toBe(true);
    expect(validate({ ...line, ...posted, line_count: 1 })).toBe(false);
    expect(validate({ ...line, ...posted, line_count: 51 })).toBe(false);
    expect(validate({ ...line, ...posted, entry_kind: 'other' })).toBe(false);
  });
  // POLY-222 ruling §5, seceng SC8: journal.import_ungrouped carries entity_id, draft_count and entry_count only.
  it('POLY-222: journal.import_ungrouped arrives whole with draft_count and entry_count; entry_count is an integer 2 to 200  [red if: entry_count left out of the schema, or unbounded]', () => {
    expect(schema().properties.entry_count).toEqual({ type: 'integer', minimum: 2, maximum: 200 });
    const fields = { entity_id: UUID, draft_count: 3, entry_count: 2 };
    const { log, json } = make();
    log.info('journal.import_ungrouped', fields);
    const { ts: _ts, level: _l, service: _s, event: _e, ...rest } = json()[0];
    expect(rest).toEqual(fields);
    expect(json()[0]).not.toHaveProperty('dropped');
    const line = { ts: '2026-12-14T12:00:00.000Z', level: 'info', service: 'web', event: 'journal.import_ungrouped' };
    expect(validate({ ...line, ...fields })).toBe(true);
    expect(validate({ ...line, ...fields, entry_count: 200 })).toBe(true);
    for (const bad of [1, 201, 2.5, '2']) expect(validate({ ...line, ...fields, entry_count: bad }), String(bad)).toBe(false);
  });
  const COUNTS = ['count_posted', 'count_changed', 'count_already_posted', 'count_needs_review', 'count_not_attempted', 'count_failed'] as const;
  it('POLY-191: the gate is G1 to G6 and the posting counts are integers bounded by the route caps  [red if: a posting field is free text or unbounded]', () => {
    expect(schema().properties.gate).toEqual({ type: 'string', enum: ['G1', 'G2', 'G3', 'G4', 'G5', 'G6'] });
    expect(schema().properties.draft_count).toEqual({ type: 'integer', minimum: 1, maximum: 200 });
    expect(schema().properties.requested).toEqual({ type: 'integer', minimum: 1, maximum: 100 });
    for (const k of COUNTS) expect(schema().properties[k], k).toEqual({ type: 'integer', minimum: 0, maximum: 100 });
  });
  const refused = { entity_id: UUID, gate: 'G2', draft_count: 1 };
  const bulk = { entity_id: UUID, requested: 6, count_posted: 1, count_changed: 1, count_already_posted: 1, count_needs_review: 1, count_not_attempted: 1, count_failed: 1 };
  const LINES = [['posting.gate_failed', refused], ['posting.bulk', bulk]] as const;
  it('POLY-191 D30, D40: the two posting lines arrive whole and share only the entity  [red if: the allowlist drops a field]', () => {
    expect(Object.keys(refused).filter((k) => k in bulk)).toEqual(['entity_id']);
    for (const [event, fields] of LINES) {
      const { log, json } = make();
      log.info(event, fields);
      expect(json()[0]).toMatchObject(fields);
      expect(json()[0]).not.toHaveProperty('dropped');
      expect(validate(json()[0]), JSON.stringify(validate.errors)).toBe(true);
    }
  });
  it('POLY-191: G7, a count past its cap and a key nobody ruled are refused, and bank text beside the fields is dropped', () => {
    const line = { ts: '2026-12-06T12:00:00.000Z', level: 'info', service: 'web', event: 'posting.bulk' };
    expect(validate({ ...line, ...bulk })).toBe(true);
    expect(validate({ ...line, ...refused, draft_count: 200 })).toBe(true);
    const bad: Record<string, unknown>[] = [{ ...refused, gate: 'G7' }, { ...refused, draft_count: 0 }, { ...refused, draft_count: 201 }, { ...bulk, requested: 0 }, { ...bulk, requested: 101 },
      ...COUNTS.flatMap((k) => [{ ...bulk, [k]: 101 }, { ...bulk, [k]: -1 }, { ...bulk, [k]: '1' }]), { ...refused, payee: 'x' }, { ...bulk, count_other: 1 }];
    for (const fields of bad) expect(validate({ ...line, ...fields }), JSON.stringify(fields)).toBe(false);
    for (const [event, fields] of LINES) {
      const m = make();
      m.log.info(event, { ...fields, payee: 'CANARY', memo: 'CANARY', amount: '84.20', account: 'CANARY', message: 'CANARY', gate: 'G7' });
      expect(m.out()).not.toContain('CANARY');
      expect(m.out()).not.toContain('84.20');
      expect(m.out()).not.toContain('G7');
      expect(m.json()[0].dropped).toBe(6);
    }
  });
  const BUSY = ['queue_full', 'deadline', 'per_address', 'peak_waiting'] as const;
  it('POLY-170 A1: the four auth.busy fields are integers from 0 to 1000000, never a string  [red if: a count field is free text or unbounded]', () => {
    for (const k of BUSY) expect(schema().properties[k], k).toEqual({ type: 'integer', minimum: 0, maximum: 1000000 });
  });
  it('POLY-170 H22: an auth.busy line carries all four counts and nothing is dropped  [red if: the allowlist drops the counts, so the line says only that something was busy]', () => {
    const { log, json } = make();
    const fields = { queue_full: 3, deadline: 4, per_address: 1, peak_waiting: 4 };
    log.warn('auth.busy', fields);
    const o = json()[0];
    expect(o).toMatchObject(fields);
    expect(o).not.toHaveProperty('dropped');
    expect(validate(o), JSON.stringify(validate.errors)).toBe(true);
    for (const k of BUSY) for (const bad of ['192.0.2.1', -1, 1.5, 1000001]) expect(validate({ ...o, [k]: bad }), `${k}=${bad}`).toBe(false);
  });
  it('err is { type, code? } only', () => {
    const e = schema().properties.err;
    expect(e.additionalProperties).toBe(false);
    expect(Object.keys(e.properties).sort()).toEqual(['code', 'type']);
  });
  it('the validator has teeth: it rejects an extra key, a bad level, a bad event, a bad service, a missing ts', () => {
    const ok = { ts: '2026-11-10T12:00:00.000Z', level: 'info', service: 'web', event: 'a.b' };
    expect(validate(ok)).toBe(true);
    for (const bad of [{ ...ok, msg: 'hi' }, { ...ok, level: 'trace' }, { ...ok, event: 'Free text here' }, { ...ok, event: 'nodot' }, { ...ok, service: 'api' }, { ...ok, ts: undefined }, { ...ok, user_id: 'not-a-uuid' }, { ...ok, var: 'lower' }, { ...ok, status: 'x' }, { ...ok, outcome: 'maybe' }, { ...ok, latency_ms: -1 }]) {
      expect(validate(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('emitted lines', () => {
  it('one JSON object per call, newline-terminated, and every line validates against the schema', () => {
    const { log, lines } = make();
    log.info('http.request', { req_id: UUID, route: '/api/v1/health', method: 'GET', status: 200, outcome: 'ok', latency_ms: 3.5 });
    log.warn('config.refused', { var: 'AUTH_SECRET_FILE', fault: 'empty' });
    log.error('job.failed', { job: 'prices', run_id: UUID, count: 2, err: new Error('boom') });
    log.debug('a.b'); log.fatal('db.unreachable', { outcome: 'error' });
    expect(lines).toHaveLength(5);
    for (const l of lines) {
      const o = JSON.parse(l);
      expect(validate(o), JSON.stringify(validate.errors)).toBe(true);
    }
  });
  it('level is the label (not pino\'s number); service and ts are set; no pid, hostname or msg', () => {
    const { log, json } = make('worker');
    log.info('a.b');
    const o = json()[0];
    expect(o.level).toBe('info');
    expect(o.service).toBe('worker');
    expect(o.ts).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    for (const k of ['pid', 'hostname', 'msg', 'time', 'v']) expect(o).not.toHaveProperty(k);
  });
  it('declared fields pass through unchanged', () => {
    const { log, json } = make();
    log.info('http.request', { req_id: UUID, user_id: UUID, entity_id: UUID, run_id: UUID, route: '/api/v1/accounts/[id]', status: 404 });
    expect(json()[0]).toMatchObject({ req_id: UUID, user_id: UUID, entity_id: UUID, run_id: UUID, route: '/api/v1/accounts/[id]', status: 404 });
  });
  it('an event that does not match the code-constant pattern is not emitted as free text', () => {
    const { log, lines } = make();
    try { log.info('Free text with spaces and ' + CANARIES.memo); } catch { /* throwing is acceptable */ }
    for (const l of lines) expect(validate(JSON.parse(l)), l).toBe(true);
    assertNoCanary(lines.join('\n'));
  });
});

describe('C-33 allowlist: nothing undeclared reaches output', () => {
  it('an undeclared top-level key is dropped, and `dropped` counts it without naming the key', () => {
    const { log, json, out } = make();
    log.info('a.b', { access_token: CANARIES.token, password: 'x', whatever_field_name: CANARIES.memo });
    const o = json()[0];
    expect(o).not.toHaveProperty('access_token');
    expect(o).not.toHaveProperty('whatever_field_name');
    expect(o.dropped).toBe(3);
    expect(out()).not.toMatch(/access_token|whatever_field_name|password/);
    assertNoCanary(out());
  });
  it('no `dropped` field when nothing was dropped', () => {
    const { log, json } = make();
    log.info('a.b', { status: 200 });
    expect(json()[0]).not.toHaveProperty('dropped');
  });
  const planted: [string, Record<string, unknown>][] = [
    ['a token in an undeclared key', { token: CANARIES.token }],
    ['a bearer authorization header-shaped object', { headers: { authorization: CANARIES.bearer, cookie: CANARIES.token } }],
    ['a nested object', { a: { b: { c: CANARIES.accountNumber } } }],
    ['a raw provider payload (array of records)', { payload: [{ account: CANARIES.accountNumber, memo: CANARIES.memo }] }],
    ['a URL carrying credentials', { url: CANARIES.url }],
    ['a secret-file value under a secret-shaped name', { secret: CANARIES.secretFile, apiKey: CANARIES.secretFile, password: CANARIES.secretFile }],
    ['a Buffer and a Map', { b: Buffer.from(CANARIES.token), m: new Map([['k', CANARIES.token]]) }],
    ['a circular object', (() => { const o: any = { x: CANARIES.token }; o.self = o; return { o }; })()],
    ['a declared key holding an object (status: {…})', { status: { raw: CANARIES.token } }],
  ];
  for (const [name, fields] of planted) {
    it(`${name} never reaches output`, () => {
      const { log, out, lines } = make();
      try { log.error('a.b', fields); } catch { /* an exception is acceptable; a leak is not */ }
      assertNoCanary(out(), 'log output');
      for (const l of lines) expect(validate(JSON.parse(l)), l).toBe(true);
    });
  }
  it('a declared string field holding a canary is the caller\'s bug, but `route` must never be a raw path with a query', () => {
    const { log, out } = make();
    log.info('http.request', { route: `/api/v1/x?access_token=${CANARIES.token}` });
    assertNoCanary(out(), 'route with query');
  });
});

describe('err serialisation (a pg error message can quote a bound value)', () => {
  it('carries { type, code } only: never message, stack or cause', () => {
    const { log, json, out } = make();
    const e: any = new Error(`duplicate key value (${CANARIES.accountNumber}) ${CANARIES.memo}`, { cause: new Error(CANARIES.token) });
    e.code = '23505'; e.detail = CANARIES.memo; e.where = CANARIES.url;
    log.error('db.query_failed', { err: e });
    expect(json()[0].err).toEqual({ type: 'Error', code: '23505' });
    assertNoCanary(out());
    expect(out()).not.toMatch(/stack|at .*\(.*:\d+:\d+\)/);
  });
  it('a thrown non-Error (a string) does not leak', () => {
    const { log, out } = make();
    log.error('a.b', { err: CANARIES.token });
    assertNoCanary(out());
  });
  it('a custom error class reports its name', () => {
    class SchemaBehindError extends Error { constructor() { super('x'); this.name = 'SchemaBehindError'; } }
    const { log, json } = make();
    log.error('db.schema_behind', { err: new SchemaBehindError() });
    expect(json()[0].err.type).toBe('SchemaBehindError');
  });
});

describe('pino redact is a live backstop behind the allowlist', () => {
  it('the logger source configures redact for password, secret, token, authorization, cookie, headers (C-33 names both layers)', () => {
    const src = readFileSync(join(HERE, 'log.ts'), 'utf8');
    for (const k of ['password', 'secret', 'token', 'authorization', 'cookie', 'headers']) expect(src, k).toMatch(new RegExp(k));
    expect(src).toMatch(/redact/);
    expect(src).toMatch(/formatters/);
  });
});

// POLY-64 item 7 amendment (security-review.md @ 3dd4959d, "the logger takes a SQLSTATE from cause"): a wrapped database error keeps its SQLSTATE.
// Rule under test: only when the Error's own `code` is undefined, follow `cause` (instanceof Error only) up to 3 steps and lift the first code that is five
// upper-case characters; every step reads `cause` and `code` inside one try. Nothing else of any cause is logged.
describe('err serialisation: a SQLSTATE is lifted from cause (POLY-64 item 7)', () => {
  const withCode = (message: string, code: string, cause?: unknown): Error => Object.assign(new Error(message, cause === undefined ? undefined : { cause }), { code });
  const chain = (depth: number, code = '42501'): Error => {
    let e: Error = withCode(`canary ${CANARIES.memo} at the bottom`, code);
    for (let i = 1; i < depth; i++) e = new Error(`link ${i}`, { cause: e });
    return e;
  };
  it('an Error with no own code, whose cause carries 42501, logs exactly { type, code }, no canary, no dropped [red if: the cause is not read, or its message is logged]', () => {
    const { log, json, out } = make();
    const wrapper = new Error(`failed ${CANARIES.accountNumber}`, { cause: withCode(`permission denied ${CANARIES.token}`, '42501') });
    expect((wrapper as any).code, 'the wrapper has no code of its own').toBeUndefined();
    log.error('web.error', { err: wrapper });
    expect(json()[0].err).toEqual({ type: 'Error', code: '42501' });
    expect(json()[0]).not.toHaveProperty('dropped');
    assertNoCanary(out(), 'a lifted SQLSTATE');
  });
  it('the depth: a code 3 causes down is lifted, one 4 down is not [red if: the walk is unbounded or shorter]', () => {
    const three = make();
    three.log.error('web.error', { err: chain(4) }); // wrapper -> cause -> cause -> cause (3 steps down)
    expect(three.json()[0].err).toEqual({ type: 'Error', code: '42501' });
    const four = make();
    four.log.error('web.error', { err: chain(5) }); // 4 steps down
    expect(four.json()[0].err).toEqual({ type: 'Error' });
  });
  it('a cause with an ECONNREFUSED-style code is not lifted (the pattern is five upper-case characters) [red if: any code is lifted]', () => {
    const { log, json } = make();
    log.error('web.error', { err: new Error('x', { cause: withCode('connect', 'ECONNREFUSED') }) });
    expect(json()[0].err).toEqual({ type: 'Error' });
  });
  it('a plain-object cause { code: 42501 } is not followed (A: instanceof Error only) [red if: any object is followed]', () => {
    const { log, json } = make();
    log.error('web.error', { err: new Error('x', { cause: { code: '42501' } }) });
    expect(json()[0].err).toEqual({ type: 'Error' });
  });
  it('an own code that is rejected is not replaced by the cause (B): { type } with dropped 1 [red if: the cause fills in after a rejected own code]', () => {
    const { log, json, out } = make();
    log.error('web.error', { err: withCode('x', `bad ${CANARIES.token}`, withCode('inner', '42501')) });
    expect(json()[0].err).toEqual({ type: 'Error' });
    expect(json()[0].dropped).toBe(1);
    assertNoCanary(out(), 'a rejected own code');
  });
  it('a cycle (e.cause = e) ends with { type } and does not hang [red if: the walk has no step cap]', () => {
    const { log, json } = make();
    const e = new Error('loop');
    (e as any).cause = e;
    log.error('web.error', { err: e });
    expect(json()[0].err).toEqual({ type: 'Error' });
  });
  it('a throwing cause getter, and a throwing code getter on the cause, each give { type } and never throw [red if: the walk is outside the try]', () => {
    const a = new Error('x');
    Object.defineProperty(a, 'cause', { get() { throw new Error('boom'); } });
    const b = new Error('x', { cause: new Error('inner') });
    Object.defineProperty(b.cause as Error, 'code', { get() { throw new Error('boom'); } });
    for (const err of [a, b]) {
      const { log, json } = make();
      expect(() => log.error('web.error', { err })).not.toThrow();
      expect(json()[0].err).toEqual({ type: 'Error' });
    }
  });
  it('a positive control: the same wrapper with a code on the cause is lifted, so the negatives above are not a logger that lifts nothing [red if: the lift is never done]', () => {
    const { log, json } = make();
    log.error('web.error', { err: new Error('x', { cause: withCode('inner', '23505') }) });
    expect(json()[0].err).toEqual({ type: 'Error', code: '23505' });
  });
});

// security-review.md @ 78d2b95e: connection_id joins the closed schema (uuid pattern, maxLength 36, as entity_id), for the worker's import_poll.target line.
describe('connection_id (POLY-64 K11)', () => {
  const LOWER = '3f2b8c1e-9d4a-4e6b-8a57-0c1d2e3f4a5b';
  it('a lower-case uuid is kept (positive control for the drops below) [red if: the field is not in the schema]', () => {
    const { log, json } = make('worker');
    log.error('import_poll.target', { job: 'import_poll', entity_id: LOWER, connection_id: LOWER });
    expect(json()[0].connection_id).toBe(LOWER);
    expect(json()[0]).not.toHaveProperty('dropped');
  });
  it.each([['a canary token', CANARIES.token], ['an upper-case uuid', LOWER.toUpperCase()], ['a uuid with a suffix', `${LOWER}x`]])('%s is dropped and counted, and a canary never reaches the line [red if: the pattern or maxLength is missing]', (_n, value) => {
    const { log, json, out } = make('worker');
    log.error('import_poll.target', { job: 'import_poll', entity_id: LOWER, connection_id: value });
    expect(json()[0]).not.toHaveProperty('connection_id');
    expect(json()[0].dropped).toBe(1);
    assertNoCanary(out(), 'connection_id');
  });
});
