// POLY-196 (ruling.md @ 954a64fd §5 writer.ts, §1 C7/Q3/Q5): validateRows is pure; every row of an answer is checked, the refused ones
// counted, and the first named by index and field, never by value. Each refusal asserts its code AND its field, beside a passing neighbour, so
// deleting one check turns its own case red. Addendum 1: a repeated providerTxnId in one answer is row_duplicate. Addendum 2 / seceng SC8:
// no cut, code points, NFC expansion, depth walk bounded, the widened CONTROLS class. Titles end [red if: <wrong build>].
// Seam @ 6bb8dc495: `first.field` names a missing key or a wrong-typed field, and is null for an unknown key (its name is hostile text, never
// reported) and for a row that is not an object; payload depth: the payload object is 1 and every value one deeper (a leaf counts);
// CleanRow carries no providerAccountRef (it equals the ask).
import { describe, expect, it } from 'vitest';
import { validateRows, type RowAsk } from './writer.ts';

const ASK: RowAsk = { accountRef: 'acct-1', range: { from: '2026-01-01', to: '2026-01-31' } };
const OPEN: RowAsk = { accountRef: 'acct-1', range: null };
const row = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  providerAccountRef: 'acct-1', postedDate: '2026-01-15', amount: '-12.34', currency: 'USD', payee: 'Corner Cafe', memo: '',
  providerTxnId: null, providerCategory: 'FOOD', payload: { source: 'qa' }, ...over,
});
const ok = (rows: unknown[], ask: RowAsk = ASK) => {
  const r = validateRows(rows, ask);
  if (!r.ok) throw new Error(`expected ok, got ${r.code} at ${r.first.index}/${r.first.field}`);
  return r.rows;
};
const refused = (rows: unknown[], ask: RowAsk = ASK) => {
  const r = validateRows(rows, ask);
  if (r.ok) throw new Error('expected a refusal, got ok');
  return r;
};
/** One bad row, alone: its code and field. */
const one = (bad: unknown, ask: RowAsk = ASK) => { const r = refused([bad], ask); return [r.code, r.first.field]; };
const s = (n: number, ch = 'a') => ch.repeat(n);
/** A payload whose deepest value sits at `depth` (the payload object is 1). */
const nest = (depth: number): Record<string, unknown> => { let o: Record<string, unknown> = { leaf: 1 }; for (let i = 2; i < depth; i++) o = { n: o }; return o; };

describe('a well-formed answer', () => {
  it('passes, with every field kept [red if: a field is dropped or renamed on the way to CleanRow]', () => {
    const [c] = ok([row({ providerTxnId: 'tx-1', memo: 'note' })]);
    expect(c).toMatchObject({ postedDate: '2026-01-15', amount: '-12.34', currency: 'USD', payee: 'Corner Cafe', memo: 'note', providerTxnId: 'tx-1', providerCategory: 'FOOD', payload: { source: 'qa' } });
  });
  it('an empty answer is no rows', () => expect(ok([])).toEqual([]));
  it('providerCategory may be absent', () => { const r = row(); delete r.providerCategory; expect(ok([r])).toHaveLength(1); });
  it('distinct providerTxnIds pass', () => expect(ok([row({ providerTxnId: 'a' }), row({ providerTxnId: 'b' })])).toHaveLength(2));
  it('identical twin rows with no txn id both pass (the ordinal tells them apart later) [red if: twins are merged or refused]', () => {
    expect(ok([row(), row()])).toHaveLength(2);
  });
  it('is pure: a frozen input is not mutated, and the output rows are new objects [red if: the writer cleans in place]', () => {
    const r = Object.freeze(row({ payee: 'A\u202EB' }));
    const [c] = ok([r]);
    expect(r.payee).toBe('A\u202EB');
    expect(c).not.toBe(r);
  });
});

