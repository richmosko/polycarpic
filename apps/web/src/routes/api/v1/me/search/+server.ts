// Header search (POLY-225 ruling §3, §4, §6 clarifications; seceng SC1, SC2, SC4, SC5, SC7). POST so the query never sits in a URL. In order:
// the body (closed, at most 1 KiB; anything off its shape or over the cap is 422 `bad_query`), the rate limit, an in-flight slot (waiting in
// memory, never on the pool), then one repeatable-read transaction. The client names no entity: the read searches app.visible_entities().
// One `search.done` line per request with the outcome, the status and the latency; never the query, a token, a count or an entity id, and
// no error body carries them either. A request that left the queue because its client gave up logs `outcome: 'aborted'` and no status.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { normalizeQuery, search } from '@poly/posting';
import { readCappedBody, refuse, reply, withHandle } from '../../../../../lib/api/respond.ts';
import { SEARCH_BODY_MAX, searchBody } from '../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../lib/server/rate-limit.ts';
import { SlotAborted, searchSlots } from '../../../../../lib/server/search-slots.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });
const Q_MIN = 2;
const Q_MAX = 100;

/** 57014: statement_timeout; 25P04: transaction_timeout (Postgres ends that session). Either is the search's time limit. */
const timedOut = (e: unknown): boolean => {
  const o = e as { code?: string; cause?: { code?: string } } | null;
  const code = o?.cause?.code ?? o?.code;
  return code === '57014' || code === '25P04';
};

type Outcome = 'ok' | 'refused' | 'error' | 'aborted';

export const POST: RequestHandler = async ({ locals, request }) => {
  const started = performance.now();
  let outcome: Outcome | undefined;
  const latency = () => Math.round(performance.now() - started);
  let res: Response;
  try {
    res = await withHandle(locals, async (handle) => {
      let body: { q: string; group?: 'accounts' | 'posted' | 'unposted' | undefined };
      try {
        body = await readCappedBody(request, searchBody, SEARCH_BODY_MAX);
      } catch (e) {
        if (e instanceof HttpError && (e.status === 400 || e.status === 413)) throw new HttpError(422, 'bad_query');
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
        if (e instanceof SlotAborted) {
          outcome = 'aborted';
          return refuse(503, 'busy');
        }
        throw e;
      }
      try {
        const answer = await withSession(handle, (tx) => search(tx, { q: body.q, group: body.group }), { isolation: 'repeatable read' });
        return reply(200, answer);
      } catch (e) {
        if (timedOut(e)) {
          outcome = 'error';
          return refuse(503, 'search_timeout');
        }
        throw e;
      } finally {
        release();
      }
    });
  } catch (e) {
    log.info('search.done', { outcome: 'error', status: 500, latency_ms: latency() });
    throw e;
  }
  if (outcome === 'aborted') log.info('search.done', { outcome, latency_ms: latency() });
  else log.info('search.done', { outcome: outcome ?? (res.status === 200 ? 'ok' : 'refused'), status: res.status, latency_ms: latency() });
  return res;
};
