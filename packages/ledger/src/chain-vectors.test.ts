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
  it('E2 to E12 and L1 to L10 in order; excluded: created_txid and the derived *_search columns (POLY-225 §6 @ 4e5864647)  [red if: a column is moved, added or dropped from the encoding]', () => {
    expect(fields()).toEqual({
      journal_entry: {
        encoded: ['entity_id', 'journal_number', 'id', 'posting_date', 'description', 'actor_kind', 'actor_id', 'reverses_entry_id', 'replaces_entry_id', 'source_ref', 'created_at'],
        excluded: { created_txid: 'internal transaction id; not a fact of the entry', description_search: 'derived: to_tsvector of the encoded description (POLY-225)' },
      },
      journal_line: { encoded: ['line_no', 'id', 'entry_id', 'entity_id', 'account_id', 'currency', 'native_amount', 'base_amount', 'fx_rate', 'memo'], excluded: { memo_search: 'derived: to_tsvector of the encoded memo (POLY-225)' } },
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

// POLY-223 ruling §2.5, A1.1, SC2, SC5: version 2. vectors-v2.json was computed by an independent Python encoder from ENCODING.md before any v2
// SQL existed; the reference encoder's v2 branch is judged against it here, and the database half is tests/db/ledger-chain-v2.test.ts.
type V2 = Vector & { originals: string[] };
const V2FILE = JSON.parse(readFileSync(join(CHAIN_DIR, 'vectors-v2.json'), 'utf8')) as { alg_version: number; seeds: { entity_id: string; seed: string }[]; equal: [string, string][]; vectors: V2[] };
const v2 = (name: string): V2 => {
  const v = V2FILE.vectors.find((x) => x.name === name);
  if (!v) throw new Error(`no v2 vector "${name}"`);
  return v;
};
const fileHash = (name: string) => sha256(readFileSync(join(CHAIN_DIR, name))).toString('hex');

describe('version 2 vectors', () => {
  it('the file is version 2 with the six ruled vectors  [red if: a vector is dropped]', () => {
    expect(V2FILE.alg_version).toBe(2);
    expect(V2FILE.vectors.map((v) => v.name)).toEqual([
      'v2 plain entry, no originals',
      'combine of two, originals inserted out of order',
      'combine of three, originals inserted out of order',
      'combine of three, the same originals inserted sorted',
      'zero-sum combine, bank lines only',
      'mixed chain: a v2 row linking from a v1 row',
    ]);
  });
  for (const v of V2FILE.vectors) {
    it(`${v.name}: the canonical bytes and the link hash`, () => {
      expect(canonical(v.entry, v.lines, '2', v.originals).toString('hex')).toBe(v.canonical);
      expect(link(Buffer.from(v.prev_hash, 'hex'), v.entry, v.lines, '2', v.originals).toString('hex')).toBe(v.entry_hash);
    });
  }
  it('the seeds', () => {
    for (const s of V2FILE.seeds) expect(seed(s.entity_id).toString('hex'), s.entity_id).toBe(s.seed);
  });
  it('the originals block does not depend on insertion order', () => {
    expect(V2FILE.equal.length).toBeGreaterThanOrEqual(1);
    for (const [a, b] of V2FILE.equal) {
      expect(v2(a).originals, 'the pair lists the originals in different orders').not.toEqual(v2(b).originals);
      expect(v2(a).canonical, `${a} / ${b}`).toBe(v2(b).canonical);
    }
  });
  it('numbers 1 to 4 link from the seed and each other; the mixed row links from the v1 file\'s number 3', () => {
    const chain = ['v2 plain entry, no originals', 'combine of two, originals inserted out of order', 'combine of three, originals inserted out of order', 'zero-sum combine, bank lines only'].map(v2);
    expect(chain[0]!.prev_hash).toBe(seed(chain[0]!.entry.entity_id!).toString('hex'));
    for (let i = 1; i < chain.length; i++) expect(chain[i]!.prev_hash, chain[i]!.name).toBe(chain[i - 1]!.entry_hash);
    const mixed = v2('mixed chain: a v2 row linking from a v1 row');
    expect([mixed.entry.entity_id, mixed.entry.journal_number, mixed.prev_hash]).toEqual([named('replacement with a source reference').entry.entity_id, '4', named('replacement with a source reference').entry_hash]);
  });
});

// SC2 plants, read from the bytes: E14 is present (`0`) for an entry that combines nothing, and the originals are in code-unit order.
describe('the v2 originals block, written out', () => {
  const t = (text: string) => field(text).toString('hex');
  it('E1 is 2, and E14 follows E13 as the text 0 on a plain entry  [red if: E14 is omitted for a count of 0]', () => {
    const v = v2('v2 plain entry, no originals');
    expect(v.canonical.startsWith(t('2'))).toBe(true);
    const afterE13 = canonical(v.entry, [], '2').toString('hex');
    expect(afterE13.endsWith(t('0') + t('0')), 'E13 0 lines then E14 0 originals').toBe(true);
    expect(v.canonical).toContain(t('2') + t('0') + t('1')); // E13 2 lines, E14 0, then line 1's line_no
  });
  it('two originals: ...09 before ...0a (0x39 < 0x61)  [red if: the block is in insertion order]', () => {
    const v = v2('combine of two, originals inserted out of order');
    expect(v.originals).toEqual(['00000000-0000-4000-8200-00000200000a', '00000000-0000-4000-8200-000002000009']);
    expect(v.canonical).toContain(t('3') + t('2') + t('00000000-0000-4000-8200-000002000009') + t('00000000-0000-4000-8200-00000200000a') + t('1'));
  });
  it('three originals: 1…, a…, f…  [red if: the writer\'s ORDER BY is removed]', () => {
    const v = v2('combine of three, originals inserted out of order');
    const [c, d, e] = v.originals;
    expect(v.canonical).toContain(t('3') + t(d!) + t(e!) + t(c!));
  });
  it('version 1 takes no originals, and the same entry differs between versions', () => {
    const v = v2('v2 plain entry, no originals');
    expect(() => canonical(v.entry, v.lines, '1', ['00000000-0000-4000-8200-000002000009'])).toThrow(/version 1 encodes no originals/);
    expect(canonical(v.entry, v.lines, '1').toString('hex')).not.toBe(v.canonical);
    expect(() => canonical(v.entry, v.lines, '3')).toThrow(/no alg_version 3/);
  });
});

// SC5, ruling §2.6, §8.3: the frozen version-1 files keep their bytes.
describe('the version-1 files are frozen', () => {
  it('verify-v1.sql, vectors.json and fields-v1.json hash as at the ruling  [red if: any byte of them changes]', () => {
    expect(fileHash('verify-v1.sql')).toBe('d0bb58f1698fb958aba143a4263050b75f527a3669b57d011c74db5c99df660d');
    expect(fileHash('vectors.json')).toBe('33cf386bdec6e0d9cb787e3f9c2b81aa0d9cc4ef899a70089f9a8f0e86880118');
    // POLY-225 §6 @ 4e5864647: the two derived *_search columns listed as excluded; the encoded lists, and so every hash of the chain, are unchanged.
    expect(fileHash('fields-v1.json')).toBe('339ec645e268496bfa250f6268ecc8e7c46a76efbd9a9f955072a2544d385187');
  });
});
