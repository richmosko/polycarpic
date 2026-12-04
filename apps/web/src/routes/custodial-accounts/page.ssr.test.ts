// POLY-108e (architect F1): each group section keeps its accessible name. aria-labelledby is a list of ids split on whitespace, so an id built
// from an institution key ("bank y") names nothing. Rendered through svelte/server. Titles end [red if: <mutation>].
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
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
