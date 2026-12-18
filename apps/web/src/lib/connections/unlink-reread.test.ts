// POLY-194 N34: the unlinking re-read's budget, on a fake clock. Each case asserts the read count. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { createReread, REREAD_EVERY_MS, REREAD_FOR_MS } from './unlink-reread';

function harness(answers: (n: number) => boolean) {
  let t = 0;
  let reads = 0;
  let expired = 0;
  let pending: { at: number; fn: () => void } | null = null;
  const clock = {
    now: () => t,
    set: (fn: () => void, ms: number) => (pending = { at: t + ms, fn }),
    clear: () => (pending = null),
  };
  const r = createReread(async () => answers(++reads), () => expired++, clock);
  /** Advance the fake clock by ms, running each timer that falls due and letting its read settle. */
  const advance = async (ms: number) => {
    const end = t + ms;
    while (pending && pending.at <= end) {
      const p = pending;
      pending = null;
      t = p.at;
      p.fn();
      await Promise.resolve();
      await Promise.resolve();
    }
    t = end;
  };
  return { r, advance, reads: () => reads, expired: () => expired, pending: () => pending !== null };
}

describe('the unlinking re-read', () => {
  it('reads every 5 s while a connection stays unlinking, 24 reads at most, none after 120 s [red if: the budget is not enforced]', async () => {
    const h = harness(() => true);
    h.r.arm();
    await h.advance(REREAD_FOR_MS * 3);
    expect(h.reads()).toBe(REREAD_FOR_MS / REREAD_EVERY_MS);
    expect(h.reads()).toBe(24);
    expect(h.expired()).toBe(1);
    expect(h.pending()).toBe(false);
  });
  it('arming again while it runs does not move the deadline [red if: a second arming extends the window]', async () => {
    const h = harness(() => true);
    h.r.arm();
    await h.advance(60_000);
    h.r.arm();
    await h.advance(REREAD_FOR_MS);
    expect(h.reads()).toBe(24);
  });
  it('an answer that is still unlinking does not arm it again [red if: a result re-arms with a fresh deadline]', async () => {
    const h = harness(() => true);
    h.r.arm();
    await h.advance(REREAD_EVERY_MS);
    expect(h.reads()).toBe(1);
    expect(h.pending()).toBe(true);
    await h.advance(REREAD_FOR_MS * 2);
    expect(h.reads()).toBe(24);
  });
  it('stops when nothing is unlinking any more [red if: it keeps reading after the revoke is done]', async () => {
    const h = harness((n) => n < 3);
    h.r.arm();
    await h.advance(REREAD_FOR_MS);
    expect(h.reads()).toBe(3);
    expect(h.expired()).toBe(0);
    expect(h.pending()).toBe(false);
  });
  it('unmount clears the pending timer and nothing is read after it [red if: a timer outlives the page]', async () => {
    const h = harness(() => true);
    h.r.arm();
    await h.advance(REREAD_EVERY_MS * 2);
    h.r.stop();
    expect(h.pending()).toBe(false);
    await h.advance(REREAD_FOR_MS);
    expect(h.reads()).toBe(2);
    h.r.arm();
    expect(h.pending(), 'a stopped re-read is not armed again').toBe(false);
  });
  it('a new user action after a window ended opens a new window [red if: a second unlink on the page is never re-read]', async () => {
    const h = harness(() => true);
    h.r.arm();
    await h.advance(REREAD_FOR_MS * 2);
    expect(h.reads()).toBe(24);
    h.r.arm();
    await h.advance(REREAD_FOR_MS * 2);
    expect(h.reads()).toBe(48);
  });
  it('a failing read ends the window quietly [red if: an error is retried past the budget]', async () => {
    let t = 0;
    let n = 0;
    let pending: (() => void) | null = null;
    const r = createReread(
      async () => {
        n++;
        throw new Error('down');
      },
      () => {},
      { now: () => t, set: (fn) => (pending = fn), clear: () => (pending = null) },
    );
    r.arm();
    t += REREAD_EVERY_MS;
    const fire = pending as (() => void) | null;
    pending = null;
    fire?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(n).toBe(1);
    expect(pending).toBeNull();
  });
});

// POLY-204 ruling §3: REREAD_FOR_MS is set from @poly/import's ASK_AGAIN_AFTER_MS, so the ask-again control appears exactly when the page stops re-reading.
import { ASK_AGAIN_AFTER_MS } from '@poly/import';
describe('POLY-204: the re-read window is the ask-again window', () => {
  it('both are 120 s and equal  [red if: the two drift, so Retry unlink shows while the page still re-reads, or a gap opens after]', () => {
    expect(REREAD_FOR_MS).toBe(120_000);
    expect(ASK_AGAIN_AFTER_MS).toBe(120_000);
    expect(REREAD_FOR_MS).toBe(ASK_AGAIN_AFTER_MS);
  });
});
