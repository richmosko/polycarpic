// POLY-108e (architect F1): each group section keeps its accessible name. aria-labelledby is a list of ids split on whitespace, so an id built
// from an institution key ("bank y") names nothing. Rendered through svelte/server. Titles end [red if: <mutation>].
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
// The section row (POLY-194) reads the current path and entity from the page state.
vi.mock('$app/state', () => ({ page: { url: new URL('http://x/custodial-accounts'), data: {} } }));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
import Page from './+page.svelte';

const acct = (id: string, name: string, institution: string) => ({
  id,
  name,
  institution,
  accountType: 'checking',
  numberLast4: '1234',
  book: '100.0000',
  cash: '100.0000',
  market: '100.0000',
  unrealized: '0.0000',
});
const group = (key: string, label: string) => ({ key, label, count: 1, market: '100.0000', book: '100.0000', cash: '100.0000', accounts: [acct(`0f8fad5b-d9cb-469f-a165-70867728950${key.length}`, 'Checking', label)] });
const totals = { count: 2, market: null, book: '200.0000', cash: '200.0000', unrealized: null, owed: null, net: null, netOf: 'book' };
const html = (groupBy: 'institution' | 'type') =>
  render(Page as never, {
    props: {
      data: {
        entityId: 'e',
        canManage: true,
        groupBy,
        pricesAvailable: false,
        totals,
        linked: {}, entryAccounts: [],
        byInstitution: [group('bank y', 'Bank Y'), group('custodian x', 'Custodian X')],
        byType: [group('checking', 'Checking'), group('credit_card', 'Credit cards')],
      },
    } as never,
  }).body;

describe('the Custodial Accounts groups, server-rendered', () => {
  it.each(['institution', 'type'] as const)('every group section names itself by one id that exists and holds no space, grouped by %s  [red if: the id is built from the key]', (by) => {
    const out = html(by);
    const refs = [...out.matchAll(/<section[^>]*aria-labelledby="([^"]*)"/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThanOrEqual(2);
    for (const ref of refs) {
      expect(ref, 'one id, no whitespace').not.toMatch(/\s/);
      expect(out.match(new RegExp(`<h2[^>]*\\bid="${ref}"[^>]*>`)), ref).not.toBeNull();
    }
    expect(new Set(refs).size, 'ids are distinct').toBe(refs.length);
  });
  it('the heading an institution section points at holds the institution  [red if: the ids are swapped or shared]', () => {
    const out = html('institution');
    const ref = /<section[^>]*aria-labelledby="([^"]*)"/.exec(out)![1]!;
    expect(new RegExp(`<h2[^>]*\\bid="${ref}"[^>]*>[\\s\\S]*?Bank Y`).test(out)).toBe(true);
  });
});

// The totals card (design-review.md "One rule for the totals"; DESIGN § Custodial Accounts "No prices"): the prices line shows only when the
// market total is null, whatever pricesAvailable says; the owed line ends "net book value" only then. pricesAvailable is false throughout.
const text = (t: Record<string, unknown>, count = 1) =>
  (render(Page as never, { props: { data: { entityId: 'e', linked: {}, entryAccounts: [], canManage: true, groupBy: 'institution', pricesAvailable: false, totals: { count, ...t }, byInstitution: [], byType: [] } } as never }).body)
    .replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([,.])/g, '$1');
const PRICES = 'Prices are not available yet';
describe('the totals card over no asset account and over cash-only accounts', () => {
  const zeros = { market: '0.0000', book: '0.0000', cash: '0.0000', unrealized: '0.0000' };
  it('cards only: four $0.00, no prices line, and the owed line reads "Assets only. Owed on credit cards −$1,204.00, net −$1,204.00."  [red if: dashes, a prices line, or "net book value"]', () => {
    const out = text({ ...zeros, owed: '-1204.0000', net: '-1204.0000', netOf: 'market' });
    expect(out).toContain('Assets only. Owed on credit cards \u2212$1,204.00, net \u2212$1,204.00.');
    expect(out).not.toContain(PRICES);
    expect(out).not.toContain('net book value');
    expect(out).not.toContain('No price yet');
    expect(out.match(/\$0\.00/g)?.length, 'the four totals').toBeGreaterThanOrEqual(4);
  });
  it('cash-only accounts plus a card: figures, no prices line, owed line ends "net"  [red if: a card or pricesAvailable false brings the prices line]', () => {
    const out = text({ market: '500.0000', book: '500.0000', cash: '500.0000', unrealized: '0.0000', owed: '-300.0000', net: '200.0000', netOf: 'market' }, 2);
    expect(out).toContain('Assets only. Owed on credit cards \u2212$300.00, net $200.00.');
    expect(out).not.toContain(PRICES);
    expect(out).not.toContain('No price yet');
  });
  it('an asset holding more than cash: market and Unrealized dashes, the prices line, and the owed line ends "net book value"  [red if: the prices line is dropped with the rule]', () => {
    const out = text({ market: null, book: '1000.0000', cash: '100.0000', unrealized: null, owed: '-300.0000', net: '700.0000', netOf: 'book' }, 2);
    expect(out).toContain(PRICES);
    expect(out).toContain('net book value $700.00');
  });
  it('an entity with no accounts draws no figures, no prices line and no owed line  [red if: the empty state draws totals]', () => {
    const out = text({ ...zeros, owed: null, net: null, netOf: 'market' }, 0);
    expect(out).toContain('No custodial accounts yet.');
    expect(out).not.toContain(PRICES);
    expect(out).not.toContain('Owed on credit cards');
  });
});
