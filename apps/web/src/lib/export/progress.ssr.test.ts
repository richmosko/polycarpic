// POLY-110 (designer's row 7): step 1 of the progress card reads the time and Journal ID of the header line, never constants.
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Progress from './Progress.svelte';

const text = (header: { at: string; number: string | null; total: number } | null, rows = 0) =>
  render(Progress, { props: { label: 'Harbor Co', started: '2026-12-08T21:45:00Z', header, rows, oncancel: () => {} } }).body.replace(/<!--[^>]*-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('the progress card', () => {
  it('names the header line\'s own entry number and counts its records  [red if: step 1 shows a fixed time or Journal ID, or the bar ignores `rows`]', () => {
    const t = text({ at: '2026-12-08T22:03:11.123456Z', number: '3', total: 30 }, 12);
    expect(t).toContain('JE-000003');
    expect(t).not.toContain('JE-000214');
    expect(t).toContain('12 of 30 records');
    expect(text({ at: '2026-12-08T22:03:11.123456Z', number: '41', total: 5 })).toContain('JE-000041');
  });
  it('before the header: no number and no records line  [red if: a size shows before the first line arrives]', () => {
    const t = text(null);
    expect(t).toContain('Holding the books at one moment');
    expect(t).not.toMatch(/JE-|records/);
  });
});