describe('row_shape: not a plain object, a missing or unknown key, a wrong type', () => {
  for (const [name, v] of [['null', null], ['an array', []], ['a number', 1], ['a string', 'row'], ['a Date', new Date(0)]] as const) {
    it(`a row that is ${name} [red if: it is admitted or throws]`, () => expect(refused([v]).code).toBe('row_shape'));
  }
  it('a missing key names the key [red if: a missing payee passes]', () => { const r = row(); delete r.payee; expect(one(r)).toEqual(['row_shape', 'payee']); });
  it('an unknown key is row_shape with no field: a row cannot carry an entity, and the key\'s text is never reported [red if: unknown keys are ignored, or the hostile key name is echoed]', () => expect(one(row({ entityId: '00000000-0000-4000-8000-000000000001' }))).toEqual(['row_shape', null]));
  it('a JSON `__proto__` key is an unknown key, and no prototype is touched [red if: CleanRow is built by spread or Object.assign]', () => {
    const parsed = JSON.parse(JSON.stringify(row()).replace('{', '{"__proto__":{"polluted":true},'));
    expect(one(parsed)).toEqual(['row_shape', null]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it('a `__proto__` key inside the payload stays a plain own key and no prototype is touched [red if: the payload is copied by assignment]', () => {
    const payload = JSON.parse('{"__proto__":{"polluted":true},"a":1}');
    const [c] = ok([row({ payload })]);
    expect(Object.getPrototypeOf(c!.payload)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  const TYPES: [string, unknown][] = [['amount', 12.5], ['postedDate', 1736899200000], ['providerTxnId', 123], ['payee', { a: 1 }], ['memo', null], ['currency', ['USD']], ['providerCategory', 7], ['providerAccountRef', null]];
  for (const [field, v] of TYPES) {
    it(`${field} of the wrong type [red if: it is coerced]`, () => expect(one(row({ [field]: v }))).toEqual(['row_shape', field]));
  }
});

describe('row_duplicate (Addendum 1)', () => {
  it('a providerTxnId repeated in one answer is row_duplicate, the repeat named [red if: the repeat passes to ON CONFLICT and is counted]', () => {
    const r = refused([row({ providerTxnId: 'same' }), row({ providerTxnId: 'other' }), row({ providerTxnId: 'same', amount: '-1.00' })]);
    expect(r.code).toBe('row_duplicate');
    expect(r.first).toEqual({ index: 2, field: 'providerTxnId' });
    expect(r.refused).toBe(1);
  });
  it('a third copy counts again: two refused [red if: only the first repeat is counted]', () => {
    expect(refused([row({ providerTxnId: 'x' }), row({ providerTxnId: 'x' }), row({ providerTxnId: 'x' })]).refused).toBe(2);
  });
  it('null ids never collide (structural rows are told apart by the ordinal later) [red if: null is treated as an id]', () => {
    expect(ok([row({ providerTxnId: null }), row({ providerTxnId: null })])).toHaveLength(2);
  });
  it('ids are compared exactly: case and whitespace differ [red if: ids are normalised before the comparison]', () => {
    expect(ok([row({ providerTxnId: 'Ab' }), row({ providerTxnId: 'ab' }), row({ providerTxnId: 'ab ' })])).toHaveLength(3);
  });
});

describe('row_account', () => {
  it('a row naming another account is refused, not filed under the asked one [red if: the writer trusts the loop\'s account, as ingest.ts:76 does today]', () => {
    expect(one(row({ providerAccountRef: 'acct-2' }))).toEqual(['row_account', 'providerAccountRef']);
  });
  it('case and whitespace are not ignored', () => {
    expect(one(row({ providerAccountRef: 'ACCT-1' }))[0]).toBe('row_account');
    expect(one(row({ providerAccountRef: 'acct-1 ' }))[0]).toBe('row_account');
  });
});

describe('postedDate: row_field and row_range', () => {
  for (const d of ['2026-02-30', '2026-1-15', '2026-01-15T00:00:00Z', 'infinity', '+275760-01-01', '2026-13-01', '']) {
    it(`"${d}" is row_field [red if: it is admitted or reaches the database]`, () => expect(one(row({ postedDate: d }), OPEN)).toEqual(['row_field', 'postedDate']));
  }
  it('the range is inclusive at both ends [red if: an edge day is refused]', () => expect(ok([row({ postedDate: '2026-01-01' }), row({ postedDate: '2026-01-31' })])).toHaveLength(2));
  it('a day outside the asked range is row_range [red if: a row outside the range is written]', () => {
    expect(one(row({ postedDate: '2025-12-31' }))).toEqual(['row_range', 'postedDate']);
    expect(one(row({ postedDate: '2026-02-01' }))).toEqual(['row_range', 'postedDate']);
  });
  it('with no range (a file), 1900-01-01 and 2199-12-31 pass, the days beyond are row_field [red if: the year bound moves or turns exclusive]', () => {
    expect(ok([row({ postedDate: '1900-01-01' }), row({ postedDate: '2199-12-31' })], OPEN)).toHaveLength(2);
    expect(one(row({ postedDate: '1899-12-31' }), OPEN)).toEqual(['row_field', 'postedDate']);
    expect(one(row({ postedDate: '2200-01-01' }), OPEN)).toEqual(['row_field', 'postedDate']);
  });
  it('a leap day passes in a leap year only', () => {
    expect(ok([row({ postedDate: '2024-02-29' })], OPEN)).toHaveLength(1);
    expect(one(row({ postedDate: '2025-02-29' }), OPEN)).toEqual(['row_field', 'postedDate']);
  });
});

describe('amount and currency', () => {
  for (const a of ['+1.00', '-0', '0', '1234567890123456', '1234567890123456.1234', '-0.0001']) {
    it(`amount "${a}" passes`, () => expect(ok([row({ amount: a })])).toHaveLength(1));
  }
  for (const a of ['1e400', 'NaN', 'Infinity', '-Infinity', ' 1.00', '1.00 ', '0x10', '1.23456', '12345678901234567', '1,000.00', '.5', '5.', '', '--1', '١٢']) {
    it(`amount "${a}" is row_field, never a database error [red if: the regex is loosened]`, () => expect(one(row({ amount: a }))).toEqual(['row_field', 'amount']));
  }
  for (const c of ['usd', 'USDX', 'US', '', 'U$D']) {
    it(`currency "${c}" is row_field`, () => expect(one(row({ currency: c }))).toEqual(['row_field', 'currency']));
  }
});

describe('payee and memo: cleaned, then refused over length, never cut (C7)', () => {
  it('control and bidi characters are removed and the text is NFC [red if: payee goes in raw, as ingest.ts:96 does today]', () => {
    const [c] = ok([row({ payee: 'A\u202EB\u2066C\u0000D\u0007E', memo: 'line1\r\nline2\u200F' })]);
    expect(c!.payee).toBe('ABCDE');
    expect(c!.memo).toBe('line1line2');
    const [n] = ok([row({ payee: 'Café' })]);
    expect(n!.payee).toBe('Café');
  });
  it('200 payee code points pass, counted as code points not UTF-16 units [red if: the cap counts .length, refusing 200 emoji]', () => {
    expect(ok([row({ payee: s(200, '\u{1F600}') })])[0]!.payee).toBe(s(200, '\u{1F600}'));
  });
  it('201 payee code points are row_field, not cut to 200 [red if: the writer cuts, changing the row\'s identity]', () => expect(one(row({ payee: s(201) }))).toEqual(['row_field', 'payee']));
  it('length is measured after cleaning: 200 letters plus controls pass [red if: the cap is applied before cleaning]', () => {
    expect(ok([row({ payee: s(200) + '\u202E\u0000\u0007' })])[0]!.payee).toBe(s(200));
  });
  it('201 astral code points are row_field (counted as 201, not 402 UTF-16 units, and not let through) [red if: the cap counts .length or cuts]', () => {
    expect(one(row({ payee: s(201, '\u{1F600}') }))).toEqual(['row_field', 'payee']);
  });
  it('an NFC expansion past the cap is refused: 101 U+0958 become 202 code points [red if: length is measured before NFC]', () => {
    expect('\u0958'.normalize('NFC')).toHaveLength(2);
    expect(one(row({ payee: s(101, '\u0958') }))).toEqual(['row_field', 'payee']);
    expect(ok([row({ payee: s(100, '\u0958') })])).toHaveLength(1);
  });
  for (const [name, ch] of [['U+2028', '\u2028'], ['U+2029', '\u2029'], ['U+200B', '\u200B'], ['U+200C', '\u200C'], ['U+200D', '\u200D'], ['U+2060', '\u2060'], ['U+FEFF', '\uFEFF'], ['U+E0001', '\u{E0001}'], ['U+E0041', '\u{E0041}'], ['U+E007F', '\u{E007F}']] as const) {
    it(`${name} is removed from payee and memo (Addendum 2: the widened CONTROLS class) [red if: that range is dropped from the class]`, () => {
      const [c] = ok([row({ payee: `A${ch}B`, memo: `m${ch}` })]);
      expect([c!.payee, c!.memo]).toEqual(['AB', 'm']);
    });
  }
  it('U+E0080, just past the tag block, is kept [red if: the class is widened past the ruling]', () => {
    expect(ok([row({ payee: 'A\u{E0080}B' })])[0]!.payee).toBe('A\u{E0080}B');
  });
  it('a payee empty after cleaning is kept as "" (Addendum 1 b) [red if: it is refused or stored NULL]', () => {
    expect(ok([row({ payee: '\u202E\u0000' })])[0]!.payee).toBe('');
  });
  it('500 memo code points pass, 501 are row_field', () => {
    expect(ok([row({ memo: s(500) })])).toHaveLength(1);
    expect(one(row({ memo: s(501) }))).toEqual(['row_field', 'memo']);
  });
  it('a lone surrogate in payee is row_field (Postgres would refuse the bytes) [red if: it reaches the database]', () => expect(one(row({ payee: 'a\uD800b' }))).toEqual(['row_field', 'payee']));
  it('a lone surrogate in memo is row_field', () => expect(one(row({ memo: '\uDC00' }))).toEqual(['row_field', 'memo']));
});

describe('providerTxnId', () => {
  it('null and 200 characters pass', () => expect(ok([row({ providerTxnId: null }), row({ providerTxnId: s(200) })])).toHaveLength(2));
  for (const [name, v] of [['empty', ''], ['201 characters', s(201)], ['a control character', 'tx\u0001'], ['NUL', 'tx\u0000'], ['a lone surrogate', 'tx\uD800']] as const) {
    it(`${name} is row_field [red if: that check is removed]`, () => expect(one(row({ providerTxnId: v }))).toEqual(['row_field', 'providerTxnId']));
  }
});

describe('payload (Q5)', () => {
  const sized = (bytes: number) => {
    const base = JSON.stringify({ p: '' });
    return { p: s(bytes - Buffer.byteLength(base)) };
  };
  it('a payload of exactly 32,768 serialized UTF-8 bytes passes, 32,769 is row_field [red if: the cap moves or counts characters]', () => {
    expect(Buffer.byteLength(JSON.stringify(sized(32_768)))).toBe(32_768);
    expect(ok([row({ payload: sized(32_768) })])).toHaveLength(1);
    expect(one(row({ payload: sized(32_769) }))).toEqual(['row_field', 'payload']);
  });
  it('the byte cap counts UTF-8 bytes: 16,384 two-byte characters is over [red if: the cap counts UTF-16 units]', () => {
    const p = { p: s(16_381, 'é') }; // 32,762 + 8 bytes of JSON: 32,770
    expect(Buffer.byteLength(JSON.stringify(p))).toBeGreaterThan(32_768);
    expect(one(row({ payload: p }))).toEqual(['row_field', 'payload']);
  });
  it('depth 32 passes, depth 33 is row_field [red if: the depth check is removed or off by one]', () => {
    expect(ok([row({ payload: nest(32) })])).toHaveLength(1);
    expect(one(row({ payload: nest(33) }))).toEqual(['row_field', 'payload']);
  });
  it('a payload 10,000 deep is row_field, not a RangeError (the walk stops at 33) [red if: an unbounded recursive walk]', () => {
    let deep: Record<string, unknown> = {}; for (let i = 0; i < 10_000; i++) deep = { n: deep };
    expect(one(row({ payload: deep }))).toEqual(['row_field', 'payload']);
  });
  it('arrays count toward depth', () => {
    let a: unknown = 1; for (let i = 1; i < 33; i++) a = [a];
    expect(one(row({ payload: { a } }))).toEqual(['row_field', 'payload']);
  });
  for (const [name, v] of [['an array', [1]], ['null', null], ['a string', 'x'], ['a number', 3]] as const) {
    it(`a payload that is ${name} is row_field`, () => expect(one(row({ payload: v }))).toEqual(['row_field', 'payload']));
  }
  it('U+0000 in a payload string or key is row_field (jsonb refuses it) [red if: it reaches the database as 22P05]', () => {
    expect(one(row({ payload: { a: 'x\u0000y' } }))).toEqual(['row_field', 'payload']);
    expect(one(row({ payload: { ['k\u0000']: 1 } }))).toEqual(['row_field', 'payload']);
    expect(one(row({ payload: { deep: [{ v: '\u0000' }] } }))).toEqual(['row_field', 'payload']);
  });
  it('a lone surrogate in a payload key is row_field', () => expect(one(row({ payload: { ['\uD800']: 1 } }))).toEqual(['row_field', 'payload']));
});

describe('counting and the first refused row (§3)', () => {
  it('every row is checked: three bad rows of five are counted, the first named by index and field, never by value [red if: the writer stops at the first bad row]', () => {
    const r = refused([row(), row({ amount: 'x' }), row(), row({ payee: s(201) }), row({ providerAccountRef: 'other' })]);
    expect(r.refused).toBe(3);
    expect(r.first).toEqual({ index: 1, field: 'amount' });
    expect(JSON.stringify(r)).not.toContain('other');
  });
  it('a refusal carries no rows (the batch is refused whole, L4) [red if: the good rows are returned beside a refusal]', () => {
    const r = validateRows([row(), row({ amount: 'x' })], ASK) as Record<string, unknown>;
    expect(r.ok).toBe(false);
    expect(r.rows).toBeUndefined();
  });
  it('the code reported is the first refused row\'s [red if: a later row\'s code wins]', () => {
    expect(refused([row({ postedDate: '2026-03-01' }), row({ providerAccountRef: 'x' })]).code).toBe('row_range');
    expect(refused([row({ providerAccountRef: 'x' }), row({ postedDate: '2026-03-01' })]).code).toBe('row_account');
  });
  it('a refusal never echoes a field value (no payee text in the result) [red if: the message or field carries the value]', () => {
    const secretish = 'PAYEE-TEXT-' + 'q'.repeat(200);
    expect(JSON.stringify(refused([row({ payee: secretish })]))).not.toContain('PAYEE-TEXT');
  });
});
