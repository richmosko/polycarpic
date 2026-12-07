// POLY-166: the held set-up page (a pending reset) draws no Sessions tab.
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
const page = vi.hoisted(() => ({ url: new URL('http://x/settings/second-step'), data: {} as { held?: boolean } }));
vi.mock('$app/state', () => ({ page }));
import SettingsNav from './SettingsNav.svelte';

const tabs = () => [...render(SettingsNav).body.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);

describe('the Settings section row', () => {
  it('has no Sessions tab while held, and has it otherwise  [red if: a held user is offered Sessions, or anyone else loses it]', () => {
    page.data = { held: true };
    expect(tabs()).toEqual(['Sign-in']);
    page.data = {};
    expect(tabs()).toEqual(['Sign-in', 'Sessions']);
  });
});
