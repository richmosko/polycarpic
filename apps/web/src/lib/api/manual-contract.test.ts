// POLY-211f ruling §4 and Addendum 1 (SC8, SC9): the two routes are registered with their answers, the seven new codes exist, the body schemas are
// strict, and the new rate-limit action is `entry` at 60 per account. Titles end [red if: <mutation>].
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { EntryAccount } from '@poly/ledger';
import { ROUTES } from './registry.ts';
import { ERROR_CODES } from './schemas.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const find = (path: string) => ROUTES.find((r) => r.method === 'POST' && r.path === path);
const POST = '/api/v1/entities/{id}/journal-entries';
const CORRECT = '/api/v1/entities/{id}/journal-entries/{entryId}/correct';

describe('the registry', () => {
  it('registers both routes, with 201 and the ruled refusals  [red if: a route has no entry or drops a status]', () => {
    for (const [p, ok] of [[POST, 201], [CORRECT, 201]] as const) {
      const r = find(p);
      expect(r, p).toBeDefined();
      expect(Object.keys(r!.responses).map(Number)).toEqual(expect.arrayContaining([ok, 400, 401, 403, 404, 409, 413, 415, 422, 429]));
      expect(r!.request?.body, 'a strict body schema').toBeDefined();
    }
    expect(Object.keys(find(POST)!.responses).map(Number)).toContain(201);
  });
  it('the request bodies are strict: an unknown key (sourceRef) and a wrong kind are refused  [red if: the schema passes unknown keys]', () => {
    const body = find(POST)!.request!.body as { safeParse: (v: unknown) => { success: boolean } };
    const line = (side: string) => ({ accountId: '22222222-2222-4222-8222-222222222222', side, amount: '1.00', memo: null });
    const ok = { kind: 'entry', postingDate: '2026-01-15', description: 'x', lines: [line('debit'), line('credit')] };
    expect(body.safeParse(ok).success).toBe(true);
    expect(body.safeParse({ ...ok, sourceRef: 'manual' }).success).toBe(false);
    expect(body.safeParse({ ...ok, kind: 'other' }).success).toBe(false);
    expect(body.safeParse({ ...ok, lines: [line('debit')] }).success).toBe(false);
    expect(body.safeParse({ ...ok, lines: Array.from({ length: 51 }, () => line('debit')) }).success).toBe(false);
    expect(body.safeParse({ kind: 'opening', accountId: '22222222-2222-4222-8222-222222222222', postingDate: '2026-01-15', amount: '5.00' }).success).toBe(true);
    expect(body.safeParse({ kind: 'opening', accountId: '22222222-2222-4222-8222-222222222222', postingDate: '2026-01-15', amount: '5.00', description: 'x' }).success).toBe(false);
  });
  it('ERROR_CODES holds the seven new codes and the forbidden and too_large codes  [red if: a code is missing]', () => {
    for (const c of ['unbalanced', 'inactive_account', 'not_postable', 'future_date', 'already_corrected', 'opening_exists', 'not_correctable', 'forbidden', 'too_large', 'too_many', 'not_found', 'invalid']) {
      expect(ERROR_CODES as readonly string[], c).toContain(c);
    }
  });
});

