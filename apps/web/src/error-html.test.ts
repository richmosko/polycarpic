// POLY-178 criterion 5 (Addendum 1; DESIGN § Page status, "Static fallback"): Kit's static fallback for when the shell itself cannot load. The
// server-error block, Try again only, no script, and the status number the one placeholder. Titles end [red if: <mutation>].
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync(new URL('./error.html', import.meta.url), 'utf8');

describe('error.html', () => {
  it('has exactly one placeholder, the status, and no script or external reference  [red if: %sveltekit.error.message%, a script, a link or an image is added]', () => {
    expect([...html.matchAll(/%[a-z.]+%/g)].map((m) => m[0])).toEqual(['%sveltekit.status%']);
    expect(html).not.toMatch(/<script|<link|<img|<iframe|src=|https?:\/\//i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  });
  it('is the server-error block with Try again only  [red if: it says not found, offers Go to Dashboard or Sign in, or loses the words]', () => {
    expect(html).toContain('<h1>This page didn’t load</h1>');
    expect(html).toContain('Something went wrong on our side, not in anything you did');
    expect(html).toContain('Try again in a moment.');
    expect(html.match(/<a\b/g)).toHaveLength(1);
    expect(html).toMatch(/<a href="">Try again<\/a>/);
    expect(html).not.toMatch(/nothing at this address|Dashboard|Sign in/);
  });
});
