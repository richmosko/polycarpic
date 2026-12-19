// POLY-194 ruling §6 (b018af35): what the map step sends. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { CREATE, refusalWords } from './map-cards';
import { saveCards, saveChoices, skipAll } from './map-requests';

const recorder = (status = 200) => {
  const sent: { url: string; method: string; body: unknown }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    sent.push({ url: String(url), method: init?.method ?? 'GET', body: JSON.parse(String(init?.body)) });
    return new Response('{}', { status });
  }) as typeof fetch;
  return { sent, f };
};
const base = '/api/v1/entities/e/provider-accounts';

describe('the map step’s requests', () => {
  it('Skip for now sends one PATCH per account, each exactly {custodialAccountId:null} (tracked follows the map, Addendum 5 section 6) [red if: Skip skips one, or adds a key such as tracked]', async () => {
    const r = recorder();
    expect(await skipAll('e', ['a1', 'a2', 'a3'], r.f)).toBe(true);
    expect(r.sent.map((s) => [s.method, s.url])).toEqual(['a1', 'a2', 'a3'].map((a) => ['PATCH', `${base}/${a}`]));
    for (const s of r.sent) expect(s.body).toEqual({ custodialAccountId: null });
  });
  it('Save sends every account: the chosen custodial account, the rest unmapped, with no tracked key [red if: an unchosen account is left out or a key is added]', async () => {
    const r = recorder();
    await saveChoices('e', ['a1', 'a2'], { a1: 'c1', a2: '' }, r.f);
    expect(r.sent.map((s) => s.body)).toEqual([{ custodialAccountId: 'c1' }, { custodialAccountId: null }]);
  });
  it('a refused request is reported so the dialog stays open [red if: a failure reads as saved]', async () => {
    expect(await skipAll('e', ['a1'], recorder(403).f)).toBe(false);
    expect(await saveChoices('e', ['a1'], {}, recorder(500).f)).toBe(false);
  });
  it('an empty list sends nothing [red if: a request goes out with no account]', async () => {
    const r = recorder();
    await skipAll('e', [], r.f);
    expect(r.sent).toEqual([]);
  });
});

