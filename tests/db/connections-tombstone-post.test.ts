// POLY-194f: T8's last item and N28 (ruling.md §7): after an unlink a manager still posts a raw row of the connection, and the mapping stays editable.
// Built on the POLY-191 posting world; the connection is walked to unlinked as the revoke job leaves it. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/sql';
import { count, entriesOf, one, post, raw, rowRef, statusOf, world as baseWorld, debit, type World } from './helpers/posting';
import { api, connect, disconnect } from './helpers/web-api';
import { plantRange } from './helpers/feeds';
// POLY-220: raw rows on a mapped provider account are held until a feed covers their dates; these tests post them, so the world's account gets an open range from 2000 (what 0055's backfill gave a linked account).
const world = async (db: string): Promise<World> => { const w = await baseWorld(db); plantRange(db, w, { custodial: w.custodial, kind: 'backfilled', start: '2000-01-01', actor: null }); return w; };


let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

function tombstone(connection: string): void {
  // the unlink trigger ends the connection's feeds in the user's name (an ended version has an actor), as the route's session would
  must(`BEGIN; SET LOCAL session_replication_role = replica; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) SELECT pg_current_xact_id(), linked_by_user_id, NULL, 'session' FROM public.provider_connection WHERE id = '${connection}'; SET LOCAL session_replication_role = origin; UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${connection}'; COMMIT;`, db);
  must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${connection}'`, db);
  must(`DELETE FROM app.job_grant WHERE connection_id = '${connection}'`, db);
}

describe('N28: the rows of an unlinked connection stay postable', () => {
  it('a manager posts one raw row of the tombstoned connection: 200, an entry exists and the row is posted [red if: the unlink blocks posting, or hides the row]', async () => {
    const w = await world(db);
    const r = raw(w);
    tombstone(w.connection);
    expect(one(db, `SELECT state FROM public.provider_connection WHERE id = '${w.connection}'`)).toBe('unlinked');
    expect(statusOf(db, r.id), 'positive control: the row is still for review').toBe('unposted');
    const a = await post(w, w.manager, { rows: [rowRef(r)], lines: [debit(w.expenses, '84.20')] });
    expect(a.status, a.text).toBe(200);
    expect(statusOf(db, r.id)).toBe('posted');
    expect(entriesOf(db, w.e)).toBe(1);
    expect(count(db, `SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${w.connection}'`)).toBe(1);
  });
  it('S3: the mapping API stays open on an unlinked connection\'s accounts [red if: mapping is refused after an unlink]', async () => {
    const w = await world(db);
    tombstone(w.connection);
    const a = await api('PATCH', `/api/v1/entities/${w.e}/provider-accounts/${w.providerAccount}`, { handle: w.manager.handle, body: { custodialAccountId: w.custodial, feedStart: '2026-01-05' } });
    expect(a.status, a.text).toBe(200);
  });
});
