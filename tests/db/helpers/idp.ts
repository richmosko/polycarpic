// POLY-88 (ruling @ f353842c R12): the Google and GitHub stand-ins. The ONE place a provider is faked; CI makes no real provider call.
// Plain TS with no vitest import: tests/db/helpers/auth-entry.ts (the e2e sign-in service) runs it under node.
//
// installIdp() replaces globalThis.fetch ONCE with a router and is never undone. HARNESS RULE (R8): call it BEFORE any auth instance is built
// (at a test file's top level, before boot()), so the deadline wrapper that createAuth installs wraps the router and covers the stand-ins.
// Never vi.stubGlobal('fetch') after createAuth in a provider test: that replaces the wrapper and the deadline is no longer under test.
//
// Stateless: the identity travels in the authorization `code` (codeFor), then in the access token the token endpoint hands out. So it works
// across processes (e2e) and with concurrent flows, and nothing has to be configured on the stand-in before a callback.
// A request to a provider host with a path that is not stubbed THROWS and is recorded in `unexpected`.
import { createHash } from 'node:crypto';

export type GhEmail = { email: string; primary: boolean; verified: boolean };
export type Identity = {
  /** Google: the ID token's `email`. GitHub: the primary verified address, unless `emails` is given. */
  email: string;
  /** Google only: the `email_verified` claim. Default true. 'absent' leaves the claim out; any other value is sent as is (e.g. the string "false"). */
  verified?: unknown;
  /** The provider's subject (Google `sub`, GitHub `id`). Default: derived from the email. */
  sub?: string;
  name?: string;
  /** GitHub only: the profile's public email (never proof). Default null. */
  profileEmail?: string | null;
  /** GitHub only: the /user/emails answer. Default: [email, primary, verified]. */
  emails?: GhEmail[];
  /** GitHub only: /user/emails answers this status. */
  emailsStatus?: number;
  /** The token endpoint answers an OAuth error. */
  tokenError?: boolean;
  /** The token call fails at once with a TimeoutError carrying this message, with no deadline having fired. */
  tokenThrows?: string;
  /** This call never answers (until its signal aborts). `-body`: the headers arrive and the body never ends. */
  hang?: 'token' | 'token-body' | 'user' | 'user-body' | 'emails' | 'emails-body';
};

export const PROVIDER_HOSTS = ['accounts.google.com', 'oauth2.googleapis.com', 'www.googleapis.com', 'github.com', 'api.github.com'];
/** A hanging call is released after this long even with no signal, so a build with no deadline fails an assertion instead of the suite. */
export const HANG_RELEASE_MS = 25_000;

export type Call = { at: number; method: string; url: string; headers: Record<string, string>; body: string; signal: boolean };
export type Idp = { calls: Call[]; unexpected: string[]; reset(): void };

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
const unb64 = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as Identity;
const subOf = (i: Identity) => i.sub ?? createHash('sha256').update(i.email).digest('hex').slice(0, 20);
const ghId = (i: Identity) => Number.parseInt(createHash('sha256').update(subOf(i)).digest('hex').slice(0, 10), 16);

/** The `account.account_id` BetterAuth stores for this identity (Google: `sub`; GitHub: the numeric id), for a seeded link. */
export const accountIdFor = (p: 'google' | 'github', i: Identity): string => (p === 'google' ? subOf(i) : String(ghId(i)));
/** The `code` the provider's consent page would send back for this identity. */
export const codeFor = (i: Identity): string => `qacode.${b64(i)}`;
const identityIn = (value: string, prefix: string): Identity => {
  if (!value.startsWith(`${prefix}.`)) throw new Error(`stand-in: expected a ${prefix} value`);
  return unb64(value.split('.')[1]!);
};
/** Every provider token the stand-in hands out for this identity (for the "never stored, never logged" checks). */
export const tokensOf = (i: Identity) => ({
  access: `qaat.${b64(i)}`,
  refresh: `qart.${b64(i)}`,
  id: ['{"alg":"none"}', JSON.stringify(googleClaims(i))].map((x) => Buffer.from(x).toString('base64url')).join('.') + '.',
});
function googleClaims(i: Identity): Record<string, unknown> {
  return {
    sub: subOf(i), email: i.email, name: i.name ?? 'Provider Person', picture: 'https://example.invalid/g.png', iss: 'https://accounts.google.com', aud: 'qa-google',
    ...(i.verified === 'absent' ? {} : { email_verified: i.verified === undefined ? true : i.verified }),
  };
}
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

