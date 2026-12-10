// POLY-205f: the Connections page with linking off (DESIGN 5.19 Switched off). Titles end [red if: <mutation>].
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/state', () => ({ page: { url: new URL('http://x/custodial-accounts/connections'), data: {} } }));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
import Page from './+page.svelte';

const id = (n: number) => `0f8fad5b-d9cb-469f-a165-7086772895${String(n).padStart(2, '0')}`;
const conn = (over: Record<string, unknown> = {}) => ({
  id: id(10), provider: 'fake-persona-1', providerName: 'Persona 1', sourceType: 'aggregator', linkHealth: 'ok', state: 'linked', linkedAt: new Date().toISOString(),
  unlinkedAt: null, linkedByMe: true, canUnlink: true, accounts: [], running: false, lastBatch: null, forReview: 0, ...over,
});
const html = (view: Record<string, unknown>) =>
  render(Page as never, { props: { data: { entity: { id: id(1), name: 'Family Trust' }, targets: [], secondStep: null, view: { providers: [{ id: 'fake', name: 'Fake source' }], canMap: view.canLink, ...view } } } as never }).body;
const NOTE = 'No new connection can be made until the person who runs Polycarpic sets up the encryption key that protects provider sign-ins. Nothing is wrong with your account or with Family Trust.';
const EXISTING = 'Connections already made stay as they are, and Change accounts… works as usual.';

describe('the Connections page with linking off', () => {
  it('shows the note and no New connection, for every role [red if: the button or the note is drawn from the wrong flag]', () => {
    for (const canLink of [true, false]) {
      for (const connections of [[], [conn()]]) {
        const out = html({ canLink, linkOn: false, connections });
        expect(out).toContain('Connecting is switched off on this server');
        expect(out).toContain(NOTE);
        expect(out).not.toContain('New connection');
      }
    }
  });
  it('tells a manager with connections that they carry on, and nobody else [red if: the second paragraph reaches a viewer or an empty page]', () => {
    expect(html({ canLink: true, linkOn: false, connections: [conn()] })).toContain(EXISTING);
    expect(html({ canLink: true, linkOn: false, connections: [] })).not.toContain(EXISTING);
    expect(html({ canLink: false, linkOn: false, connections: [conn({ canUnlink: false })] })).not.toContain(EXISTING);
  });
  it('keeps Change accounts and Unlink on the cards [red if: linking off removes the cards’ controls]', () => {
    const out = html({ canLink: true, linkOn: false, connections: [conn({ accounts: [{ id: id(1), name: 'Checking', numberMask: null, tracked: true, custodialAccountId: null }] })] });
    expect(out).toContain('Unlink…');
    expect(out).toContain('Change accounts…');
  });
  it('the empty viewer still reads who makes connections, the empty owner does not [red if: the viewer line is lost or the owner gets it]', () => {
    expect(html({ canLink: false, linkOn: false, connections: [] })).toContain('An owner or manager of Family Trust makes connections.');
    expect(html({ canLink: true, linkOn: false, connections: [] })).not.toContain('An owner or manager of Family Trust makes connections.');
  });
  it('an Unlinking card says it may wait for connecting to be switched back on, only while linking is off [red if: the card keeps the one-minute line with linking off]', () => {
    const c = conn({ state: 'unlinking' });
    const off = html({ canLink: true, linkOn: false, connections: [c] });
    expect(off).toContain('This may wait until connecting is switched back on, then finishes on its own; nothing more is needed from you.');
    expect(off).not.toContain('usually takes under a minute');
    const on = html({ canLink: true, linkOn: true, connections: [c] });
    expect(on).toContain('usually takes under a minute');
  });
  it('draws no note when linking is on [red if: the note is always drawn]', () => {
    expect(html({ canLink: true, linkOn: true, connections: [conn()] })).not.toContain('switched off');
  });
  it('a key_unavailable connection shows the attention card in two paragraphs [red if: the card falls to the generic words]', () => {
    const out = html({ canLink: true, linkOn: true, connections: [conn({ linkHealth: 'key_unavailable' })] });
    expect(out).toContain('Persona 1 can’t import right now');
    expect(out).toContain('Until the key is back, Polycarpic can’t revoke its own access at Persona 1');
  });
});
