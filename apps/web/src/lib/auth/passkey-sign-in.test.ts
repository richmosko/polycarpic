import { describe, expect, it, vi } from 'vitest';
import { passkeySignIn } from './passkey-sign-in';

const answer = (status: number, code?: string) => ({ ok: status < 300, status, body: (code ? { code } : { challenge: 'c' }) as never });
const run = (options: ReturnType<typeof answer>, verify: ReturnType<typeof answer>, credential: Record<string, unknown> | null = { id: 'x' }) => {
  const call = vi.fn(async (method: string) => (method === 'GET' ? options : verify));
  const prompt = vi.fn(async () => credential);
  return { call, prompt, outcome: passkeySignIn(new AbortController().signal, call as never, prompt) };
};

describe('the passkey button', () => {
  it('asks for options with no identifier and no body (B1) [red if: an address is sent before the prompt]', async () => {
    const r = run(answer(200), answer(200));
    expect(await r.outcome).toBe('signed-in');
    expect(r.call.mock.calls[0]).toEqual(['GET', '/passkey/generate-authenticate-options']);
  });
  it("the browser's own outcomes send nothing more (B2) [red if: a cancelled prompt is reported to the server]", async () => {
    const r = run(answer(200), answer(200), null);
    expect(await r.outcome).toBe('none');
    expect(r.call).toHaveBeenCalledTimes(1);
  });
  for (const [status, code, want] of [
    [401, 'passkey_not_accepted', 'refused'],
    [403, 'method_on_hold', 'held'],
    [429, undefined, 'limited'],
    [503, 'AUTH_BUSY', 'busy'],
    [500, undefined, 'fault'],
    [503, undefined, 'fault'],
    [401, undefined, 'fault'],
    [403, 'something_else', 'fault'],
    [0, undefined, 'fault'],
  ] as const)
    it(`${status} ${code ?? ''} reads as ${want} [red if: a fault reads as a refused passkey, or a refusal as another]`, async () => {
      expect(await run(answer(200), { ...answer(status, code), ok: false }).outcome).toBe(want);
    });
  it('a refused options call never opens the prompt [red if: the device is asked with no challenge]', async () => {
    const r = run(answer(429), answer(200));
    expect(await r.outcome).toBe('limited');
    expect(r.prompt).not.toHaveBeenCalled();
  });
});
