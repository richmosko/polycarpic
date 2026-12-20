// POLY-262 CI triage: the picker's scroll cues — frontend-lead's unit test for the rule; the timing (read after the fit) is pinned by
// chart-templates.spec.ts "POLY-235 at 1280".
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scrollCues } from './picker';

describe('scrollCues', () => {
  it('a list taller than its box, at the top, shows the foot cue only  [red if: the cue waits for a scroll]', () => {
    expect(scrollCues(0, 320, 900)).toEqual({ below: true, above: false });
  });
  it('scrolled to the middle shows both; at the foot, the top cue only; a list that fits shows none', () => {
    expect(scrollCues(200, 320, 900)).toEqual({ below: true, above: true });
    expect(scrollCues(580, 320, 900)).toEqual({ below: false, above: true });
    expect(scrollCues(0, 320, 320)).toEqual({ below: false, above: false });
  });
  it('the picker reads the cues after each fit: on open, on a parent opened or closed, and on typing  [red if: measure runs only on the row count]', () => {
    const src = readFileSync(fileURLToPath(new URL('CategoryPicker.svelte', import.meta.url)), 'utf8');
    const fit = src.slice(src.indexOf('let pop = $state'), src.indexOf('ResizeObserver(measure)'));
    expect(fit).toMatch(/void openKeys;/);
    expect(fit).toMatch(/dispatchEvent\(new Event\('toggle'\)\);\s*measure\(\);/);
  });
});
