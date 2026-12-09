// POLY-166: the held set-up page (a pending reset) draws no Sessions tab.
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
const page = vi.hoisted(() => ({ url: new URL('http://x/settings/second-step'), data: {} as { held?: boolean; switcher?: { id: string; role: string }[]; current?: string } }));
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

  it('offers Export to an owner of the selected entity only  [red if: a manager, a viewer or a held user is offered Export]', () => {
    const as = (role: string, held = false) => {
      page.data = { held, switcher: [{ id: 'e1', role }], current: 'e1' };
      return tabs();
    };
    expect(as('owner')).toEqual(['Sign-in', 'Sessions', 'Export']);
    expect(as('manager')).toEqual(['Sign-in', 'Sessions']);
    expect(as('viewer')).toEqual(['Sign-in', 'Sessions']);
    expect(as('owner', true)).toEqual(['Sign-in']);
  });
});
