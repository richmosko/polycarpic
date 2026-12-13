// POLY-194f: T8's last item and N28 (ruling.md §7): after an unlink a manager still posts a raw row of the connection, and the mapping stays editable.
// Built on the POLY-191 posting world; the connection is walked to unlinked as the revoke job leaves it. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/sql';
import { count, entriesOf, one, post, raw, rowRef, statusOf, world, debit } from './helpers/posting';
import { api, connect, disconnect } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

function tombstone(connection: string): void {
  must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${connection}'`, db);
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
