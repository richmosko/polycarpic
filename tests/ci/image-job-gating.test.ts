// The ci.yml `image` job runs on an image, node or backup change, and `image.sh check` in it needs the installed workspace for the
// route count (POLY-186), so Node, pnpm and the install are never gated on the image key alone.
import { describe, expect, it } from 'vitest';
import { steps, wf } from './helpers.ts';

describe('ci.yml image job: the setup steps run whenever the job runs', () => {
  it('Node, pnpm and install steps carry no image-only condition', () => {
    const job = wf('ci.yml').jobs.image!;
    const setup = steps(job).filter((s) => /Set up Node|Install pnpm|pnpm store|Install \(lockfile/.test(s.name ?? ''));
    expect(setup.length).toBeGreaterThanOrEqual(5);
    for (const s of setup) expect(s.if, s.name).toBeUndefined(); // red: a node-only run reaches the check with no install
  });
});
