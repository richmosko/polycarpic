// POLY-133 R11 / DESIGN: with no entity the trigger stays disabled with the accessible name "No entity". Rendered through svelte/server.
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/navigation', () => ({ goto: async () => {} }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://x/dashboard'), data: {} } }));
import EntitySelector from './EntitySelector.svelte';

const html = (props: Record<string, unknown>) => render(EntitySelector as never, { props: props as never }).body;

describe('EntitySelector, server-rendered', () => {
  it('with no entities is one disabled button named "No entity"  [red if: it is enabled, unnamed or drawn as a menu]', () => {
    const out = html({ entities: [], current: null });
    expect(out).toMatch(/<button[^>]*\bdisabled\b[^>]*aria-label="No entity"|<button[^>]*aria-label="No entity"[^>]*\bdisabled\b/);
    expect(out.match(/<button/g)).toHaveLength(1);
    expect(out).not.toContain('aria-haspopup');
  });
  it('with entities draws an enabled menu trigger naming the current entity', () => {
    const out = html({ entities: [{ id: 'a', name: 'Ada (Person)', type: null }], current: 'a', cluster: { initials: ['A'], count: 1 } });
    expect(out).toContain('Ada (Person)');
    expect(out).not.toContain('aria-label="No entity"');
  });
});