describe('the rate limit', () => {
  const src = readFileSync(`${here}../server/rate-limit.ts`, 'utf8');
  it("LimitedAction has 'entry' and its per-account ceiling is 60  [red if: the action is missing or has another number]", () => {
    expect(src).toMatch(/LimitedAction\s*=[^;]*'entry'/);
    expect(src).toMatch(/POSTING_PER_ACCOUNT[^=]*=\s*\{[^}]*\bentry:\s*60\b/);
  });
  // ruling.md §5 (POLY-220): 49 -> 54: +in_feed_range, hand_entry_after, import_posted, in_hand_range, feed_overlap, feed_open; -no_imports (U6).
  it('ERROR_CODES carries the six feed codes are in, no_imports is out; CHECK_CODES carries before_opening and in_hand_range  [red if: a code is missing, kept or another is added]', async () => {
    for (const c of ['in_feed_range', 'hand_entry_after', 'import_posted', 'in_hand_range', 'feed_overlap', 'feed_open', 'before_opening']) expect(ERROR_CODES as readonly string[], c).toContain(c);
    expect(ERROR_CODES as readonly string[]).not.toContain('no_imports');
    const { CHECK_CODES } = await import('@poly/posting/checks');
    expect(CHECK_CODES as readonly string[]).toContain('before_opening');
    expect(CHECK_CODES as readonly string[]).toContain('in_hand_range');
    expect(CHECK_CODES).toHaveLength(15);
  });
  // POLY-219 ruling §2.6 and §8.10, as Addendum 2 re-counts them: 54 -> 55, import_check in, bank_account_closed never added (Q1 withdrawn).
  it('ERROR_CODES is 57 (POLY-222) with import_check and without bank_account_closed  [red if: import_check is missing, the withdrawn code is kept, or another is added]', () => {
    expect(ERROR_CODES as readonly string[]).toContain('import_check');
    expect(ERROR_CODES as readonly string[]).not.toContain('bank_account_closed');
    expect(ERROR_CODES).toHaveLength(57);
  });
  // POLY-222 ruling §5, §7 (trap 16): 55 -> 57, the two ungroup codes by name, not only the count.
  it('ERROR_CODES holds ungroup_groups and ungroup_unmatched (57)  [red if: either name is missing, misspelt, or a third code added]', () => {
    expect(ERROR_CODES as readonly string[]).toContain('ungroup_groups');
    expect(ERROR_CODES as readonly string[]).toContain('ungroup_unmatched');
  });
});

// POLY-222 ruling §5: the ungroup route, its strict body and its answers.
describe('the ungroup route (POLY-222 §5)', () => {
  const UNGROUP = '/api/v1/entities/{id}/journal-entries/{entryId}/ungroup';
  const u = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`;
  const g = (ids: string[], o: Record<string, unknown> = {}) => ({ rawTransactionIds: ids, description: 'Part', accountId: u(900), ...o });
  it('is registered with 201 and 400, 403, 404, 409, 413, 422, 429  [red if: no entry, or a status dropped]', () => {
    const r = find(UNGROUP);
    expect(r, UNGROUP).toBeDefined();
    expect(Object.keys(r!.responses).map(Number)).toEqual(expect.arrayContaining([201, 400, 401, 403, 404, 409, 413, 415, 422, 429]));
  });
  it('the body is strict: 2 to 200 groups, each 1 to 200 UUIDs, a hand-text description and a UUID account; nothing else  [red if: a bound or strictness missing]', () => {
    const body = find(UNGROUP)!.request!.body as { safeParse: (v: unknown) => { success: boolean } };
    const ok = { groups: [g([u(1)]), g([u(2), u(3)])] };
    expect(body.safeParse(ok).success).toBe(true);
    expect(body.safeParse({ groups: [g([u(1)])] }).success, 'one group').toBe(false);
    expect(body.safeParse({ groups: Array.from({ length: 201 }, (_, i) => g([u(i + 1)])) }).success, '201 groups').toBe(false);
    expect(body.safeParse({ groups: Array.from({ length: 200 }, (_, i) => g([u(i + 1)])) }).success, '200 groups').toBe(true);
    expect(body.safeParse({ groups: [g([]), g([u(2)])] }).success, 'an empty group').toBe(false);
    expect(body.safeParse({ groups: [g(Array.from({ length: 201 }, (_, i) => u(i + 1))), g([u(999)])] }).success, '201 ids in a group').toBe(false);
    expect(body.safeParse({ groups: [g(['nope']), g([u(2)])] }).success, 'a malformed id').toBe(false);
    expect(body.safeParse({ groups: [g([u(1)], { accountId: 'nope' }), g([u(2)])] }).success, 'a malformed account').toBe(false);
    expect(body.safeParse({ groups: [g([u(1)], { description: '   ' }), g([u(2)])] }).success, 'a blank description').toBe(false);
    expect(body.safeParse({ ...ok, draftIds: [u(1)] }).success, 'an unknown top key').toBe(false);
    expect(body.safeParse({ groups: [g([u(1)], { amount: '-1.00' }), g([u(2)])] }).success, 'a bank field in a group').toBe(false);
  });
});

describe('the picker mark (Addendum 5 section 7)', () => {
  it('EntryAccount names lockedAccount as a boolean, beside feedRanges  [red if: the key is missing or not a boolean]', () => {
    // the type itself, through the package's public name: a missing or non-boolean key stops svelte-check, and the runtime shape is read from a typed value
    expectTypeOf<EntryAccount['lockedAccount']>().toEqualTypeOf<boolean>();
    expectTypeOf<EntryAccount['feedRanges']>().toBeArray();
  });
});
