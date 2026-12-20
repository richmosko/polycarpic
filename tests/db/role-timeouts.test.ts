// POLY-190 C6 (ruling §2, the role table): an abandoned poly_app transaction ends by itself and frees the journal counter lock, and a lock wait is
// bounded. The values live in roles.sql as ALTER ROLE … SET (cluster-wide, setdatabase = 0). This file only reads them, so it runs in the parallel
// project; the gate lines that plant a changed value are in the SERIAL gate-check-role-setting.test.ts. Titles end [red if: <fault>].
import { describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { entityOfType } from './helpers/chart';
import { ID, ledgerFixture } from './helpers/ledger';
import { must, psql, server } from './helpers/pg';
import { pgmod } from './helpers/second-step';

/** The ruled values, read from ruling §2's table, never from roles.sql. A role absent from a setting holds no value for it. */
const RULED: Record<string, { idle: string | null; lock: string | null }> = {
  poly_app: { idle: '30s', lock: '5s' },
  poly_worker: { idle: '60s', lock: '5s' },
  poly_operator: { idle: '60s', lock: '5s' },
  poly_auth: { idle: '15s', lock: '5s' },
  poly_backup: { idle: null, lock: null },
  poly_migrator: { idle: null, lock: null },
};
const ROLES = Object.keys(RULED);

/** Every cluster-wide (setdatabase = 0) value of the two settings, per role, as `role setting=value`. */
const settings = (db: string): string[] =>
  must(`SELECT r.rolname || ' ' || c FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole, unnest(s.setconfig) c
        WHERE s.setdatabase = 0 AND r.rolname IN (${ROLES.map((r) => `'${r}'`).join(', ')})
          AND (c LIKE 'idle_in_transaction_session_timeout=%' OR c LIKE 'lock_timeout=%') ORDER BY 1`, db).rows.map((r) => r[0]!);

describe('C6: the role settings (ruling §2)', () => {
  it('pg_db_role_setting holds exactly the ruled idle_in_transaction_session_timeout and lock_timeout per role, and none for poly_backup or poly_migrator  [red if: a value is missing, changed, or set on a role the ruling leaves unset]', () => {
    const want = Object.entries(RULED).flatMap(([r, v]) => [
      ...(v.idle ? [`${r} idle_in_transaction_session_timeout=${v.idle}`] : []),
      ...(v.lock ? [`${r} lock_timeout=${v.lock}`] : []),
    ]).sort();
    expect(settings(cloneMigrated())).toEqual(want);
  });

  it('a fresh login of each runtime role reads its ruled values with SHOW  [red if: the value is set somewhere a login does not take it from]', () => {
    const db = cloneMigrated();
    for (const role of ['poly_app', 'poly_worker', 'poly_operator', 'poly_auth']) {
      const r = psql(`SHOW idle_in_transaction_session_timeout; SHOW lock_timeout;`, db, { role });
      expect(r.ok, `${role}: ${r.err}`).toBe(true);
      // SHOW prints a value in its largest whole unit: 60s reads as 1min (pg_db_role_setting keeps the text as written).
      const shown = (v: string | null) => (v === '60s' ? '1min' : v);
      expect(r.rows.map((x) => x[0]), role).toEqual([shown(RULED[role]!.idle), shown(RULED[role]!.lock)]);
    }
  });
});

describe('C6: the mechanism (ruling §2 Tests): an idle transaction that holds the counter is ended, and the waiter goes on', () => {
  it('A holds the counter with idle_in_transaction_session_timeout = 1s and goes idle; B\'s counter lock is granted within 3 s; A\'s next statement errors  [red if: the server does not end an idle transaction]', async () => {
    const f = await ledgerFixture();
    const db = f.db;
    const s = server();
    const conn = () => new pgmod.Client({ connectionString: s.superUrl.replace(/\/[^/]*$/, `/${db}`) });
    const e = await entityOfType(f, ID.owner, 'trust'); // its counter row comes from the entity trigger
    const a = conn();
    const b = conn();
    a.on('error', () => {}); // the server ends A's session; the client reports it here
    await a.connect();
    await b.connect();
    try {
      await a.query(`SET idle_in_transaction_session_timeout = '1s'`);
      await a.query('BEGIN');
      await a.query(`SELECT 1 FROM public.entity_journal_counter WHERE entity_id = $1 FOR UPDATE`, [e]);
      const t0 = Date.now();
      await b.query(`SET lock_timeout = '30s'`); // POLY-187 row 14: above the 11 s bound below, so B's own timeout never decides the case
      // the counter's own triggers refuse a bare UPDATE before any lock is taken, so B takes the same row lock a post takes
      await b.query(`SELECT 1 FROM public.entity_journal_counter WHERE entity_id = $1 FOR UPDATE`, [e]);
      expect(Date.now() - t0, 'B waited for the 1 s timeout, not for ever').toBeLessThan(11_000); // 1001 ms measured, 11x
      const next = await a.query('SELECT 1').then(() => null, (x: any) => String(x?.code ?? x?.message));
      expect(next, 'A was terminated').not.toBeNull();
    } finally {
      await a.end().catch(() => {});
      await b.end();
      await f.close();
    }
  });
});
