// POLY-107c, U1 (security-review @ 154b1b5e): Postgres orders uuid by bytes, which is lower-case hex order. A caller passing upper or mixed case must
// take the counters in the same order as every other caller, so postEntries sorts on the lower-cased id; a malformed id is refused as bad_id before
// anything is sent. A recording stand-in transaction shows the order of the inserts; the sentinel stand-in shows that nothing was sent.
import { describe, expect, it } from 'vitest';
import { LedgerInputError, postEntries, postEntry, type EntryInput } from './index.ts';

const REACHED = 'reached the database';
const sentinel: any = new Proxy({}, { get() { throw new Error(REACHED); }, has() { return true; } });
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b1';
const UP = 'B0000000-0000-4000-8000-000000000001'; // 'B' sorts before 'a' as a string, after it as lower-case hex
const LOW = 'a0000000-0000-4000-8000-000000000002';
const MIXED = 'Ab000000-0000-4000-8000-000000000003';
const mk = (entityId: string, description = 'd'): EntryInput => ({
  entityId,
  postingDate: '2026-01-15',
  description,
  sourceRef: 'import', // POLY-216 SC8: the marker is required
  lines: [
    { accountId: A, currency: 'USD', nativeAmount: '1.0000', baseAmount: '1.0000' },
    { accountId: B, currency: 'USD', nativeAmount: '-1.0000', baseAmount: '-1.0000' },
  ],
});

/** The text and parameter values of a drizzle sql`` object. */
function flat(q: any, out: { text: string; params: unknown[] } = { text: '', params: [] }) {
  for (const c of q?.queryChunks ?? []) {
    if (Array.isArray(c?.value)) out.text += c.value.join('');
    else if (c?.queryChunks) flat(c, out);
    else if (c && typeof c === 'object' && 'value' in c) out.params.push(c.value);
    else out.params.push(c);
  }
  return out;
}
function recorder() {
  const entities: string[] = [];
  const rec: any = {
    execute: async (q: any) => {
      const { text, params } = flat(q);
      if (/INSERT INTO public\.journal_entry/.test(text)) {
        const entityId = String(params[0]);
        entities.push(entityId);
        return { rows: [{ id: `id-${entities.length}`, entity_id: entityId, journal_number: String(entities.length), posting_date: '2026-01-15', actor_kind: 'user', actor_id: 'u', reverses_entry_id: null, replaces_entry_id: null }] };
      }
      return { rows: [] };
    },
  };
  return { rec, entities };
}
async function outcome(e: EntryInput): Promise<string> {
  try { await postEntry(sentinel, e); return 'posted'; } catch (err: any) {
    if (err instanceof LedgerInputError) return err.code;
    return String(err?.message ?? err).includes(REACHED) ? 'db' : `unexpected: ${err?.message ?? err}`;
  }
}

describe('entity ids: sorted lower-cased, malformed ids refused as bad_id (U1)', () => {
  it('upper, lower and mixed case ids are inserted in lower-case ascending order, and the results come back in input order', async () => {
    const { rec, entities } = recorder();
    const out = await postEntries(rec, [mk(UP), mk(LOW), mk(MIXED)]);
    expect(entities.map((x) => x.toLowerCase())).toEqual([LOW, MIXED.toLowerCase(), UP.toLowerCase()]);
    expect(out.map((o) => o.entityId)).toEqual([UP, LOW, MIXED]);
  });
  it('the same ids in another input order are inserted in the same order', async () => {
    const a = recorder(), b = recorder();
    await postEntries(a.rec, [mk(UP), mk(LOW), mk(MIXED)]);
    await postEntries(b.rec, [mk(MIXED), mk(UP), mk(LOW)]);
    expect(a.entities.map((x) => x.toLowerCase())).toEqual(b.entities.map((x) => x.toLowerCase()));
  });
  it('two entries of one entity keep their input order (a stable sort), and the case of the id does not split them', async () => {
    const { rec, entities } = recorder();
    const out = await postEntries(rec, [mk(LOW.toUpperCase(), 'first'), mk(LOW, 'second')]);
    expect(entities.length).toBe(2);
    expect(out.map((o) => o.journalNumber)).toEqual(['1', '2']);
    expect(entities[0]).toBe(LOW.toUpperCase());
  });
  it("a malformed entityId is refused as bad_id and nothing is sent: 'x', '', a short uuid, a number, a non-hex digit, no hyphens", async () => {
    for (const bad of ['x', '', '00000000-0000-4000-8000', 12345 as any, 'g0000000-0000-4000-8000-000000000001', '00000000000040008000000000000001']) {
      expect(await outcome(mk(bad)), JSON.stringify(bad)).toBe('bad_id');
      await expect(postEntries(sentinel, [mk(bad)]), JSON.stringify(bad)).rejects.toMatchObject({ code: 'bad_id' });
    }
  });
  it('a malformed id anywhere in a batch refuses the whole batch before the first insert', async () => {
    const { rec, entities } = recorder();
    await expect(postEntries(rec, [mk(LOW), mk('x')])).rejects.toMatchObject({ code: 'bad_id' });
    expect(entities).toEqual([]);
  });
  it('a well-formed id, upper or lower case, passes validation', async () => {
    for (const ok of [UP, LOW, MIXED]) expect(await outcome(mk(ok)), ok).toBe('db');
  });
});
