// POLY-129: the /api/v1 test seam. A request goes through the real `handle` of apps/web/src/hooks.server.ts, and its `resolve`
// calls the matching export of the real +server.ts, on a real database as poly_app. Nothing of web or auth is mocked.
// Kit's own CSRF check sits before `handle` and is not here: the e2e spec covers the running server.
import { inspect } from 'node:util';
import { configure, close } from '../../../packages/db/src/startup.ts';
import { dbEnv } from './api.ts';
import { HANDLE_COOKIE, sessionWithHandle } from './handle.ts';
import { must } from './sql.ts';

export const ORIGIN = 'https://app.qa.test';

type Route = { id: string; re: RegExp; params: string[]; load: () => Promise<Record<string, unknown>> };
const route = (id: string, load: Route['load']): Route => {
  const params: string[] = [];
  const re = new RegExp(`^${id.replace(/\[(\w+)\]/g, (_, n: string) => { params.push(n); return '([^/]+)'; })}$`);
  return { id, re, params, load };
};
// Literal specifiers, so the module graph (and tests/ci/db-filter-imports) can see each one.
const TABLE: Route[] = [
  route('/api/v1/entities', () => import('../../../apps/web/src/routes/api/v1/entities/+server.ts')),
  // POLY-209: the chooser's reads; the literal chart-templates paths come before the [id] ones, as SvelteKit matches them.
  route('/api/v1/entities/chart-templates', () => import('../../../apps/web/src/routes/api/v1/entities/chart-templates/+server.ts')),
  route('/api/v1/entities/chart-templates/[key]', () => import('../../../apps/web/src/routes/api/v1/entities/chart-templates/[key]/+server.ts')),
  route('/api/v1/entities/[id]/copy-preview', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/copy-preview/+server.ts')),
  route('/api/v1/entities/[id]/members', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/members/+server.ts')),
  route('/api/v1/entities/[id]/members/[userId]', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/members/[userId]/+server.ts')),
  route('/api/v1/entities/[id]/invitations', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/invitations/+server.ts')),
  // POLY-220: the feed start (move and preview) and the held rows (ruling §5).
  route('/api/v1/entities/[id]/custodial-accounts/[ca]/feed-start', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/custodial-accounts/[ca]/feed-start/+server.ts')),
  route('/api/v1/entities/[id]/custodial-accounts/[ca]/held', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/custodial-accounts/[ca]/held/+server.ts')),
  // POLY-216: the possible-duplicate read (ruling §5).
  route('/api/v1/entities/[id]/custodial-accounts/[ca]/duplicates', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/custodial-accounts/[ca]/duplicates/+server.ts')),
  route('/api/v1/entities/[id]/custodial-accounts', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/custodial-accounts/+server.ts')),
  route('/api/v1/entities/[id]/connections', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/connections/+server.ts')),
  route('/api/v1/entities/[id]/connections/[cid]', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/connections/[cid]/+server.ts')),
  // POLY-204 ruling §3: Sync now, and the entity's import schedule.
  route('/api/v1/entities/[id]/connections/[cid]/sync', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/connections/[cid]/sync/+server.ts')),
  route('/api/v1/entities/[id]/import-schedule', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/import-schedule/+server.ts')),
  route('/api/v1/entities/[id]/provider-accounts/[pa]', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/provider-accounts/[pa]/+server.ts')),
  route('/api/v1/entities/[id]/offers', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/offers/+server.ts')),
  // POLY-191: the literal drafts paths come before the [rawTransactionId] one, as SvelteKit matches them.
  route('/api/v1/entities/[id]/drafts/post', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/drafts/post/+server.ts')),
  route('/api/v1/entities/[id]/drafts/post-selected', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/drafts/post-selected/+server.ts')),
  route('/api/v1/entities/[id]/drafts/[rawTransactionId]', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/drafts/[rawTransactionId]/+server.ts')),
  route('/api/v1/entities/[id]/rules/[ruleId]', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/rules/[ruleId]/+server.ts')),
  // POLY-65: the chart read, category create and rename, and the bank-category map (ruling §8, Addenda 4 and 7).
  route('/api/v1/entities/[id]/chart', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/chart/+server.ts')),
  route('/api/v1/entities/[id]/accounts', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/accounts/+server.ts')),
  route('/api/v1/entities/[id]/accounts/[accountId]', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/accounts/[accountId]/+server.ts')),
  // POLY-212: the move routes
  route('/api/v1/entities/[id]/accounts/[accountId]/move-preview', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/accounts/[accountId]/move-preview/+server.ts')),
  route('/api/v1/entities/[id]/accounts/[accountId]/move', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/accounts/[accountId]/move/+server.ts')),
  route('/api/v1/entities/[id]/provider-categories', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/provider-categories/+server.ts')),
  // POLY-110: export and re-check (arch-ruling R6, R7).
  route('/api/v1/entities/[id]/export', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/export/+server.ts')),
  route('/api/v1/entities/[id]/export/recheck', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/export/recheck/+server.ts')),
  // POLY-211: journal entries by hand and their correction (ruling §4).
  route('/api/v1/entities/[id]/journal-entries', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/journal-entries/+server.ts')),
  route('/api/v1/entities/[id]/journal-entries/combine', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/journal-entries/combine/+server.ts')), // POLY-223 §4
  route('/api/v1/entities/[id]/journal-entries/[entryId]/correct', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/journal-entries/[entryId]/correct/+server.ts')),
  route('/api/v1/entities/[id]/journal-entries/[entryId]/ungroup', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/journal-entries/[entryId]/ungroup/+server.ts')), // POLY-222 §5
  // POLY-206 (inventory §3.2, §3.4): one entry, and an account's register. After combine, which SvelteKit matches before [entryId].
  route('/api/v1/entities/[id]/journal-entries/[entryId]', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/journal-entries/[entryId]/+server.ts')),
  route('/api/v1/entities/[id]/accounts/[accountId]/register', () => import('../../../apps/web/src/routes/api/v1/entities/[id]/accounts/[accountId]/register/+server.ts')),
  route('/api/v1/invitations/[id]',() =>import('../../../apps/web/src/routes/api/v1/invitations/[id]/+server.ts')),
  route('/api/v1/me/search', () => import('../../../apps/web/src/routes/api/v1/me/search/+server.ts')), // POLY-225 §4
  route('/api/v1/me/notices', () => import('../../../apps/web/src/routes/api/v1/me/notices/+server.ts')),
  route('/api/v1/me/notices/read', () => import('../../../apps/web/src/routes/api/v1/me/notices/read/+server.ts')),
  route('/api/v1/me/offers',() => import('../../../apps/web/src/routes/api/v1/me/offers/+server.ts')),
  route('/api/v1/me/offers/lookup', () => import('../../../apps/web/src/routes/api/v1/me/offers/lookup/+server.ts')),
  route('/api/v1/me/offers/[id]/accept', () => import('../../../apps/web/src/routes/api/v1/me/offers/[id]/accept/+server.ts')),
  route('/api/v1/me/offers/[id]/decline', () => import('../../../apps/web/src/routes/api/v1/me/offers/[id]/decline/+server.ts')),
];

export function connect(db: string): void {
  configure({ app: dbEnv('poly_app', db), max: 4 });
}
export const disconnect = (): Promise<void> => close();

export type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
export type Opts = {
  /** The session handle cookie; omitted: signed out. */
  handle?: string;
  /** Sent as JSON. */
  body?: unknown;
  /** Sent as is, for non-JSON and malformed bodies. */
  raw?: string;
  /** Overrides; a null value removes the header. Changing methods default to a same-origin Origin, a body to application/json. */
  headers?: Record<string, string | null>;
  /** POLY-110: return the Response with its body unread (`response`), for a test that reads part of a stream or cancels it. */
  stream?: boolean;
  /** POLY-225 SC5: the request's abort signal, as a browser that gives up on a fetch sends it (request.signal). */
  signal?: AbortSignal;
};
export type Answer = { status: number; body: any; text: string; headers: Headers; response?: Response };

const addresses = new Map<string, string>();
const addressOf = (handle: string): string => {
  let a = addresses.get(handle);
  if (!a) { const k = addresses.size + 1; addresses.set(handle, (a = `10.${(k >> 16) & 255}.${(k >> 8) & 255}.${k & 255}`)); }
  return a;
};

let thrown: unknown;
/** The error the last request's route threw (undefined when it answered). */
export const lastThrown = (): unknown => thrown;

export async function api(method: Method, path: string, o: Opts = {}): Promise<Answer> {
  thrown = undefined;
  const url = new URL(path, ORIGIN);
  const sent = o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body));
  const headers = new Headers();
  // POLY-174 (ruling R3, seceng O6): the rate limits key on the client address, which Caddy sends as x-forwarded-for. Each session gets
  // its own here, so one test file does not spend another caller's bucket; a test of the limit names its own.
  headers.set('x-forwarded-for', addressOf(o.handle ?? ''));
  if (method !== 'GET') headers.set('origin', ORIGIN);
  if (sent !== undefined) headers.set('content-type', 'application/json');
  if (o.handle) headers.set('cookie', `${HANDLE_COOKIE}=${o.handle}`);
  for (const [k, v] of Object.entries(o.headers ?? {})) v === null ? headers.delete(k) : headers.set(k, v);

  const request = new Request(url, { method, headers, ...(sent === undefined ? {} : { body: sent }), ...(o.signal ? { signal: o.signal } : {}) });
  // Request adds a content type to a string body on its own; a removed one stays removed.
  if (o.headers && o.headers['content-type'] === null) request.headers.delete('content-type');

  const hit = TABLE.map((r) => ({ r, m: r.re.exec(url.pathname) })).find((x) => x.m);
  const params = hit ? Object.fromEntries(hit.r.params.map((n, i) => [n, decodeURIComponent(hit.m![i + 1]!)])) : {};
  const event = {
    url, request, params, route: { id: hit?.r.id ?? null }, locals: {} as Record<string, unknown>,
    cookies: { get: (n: string) => (n === HANDLE_COOKIE ? o.handle : undefined), set: () => {}, delete: () => {} },
    getClientAddress: () => '127.0.0.1', isDataRequest: false,
  };
  const resolve = async (): Promise<Response> => {
    if (!hit) return new Response('no route', { status: 404 });
    const mod = await hit.r.load();
    const fn = mod[method] as ((e: unknown) => Promise<Response>) | undefined;
    return fn ? fn(event) : new Response('no method', { status: 405 });
  };
  const { handle } = await import('../../../apps/web/src/hooks.server.ts');
  // Kit catches what a route throws and answers through handleError (a 500 with the fixed body, and a web.error line); handle alone does not, so this does.
  const res = await (handle as unknown as (a: unknown) => Promise<Response>)({ event, resolve }).catch(async (error: unknown) => {
    thrown = error;
    const { handleError } = await import('../../../apps/web/src/hooks.server.ts');
    const out = await (handleError as unknown as (i: unknown) => unknown)({ error, event, status: 500, message: 'Internal Error', kind: 'unknown' });
    return new Response(JSON.stringify(out), { status: 500, headers: { 'content-type': 'application/json' } });
  });
  if (o.stream) return { status: res.status, body: undefined, text: '', headers: res.headers, response: res };
  const text = await res.text();
  let body: unknown;
  try { body = text === '' ? null : JSON.parse(text); } catch { body = undefined; }
  return { status: res.status, body, text, headers: res.headers };
}

/** A refusal: the status AND exactly `{code}`, never storable. A failure prints what came back. */
export const refusal = (a: Answer): { status: number; body: unknown; cache: string | null } => ({ status: a.status, body: a.body ?? inspect(a.text), cache: a.headers.get('cache-control') });
export const refused = (status: number, code: string) => ({ status, body: { code }, cache: 'no-store' });

// ---------------------------------------------------------------------------- fixtures (superuser)
/** A user with a live session handle. `name` is what other members see. The first request gives them their own Person. */
export function signedIn(db: string, o: { enrolled?: boolean; name?: string } = {}): { id: string; handle: string; name: string } {
  const tag = Math.random().toString(36).slice(2, 10);
  const name = o.name ?? `User ${tag}`;
  const id = must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('${name.replace(/'/g, "''")}', 'api-${tag}@qa.test', true) RETURNING id`, db).rows[0]![0]!;
  if (o.enrolled !== false) must(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${id}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${id}'; COMMIT;`, db);
  // POLY-129 S13: lowering and removing need a fresh step-up; a fixture session carries one. A test of the refusal makes its own session.
  return { id, name, handle: sessionWithHandle(db, id, { fresh: true }).handle };
}
