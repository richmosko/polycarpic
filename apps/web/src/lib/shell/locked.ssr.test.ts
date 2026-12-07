// POLY-166: DESIGN flow 5.11, "Locked entities": the exact words for one and for more, and what the drawn states render on the server.
// The selector's list is a portal that exists only when open, so its row is covered by the words here and by the browser walk.
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/state', () => ({ page: { url: new URL('http://x/entities'), data: {} } }));
import LockedCard from '../entities/LockedCard.svelte';
import UnlockedLine from '../second-step/UnlockedLine.svelte';
import EmptyState from './EmptyState.svelte';
import { bannerBody, bannerLead, cardButtonName, cardLine, lockedTitle, nothingBody, nothingTitle, rowLine, rowName, unlockedLine } from './locked-copy';

const html = (c: unknown, props: Record<string, unknown>) => render(c as never, { props: props as never }).body;
const text = (markup: string) => markup.replace(/<!--[\s\S]*?-->/g, '').replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const GLOSS = 'a quick check that it’s really you each time you sign in, usually Face ID or your fingerprint';

describe('the words (DESIGN 5.11)', () => {
  it('for four  [red if: a word differs from DESIGN]', () => {
    expect(lockedTitle(4)).toBe('4 locked entities');
    expect(rowLine(4)).toBe('Set up MFA to open them');
    expect(rowName(4)).toBe('4 locked entities. Set up multi-factor authentication to open them');
    expect(`${bannerLead(4)} ${bannerBody(4)}`).toBe(`4 of your entities are locked. Set up multi-factor authentication (MFA) to open them: ${GLOSS}. Your own Person works as usual. It takes about two minutes.`);
    expect(cardLine(4)).toBe('Set up multi-factor authentication (MFA) to open them.');
    expect(cardButtonName(4)).toBe('Set up MFA to open 4 locked entities');
    expect(nothingTitle(3)).toBe('Your entities are locked');
    expect(nothingBody(3)).toBe(`All 3 of your entities are locked. Set up multi-factor authentication (MFA) to open them: ${GLOSS}. It takes about two minutes, and they open as soon as it’s done.`);
    expect(unlockedLine(4)).toBe('Your 4 locked entities are open.');
  });
  it('for one  [red if: one entity reads in the plural]', () => {
    expect(lockedTitle(1)).toBe('1 locked entity');
    expect(rowLine(1)).toBe('Set up MFA to open it');
    expect(rowName(1)).toBe('1 locked entity. Set up multi-factor authentication to open it');
    expect(bannerLead(1)).toBe('1 of your entities is locked.');
    expect(bannerBody(1)).toContain('to open it: ');
    expect(cardLine(1)).toBe('Set up multi-factor authentication (MFA) to open it.');
    expect(cardButtonName(1)).toBe('Set up MFA to open 1 locked entity');
    expect(nothingTitle(1)).toBe('Your entity is locked');
    expect(nothingBody(1)).toBe(`Your one entity is locked. Set up multi-factor authentication (MFA) to open it: ${GLOSS}. It takes about two minutes, and it opens as soon as it’s done.`);
    expect(unlockedLine(1)).toBe('Your locked entity is open.');
  });
});

describe('the drawn states, server-rendered', () => {
  it('the locked card is a named group with the word Locked, a dashed edge and a named button  [red if: colour alone says it, or a name is missing]', () => {
    const out = html(LockedCard, { count: 4 });
    expect(out).toMatch(/role="group"[^>]*aria-labelledby="locked-entities"/);
    expect(out).toMatch(/<h3 id="locked-entities"[^>]*>4 locked entities<\/h3>/);
    expect(out).toContain('border-dashed');
    expect(out).toMatch(/aria-haspopup="dialog"[^>]*aria-label="Set up MFA to open 4 locked entities"/);
    expect(text(out)).toBe('4 locked entities Locked Set up multi-factor authentication (MFA) to open them. Set up MFA');
    expect(out).not.toContain('opacity');
  });
  it('nothing usable: the heading, the body and the one button  [red if: the prompt is missing or says it will be built later]', () => {
    const t = text(html(EmptyState, { title: 'Dashboard', locked: 3 }));
    expect(t).toBe(`${nothingTitle(3)} ${nothingBody(3)} Set up multi-factor authentication`);
    expect(t).not.toContain('Nothing here yet');
  });
  it('with nothing locked the empty state is the one it was  [red if: the prompt reaches a user with nothing locked]', () => {
    const t = text(html(EmptyState, { title: 'Dashboard', locked: 0 }));
    expect(t).toBe('Nothing here yet Dashboard will appear here once it is built.');
  });
  it('after set-up: a focusable status line with Dismiss  [red if: it cannot be announced, focused or closed]', () => {
    const out = html(UnlockedLine, { count: 4, ondismiss: () => {} });
    expect(out).toMatch(/role="status"[^>]*tabindex="-1"/);
    expect(out).toContain('aria-label="Dismiss"');
    expect(text(out)).toBe('Multi-factor authentication is on. Your 4 locked entities are open.');
  });
});