describe('Save card by card (POLY-253)', () => {
  const script = (answers: [number, unknown][]) => {
    const sent: { url: string; method: string; body: unknown }[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), method: init?.method ?? 'GET', body: JSON.parse(String(init?.body)) });
      const [status, body] = answers.shift() ?? [200, {}];
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;
    return { sent, f };
  };
  const make = { name: 'Rewards Visa', institution: 'Persona 1', accountType: 'credit_card', numberLast4: '3096' };
  it('adds and links the new account in one PATCH with its feed start (POLY-221 C1) [red if: the create is a request of its own, or the feed start is left out]', async () => {
    const r = script([[200, { custodialAccountId: 'new-1' }]]);
    const run = await saveCards('e', 'Family Trust', [{ id: 'p1', choice: CREATE, create: make, feedStart: '2024-12-17', name: 'Rewards Visa' }], r.f);
    expect(r.sent.map((s) => [s.method, s.url, s.body])).toEqual([['PATCH', `${base}/p1`, { create: make, feedStart: '2024-12-17' }]]);
    expect(run.outcomes.p1).toEqual({ status: 'saved', custodialId: 'new-1', added: true, feedStart: '2024-12-17' });
    expect(run.created).toEqual({ p1: 'new-1' });
  });
  it('a lost answer and a second Save send the same create-and-map again, never a create of its own (POLY-221 C1) [red if: the second Save posts to custodial-accounts]', async () => {
    const lost = (async () => {
      throw new TypeError('network');
    }) as unknown as typeof fetch;
    const first = await saveCards('e', 'Family Trust', [{ id: 'p1', choice: CREATE, create: make, feedStart: '2024-12-17', name: 'Rewards Visa' }], lost);
    expect(first.outcomes.p1).toEqual({ status: 'refused', refusal: { kind: 'create_failed', name: 'Rewards Visa' } });
    const again = script([[200, { custodialAccountId: 'new-1' }]]);
    const second = await saveCards('e', 'Family Trust', [{ id: 'p1', choice: CREATE, create: make, feedStart: '2024-12-17', name: 'Rewards Visa' }], again.f);
    expect(again.sent.map((s) => [s.method, s.url, s.body])).toEqual([['PATCH', `${base}/p1`, { create: make, feedStart: '2024-12-17' }]]);
    expect(second.outcomes.p1?.status).toBe('saved');
  });
  it('a 409 already_linked after a lost answer is saved with the stored feed start and never adds again (POLY-221 C1) [red if: it reads as refused, or the requested start is shown]', async () => {
    const r = script([[409, { code: 'already_linked', custodialAccountId: 'new-1', feedStart: '2024-12-01' }]]);
    const run = await saveCards('e', 'Family Trust', [{ id: 'p1', choice: CREATE, create: make, feedStart: '2024-12-17', name: 'Rewards Visa' }], r.f);
    expect(run.outcomes.p1).toEqual({ status: 'saved', custodialId: 'new-1', added: true, feedStart: '2024-12-01', already: true });
    expect(run.created).toEqual({ p1: 'new-1' });
    const none = await saveCards('e', 'Family Trust', [{ id: 'p1', choice: CREATE, create: make, feedStart: '2024-12-17', name: 'Rewards Visa' }], script([[409, { code: 'already_linked', custodialAccountId: 'new-1' }]]).f);
    expect(none.outcomes.p1).toEqual({ status: 'saved', custodialId: 'new-1', added: true, feedStart: null, already: true });
  });
  it('an account already added is linked without adding it again [red if: an account is added twice]', async () => {
    const again = script([[200, {}]]);
    await saveCards('e', 'Family Trust', [{ id: 'p1', choice: CREATE, create: make, createdId: 'new-1', feedStart: '2024-12-17', name: 'Rewards Visa' }], again.f);
    expect(again.sent.map((s) => s.method)).toEqual(['PATCH']);
  });
  it('a refused card keeps its reason and the others are saved [red if: one refusal stops or hides the rest]', async () => {
    const r = script([[409, { code: 'hand_entry_after', date: '2026-12-12' }], [200, {}]]);
    const run = await saveCards('e', 'Family Trust', [
      { id: 'p1', choice: 't1', feedStart: '2026-12-02', name: 'Primary Checking' },
      { id: 'p2', choice: 't3', feedStart: '2024-12-17', name: 'Visa' },
    ], r.f);
    expect(run.outcomes.p1).toEqual({ status: 'refused', refusal: { kind: 'hand_entry_after', name: 'Primary Checking', date: '2026-12-12' } });
    expect(run.outcomes.p2?.status).toBe('saved');
  });
  it('stops at a step-up so one check covers the rest, keeping what was added [red if: the save goes on past the check or forgets an added account]', async () => {
    const r = script([[200, { custodialAccountId: 'new-1' }], [403, { code: 'step_up_required' }]]);
    const run = await saveCards('e', 'Family Trust', [
      { id: 'p1', choice: CREATE, create: make, feedStart: '2024-12-17', name: 'Rewards Visa' },
      { id: 'p2', choice: 't3', feedStart: '2024-12-17', name: 'Visa' },
      { id: 'p3', choice: 't1', feedStart: '2026-12-02', name: 'Primary Checking' },
    ], r.f);
    expect(run).toEqual({ outcomes: { p1: { status: 'saved', custodialId: 'new-1', added: true, feedStart: '2024-12-17' } }, created: { p1: 'new-1' }, stepUp: true });
    expect(r.sent).toHaveLength(2);
  });
  it('a refused create-and-map names the entity on not_found [red if: it reads as a failed link, or a second request goes out]', async () => {
    const r = script([[404, { code: 'not_found' }]]);
    const run = await saveCards('e', 'Family Trust', [{ id: 'p1', choice: CREATE, create: make, feedStart: '2024-12-17', name: 'Rewards Visa' }], r.f);
    expect(run.outcomes.p1).toEqual({ status: 'refused', refusal: { kind: 'create_refused', entity: 'Family Trust' } });
    expect(r.sent).toHaveLength(1);
  });
  it('a Not tracked card that fails names its own account [red if: the card reads as a link refused, or names no account]', async () => {
    const r = script([[500, {}]]);
    const run = await saveCards('e', 'Family Trust', [{ id: 'p1', choice: '', name: 'Everyday Checking' }], r.f);
    expect(run.outcomes.p1).toEqual({ status: 'refused', refusal: { kind: 'untrack_failed', name: 'Everyday Checking' } });
    expect(refusalWords({ kind: 'untrack_failed', name: 'Everyday Checking' })).toEqual({ strong: 'Everyday Checking wasn’t saved as Not tracked.', rest: ' Try again.' });
  });
  it('a 429 stops the Save: that card and every unsent one say so, an added account is kept, and nothing more is sent [red if: the Save goes on after a 429, or an account is added twice]', async () => {
    const r = script([[200, {}], [429, { code: 'too_many' }]]);
    const run = await saveCards('e', 'Family Trust', [
      { id: 'p1', choice: 't3', feedStart: '2024-12-17', name: 'Visa' },
      { id: 'p2', choice: CREATE, create: make, createdId: 'new-1', feedStart: '2024-12-17', name: 'Rewards Visa' },
      { id: 'p3', choice: 't1', feedStart: '2026-12-02', name: 'Primary Checking' },
    ], r.f);
    expect(r.sent).toHaveLength(2);
    expect(run.outcomes.p1?.status).toBe('saved');
    expect(run.outcomes.p2).toEqual({ status: 'refused', refusal: { kind: 'too_many', name: 'Rewards Visa' }, createdId: 'new-1' });
    expect(run.outcomes.p3).toEqual({ status: 'refused', refusal: { kind: 'too_many', name: 'Primary Checking' } });
    const w = refusalWords({ kind: 'too_many', name: 'Primary Checking' });
    expect(`${w.strong}${w.rest}`).toBe('Primary Checking wasn’t saved: too many changes in one minute. Wait a minute, then press Save again.');
  });
});
