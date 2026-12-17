// POLY-205 KP21: with linking off the Connections load asks for no second-step state, for any role. Titles end [red if: <mutation>].
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mySecondStep = vi.fn();
const readConnections = vi.fn();
vi.mock('@poly/auth/web', () => ({ mySecondStep: (h: unknown) => mySecondStep(h) }));
vi.mock('@poly/db', () => ({ withEntityRead: async (_h: unknown, f: (tx: unknown) => unknown) => f({}) }));
vi.mock('@poly/ledger', () => ({ custodialSummary: async () => [] }));
vi.mock('../../../lib/connections/api', () => ({ readConnections: (...a: unknown[]) => readConnections(...a) }));

import { load } from './+page.server';

const E = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const run = () =>
  (load as unknown as (e: unknown) => Promise<{ secondStep: unknown }>)({
    locals: { handle: {} },
    parent: async () => ({ current: E, switcher: [{ id: E, name: 'Family Trust' }] }),
    fetch: vi.fn(),
  });

describe('the Connections load', () => {
  beforeEach(() => {
    mySecondStep.mockReset().mockResolvedValue({ secondStep: { secondStepAt: null, step: null, hasPassword: true, totpAddedAt: null, passkeys: [] } });
    readConnections.mockReset();
  });
  it('reads no second-step state when linking is off and nothing can be unlinked [red if: the guard on linkOn is removed]', async () => {
    readConnections.mockResolvedValue({ canLink: true, canMap: true, linkOn: false, providers: [], connections: [{ canUnlink: false }] });
    const r = await run();
    expect(mySecondStep).not.toHaveBeenCalled();
    expect(r.secondStep).toBeNull();
    readConnections.mockResolvedValue({ canLink: true, canMap: true, linkOn: false, providers: [], connections: [] });
    await run();
    expect(mySecondStep).not.toHaveBeenCalled();
  });
  it('reads it with linking off while a connection can be unlinked, so Unlink can show Confirm it’s you [red if: the guard drops the read for unlink]', async () => {
    readConnections.mockResolvedValue({ canLink: true, canMap: true, linkOn: false, providers: [], connections: [{ canUnlink: true }] });
    const r = await run();
    expect(mySecondStep).toHaveBeenCalledTimes(1);
    expect(r.secondStep).not.toBeNull();
  });
  it('a viewer never reads it, linking on or off [red if: the read ignores canLink]', async () => {
    for (const linkOn of [true, false]) {
      readConnections.mockResolvedValue({ canLink: false, canMap: false, linkOn, providers: [], connections: [{ canUnlink: true }] });
      await run();
    }
    expect(mySecondStep).not.toHaveBeenCalled();
  });
  it('reads it when linking is on and the member can link [red if: the second step is never read]', async () => {
    readConnections.mockResolvedValue({ canLink: true, canMap: true, linkOn: true, providers: [], connections: [] });
    const r = await run();
    expect(mySecondStep).toHaveBeenCalledTimes(1);
    expect(r.secondStep).not.toBeNull();
  });
});
