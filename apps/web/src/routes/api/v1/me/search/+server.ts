// Header search (POLY-225 ruling §3, §4; seceng SC1, SC2, SC4, SC5, SC7). POST so the query never sits in a URL. In order: the body (closed,
// at most 1 KiB, anything off its shape 422 `bad_query`), the rate limit, an in-flight slot (waiting in memory, never on the pool), then one
// repeatable-read transaction. The client names no entity: the read searches app.visible_entities(). The log line carries the outcome, the
// status and the latency, never the query, a token, a count or an entity id; no error body carries them either.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { normalizeQuery, search, type SearchHooks } from '@poly/posting';
import { readCappedBody, refuse, reply, withHandle } from '../../../../../lib/api/respond.ts';
import { SEARCH_BODY_MAX, searchBody } from '../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../lib/server/rate-limit.ts';
import { SlotAborted, searchSlots } from '../../../../../lib/server/search-slots.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });
const Q_MIN = 2;
const Q_MAX = 100;

/** Test seam only (ruling §6, SC5): tests/db sets it in process to hold a search open or run past the limit. Production never sets it. */
export const searchHooks: SearchHooks = {};

/** 57014: statement_timeout; 25P04: transaction_timeout (Postgres ends the session). Either is the 3 s limit. */
const timedOut = (e: unknown): boolean => {
  const o = e as { code?: string; cause?: { code?: string } } | null;
  const code = o?.cause?.code ?? o?.code;
  return code === '57014' || code === '25P04';
};

export const POST: RequestHandler = ({ locals, request }) => {
  const started = performance.now();
  let timeout = false;
  const done = (res: Response): Response => {
    const outcome = res.status === 200 ? 'ok' : timeout ? 'error' : 'refused';
    log.info('search.done', { outcome, status: res.status, latency_ms: Math.round(performance.now() - started) });
    return res;
  };
  return withHandle(locals, async (handle) => {
    let body: { q: string; group?: 'accounts' | 'posted' | 'unposted' | undefined };
    try {
      body = await readCappedBody(request, searchBody, SEARCH_BODY_MAX);
    } catch (e) {
      if (e instanceof HttpError && e.status === 400) throw new HttpError(422, 'bad_query');
      throw e;
    }
    const length = [...normalizeQuery(body.q)].length;
    if (length < Q_MIN || length > Q_MAX) throw new HttpError(422, 'bad_query');
    limit('search', locals, request);
    let release: () => void;
    try {
      release = await searchSlots.acquire(locals.session?.user.id ?? '', request.signal);
    } catch (e) {
      // The client gave up while waiting: nothing ran, and nobody reads this answer.
      if (e instanceof SlotAborted) return refuse(503, 'busy');
      throw e;
    }
    try {
      const result = await withSession(handle, (tx) => search(tx, { q: body.q, group: body.group }, searchHooks), { isolation: 'repeatable read' });
      return reply(200, result);
    } catch (e) {
      if (timedOut(e)) {
        timeout = true;
        return refuse(503, 'search_timeout');
      }
      throw e;
    } finally {
      release();
    }
  }).then(done, (e: unknown) => {
    log.info('search.done', { outcome: 'error', status: 500, latency_ms: Math.round(performance.now() - started) });
    throw e;
  });
};
