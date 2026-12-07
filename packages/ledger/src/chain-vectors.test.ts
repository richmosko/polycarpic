// POLY-109 H14, H15, H18 (architect-ruling.md §3, addendum 3(b)): the golden vectors against the test-only reference encoder.
// vectors.json was computed by a second encoder (Python, written from ruling §3) before any SQL existed, so it copies no build output. The
// database half (the chain trigger and the verifier over these same rows) is tests/db/ledger-chain-text.test.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHAIN_DIR, canonical, field, fields, link, seed, sha256, type Row } from '../../../tests/db/helpers/chain-encoder.ts';

type Vector = { name: string; entry: Row; lines: Row[]; prev_hash: string; canonical: string; entry_hash: string };
const FILE = JSON.parse(readFileSync(join(CHAIN_DIR, 'vectors.json'), 'utf8')) as { alg_version: number; seeds: { entity_id: string; seed: string }[]; pairs: [string, string][]; vectors: Vector[] };
const named = (name: string): Vector => {
  const v = FILE.vectors.find((x) => x.name === name);
  if (!v) throw new Error(`no vector "${name}"`);
  return v;
};

describe('fields-v1.json is the ruled field list', () => {
  it('E2 to E12 and L1 to L10 in order, with created_txid the one exclusion  [red if: a column is moved, added or dropped from the encoding]', () => {
    expect(fields()).toEqual({
      journal_entry: {
        encoded: ['entity_id', 'journal_number', 'id', 'posting_date', 'description', 'actor_kind', 'actor_id', 'reverses_entry_id', 'replaces_entry_id', 'source_ref', 'created_at'],
        excluded: { created_txid: 'internal transaction id; not a fact of the entry' },
      },
      journal_line: { encoded: ['line_no', 'id', 'entry_id', 'entity_id', 'account_id', 'currency', 'native_amount', 'base_amount', 'fx_rate', 'memo'], excluded: {} },
    });
  });
});

describe('the field form', () => {
  it('a 4-byte big-endian length then UTF-8 bytes; NULL is ff ff ff ff; empty is length 0', () => {
    expect(field(null).toString('hex')).toBe('ffffffff');
    expect(field('').toString('hex')).toBe('00000000');
    expect(field('é').toString('hex')).toBe('00000002c3a9');
  });
});

describe('every golden vector', () => {
  for (const v of FILE.vectors) {
    it(`${v.name}: the canonical bytes and the link hash`, () => {
      expect(canonical(v.entry, v.lines).toString('hex')).toBe(v.canonical);
      expect(link(Buffer.from(v.prev_hash, 'hex'), v.entry, v.lines).toString('hex')).toBe(v.entry_hash);
    });
  }
  it('the seeds', () => {
    expect(FILE.seeds.length).toBeGreaterThanOrEqual(3);
    for (const s of FILE.seeds) expect(seed(s.entity_id).toString('hex'), s.entity_id).toBe(s.seed);
  });
  it('number 1 links from the seed; numbers 2 and 3 of the same entity link from the link before', () => {
    const one = named('plain two-line entry');
    const two = named('reversal of the plain entry');
    const three = named('replacement with a source reference');
    for (const v of FILE.vectors.filter((x) => x.entry.journal_number === '1')) expect(v.prev_hash, v.name).toBe(seed(v.entry.entity_id!).toString('hex'));
    expect([two.prev_hash, two.entry.reverses_entry_id]).toEqual([one.entry_hash, one.entry.id]);
    expect([three.prev_hash, three.entry.replaces_entry_id]).toEqual([two.entry_hash, one.entry.id]);
  });
  // Each pair differs in one fact only; with the ids made equal the bytes must still differ (a delimiter encoding would collide two of them).
  it('the collision pairs encode differently with their ids made equal', () => {
    expect(FILE.pairs.length).toBeGreaterThanOrEqual(4);
    for (const [a, b] of FILE.pairs) {
      const x = named(a);
      const y = named(b);
      const ids = (r: Row, from: Row) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, ['id', 'entity_id', 'entry_id', 'account_id'].includes(k) ? from[k]! : v]));
      const bytes = canonical(ids(y.entry, x.entry), y.lines.map((l, i) => ids(l, x.lines[i]!)));
      expect(bytes.toString('hex'), `${a} / ${b}`).not.toBe(x.canonical);
    }
  });
});

// One vector assembled by hand, field by field, from the ruling's table (E1 to E13, then L1 to L10 per line).
describe('the plain vector written out by hand', () => {
  const t = (lengthHex: string, text: string) => lengthHex + Buffer.from(text, 'utf8').toString('hex');
  const NULL = 'ffffffff';
  const ENTITY = '00000000-0000-4000-8100-000001000000';
  const ENTRY = '00000000-0000-4000-8200-000001000000';
  const U = '00000024'; // 36 bytes
  const line = (no: string, i: string, amount: string, len: string) => [
    t('00000001', no), t(U, `00000000-0000-4000-8300-00000100000${i}`), t(U, ENTRY), t(U, ENTITY), t(U, `00000000-0000-4000-8400-00000100000${i}`),
    t('00000003', 'USD'), t(len, amount), t(len, amount), NULL, NULL,
  ];
  const BYTES = [
    t('00000001', '1'), t(U, ENTITY), t('00000001', '1'), t(U, ENTRY), t('0000000a', '2026-12-06'), t('00000009', 'Groceries'), t('00000004', 'user'),
    t(U, '00000000-0000-4000-8000-0000000000a1'), NULL, NULL, NULL, t('0000001b', '2026-12-06T10:11:12.000001Z'), t('00000001', '2'),
    ...line('1', '1', '12.3400', '00000007'), ...line('2', '2', '-12.3400', '00000008'),
  ].join('');
  it('equals the vector, and its hash is sha256(seed ‖ bytes)', () => {
    const v = named('plain two-line entry');
    expect(BYTES).toBe(v.canonical);
    const s = sha256(Buffer.from('polycarpic.ledger.chain.seed.v1'), Buffer.from(ENTITY.replaceAll('-', ''), 'hex'));
    expect(sha256(s, Buffer.from(BYTES, 'hex')).toString('hex')).toBe(v.entry_hash);
  });
});
