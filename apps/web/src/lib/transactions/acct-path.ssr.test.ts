// POLY-218: a folded account path's "…" is a button that unfolds the path in place (the Principal found the title tooltip too small).
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import AcctPath from './AcctPath.svelte';

const PATH = 'Assets › Cash and cash equivalents › Bank Y › Primary Checking';

describe('AcctPath', () => {
  it('a folded path offers a Show full path button and keeps every segment for assistive tech  [red if: the "…" is plain text again]', () => {
    const html = render(AcctPath, { props: { path: PATH, short: true } }).body;
    expect(html).toMatch(/<button class="acct-more" type="button" aria-label="Show full path"/);
    for (const seg of PATH.split(' › ')) expect(html).toContain(seg);
  });
  it('a path that does not fold, or a short one, has no button  [red if: every path gets one]', () => {
    expect(render(AcctPath, { props: { path: PATH } }).body).not.toContain('<button');
    expect(render(AcctPath, { props: { path: 'Expenses › Groceries', short: true } }).body).not.toContain('<button');
  });
});