function hang(signal: AbortSignal | null | undefined, headersFirst: boolean): Promise<Response> {
  const reason = () => signal?.reason ?? new DOMException('aborted', 'AbortError');
  const wait = (fail: (e: unknown) => void) => {
    const t = setTimeout(() => fail(new Error('stand-in: released a hanging call that no deadline ended')), HANG_RELEASE_MS);
    t.unref?.();
    const onAbort = () => { clearTimeout(t); fail(reason()); };
    if (signal?.aborted) onAbort(); else signal?.addEventListener('abort', onAbort, { once: true });
  };
  if (!headersFirst) return new Promise((_, reject) => wait(reject));
  const body = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"a":')); wait((e) => c.error(e)); } });
  return Promise.resolve(new Response(body, { headers: { 'content-type': 'application/json' } }));
}

async function answer(url: URL, method: string, headers: Headers, body: string, signal: AbortSignal | null | undefined): Promise<Response> {
  const at = `${url.hostname}${url.pathname}`;
  const stall = (i: Identity, step: 'token' | 'user' | 'emails'): Promise<Response> | null =>
    i.hang === step ? hang(signal, false) : i.hang === `${step}-body` ? hang(signal, true) : null;
  if (method === 'POST' && (at === 'oauth2.googleapis.com/token' || at === 'github.com/login/oauth/access_token')) {
    const code = new URLSearchParams(body).get('code') ?? '';
    const i = identityIn(code, 'qacode');
    const s = stall(i, 'token');
    if (s) return s;
    if (i.tokenThrows) throw new DOMException(i.tokenThrows, 'TimeoutError');
    if (i.tokenError) return json({ error: 'invalid_grant', error_description: 'qa: refused', echoed_code: code }, at.startsWith('github') ? 200 : 400);
    const t = tokensOf(i);
    return at.startsWith('github')
      ? json({ access_token: t.access, refresh_token: t.refresh, token_type: 'bearer', scope: 'read:user,user:email', expires_in: 28800, refresh_token_expires_in: 15000000 })
      : json({ access_token: t.access, refresh_token: t.refresh, id_token: t.id, token_type: 'Bearer', expires_in: 3600, scope: 'openid email profile' });
  }
  if (method === 'GET' && url.hostname === 'api.github.com' && (url.pathname === '/user' || url.pathname === '/user/emails')) {
    const i = identityIn((headers.get('authorization') ?? '').replace(/^bearer /i, ''), 'qaat');
    if (url.pathname === '/user') return stall(i, 'user') ?? json({ id: ghId(i), login: 'qa-gh', name: i.name ?? 'Provider Person', email: i.profileEmail ?? null, avatar_url: 'https://example.invalid/a.png' });
    const s = stall(i, 'emails');
    if (s) return s;
    if (i.emailsStatus) return json({ message: 'qa: refused' }, i.emailsStatus);
    return json(i.emails ?? [{ email: i.email, primary: true, verified: true }]);
  }
  throw new Error(`stand-in: no stub for ${method} ${at}; a test must not reach a real provider`);
}

export function installIdp(): Idp {
  const g = globalThis as { __polyIdp?: Idp };
  if (g.__polyIdp) return g.__polyIdp;
  const real = globalThis.fetch;
  const idp: Idp = { calls: [], unexpected: [], reset() { this.calls.length = 0; this.unexpected.length = 0; } };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = typeof input === 'object' && 'url' in input ? input : undefined;
    const url = new URL(req ? req.url : String(input));
    if (!PROVIDER_HOSTS.includes(url.hostname)) return real(input as never, init);
    const method = (init?.method ?? req?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers ?? req?.headers);
    const body = init?.body !== undefined && init.body !== null ? String(init.body) : req && method !== 'GET' ? await req.clone().text() : '';
    const signal = init?.signal ?? req?.signal;
    idp.calls.push({ at: Date.now(), method, url: url.href, headers: Object.fromEntries(headers), body, signal: Boolean(signal) });
    if (signal?.aborted) throw signal.reason;
    try {
      return await answer(url, method, headers, body, signal);
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('stand-in: no stub')) idp.unexpected.push(`${method} ${url.href}`);
      throw e;
    }
  }) as typeof fetch;
  g.__polyIdp = idp;
  return idp;
}
