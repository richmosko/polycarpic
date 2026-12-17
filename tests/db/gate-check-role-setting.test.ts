// POLY-137 R4.2, R5.3 gate line 21: poly_auth's idle_in_transaction_session_timeout is 15 s. A role setting is CLUSTER-wide (pg_db_role_setting
// with setdatabase = 0), so a plant here changes it for every database and every parallel suite. This file therefore runs SERIAL, and each plant
// restores the setting in a finally, whatever the gate answered. Titles end [red if: ...].
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must, ROOT, server } from './helpers/pg';

const SCRIPT = join(ROOT, 'infra', 'postgres', 'gate-check.sh');
function gate(db: string) {
  const s = server();
  const cmd = s.container ? ['docker', 'exec', '-i', s.container, 'psql', '-U', 'postgres', '-d', db] : ['psql', s.superUrl.replace(/\/[^/]*$/, `/${db}`)];
  const r = spawnSync('sh', [SCRIPT, ...cmd], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
}
const RESTORE = `ALTER ROLE poly_auth SET idle_in_transaction_session_timeout = '15s'`;

describe('gate line 21: the role setting', () => {
  it('passes on the migrated schema (the setting is 15s) [red if: roles.sql does not set it]', () => {
    const g = gate(cloneMigrated());
    expect(g.out, g.err).toBe('gate: pass');
  });
  for (const [name, sql] of [
    ['reset', 'ALTER ROLE poly_auth RESET idle_in_transaction_session_timeout'],
    ['set to 30s', `ALTER ROLE poly_auth SET idle_in_transaction_session_timeout = '30s'`],
  ] as const) {
    it(`poly_auth's timeout ${name}: exit 1 and FAIL role poly_auth: idle_in_transaction_session_timeout is not 15s; the setting is restored after [red if: the gate does not read the role setting]`, () => {
      const db = cloneMigrated();
      try {
        must(sql, db);
        const g = gate(db);
        expect(g.code, g.out).toBe(1);
        expect(g.out).toContain('FAIL role poly_auth: idle_in_transaction_session_timeout is not 15s');
        expect(g.out).not.toContain('gate: pass');
      } finally {
        must(RESTORE, db);
      }
      expect(must(`SELECT count(*) FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole WHERE r.rolname = 'poly_auth' AND s.setdatabase = 0 AND 'idle_in_transaction_session_timeout=15s' = ANY (s.setconfig)`, db).rows[0]![0], 'restored').toBe('1');
    });
  }
});

// POLY-190 C6 (ruling §2 Gate-check): one line per role and value, beside step 21, in the same form. All seven new values are reset in one plant and
// the gate runs once (each line must be there, so a missing line shows by name). The settings are restored to exactly what they were before.
const C6: [string, string, string][] = [
  ['poly_app', 'idle_in_transaction_session_timeout', '30s'], ['poly_app', 'lock_timeout', '5s'],
  ['poly_worker', 'idle_in_transaction_session_timeout', '60s'], ['poly_worker', 'lock_timeout', '5s'],
  ['poly_operator', 'idle_in_transaction_session_timeout', '60s'], ['poly_operator', 'lock_timeout', '5s'],
  ['poly_auth', 'lock_timeout', '5s'],
];
describe('POLY-190 C6: the gate reads every ruled role timeout', () => {
  it('each of the seven values reset: exit 1 and one FAIL role <r>: <setting> is not <v> line per value; the settings are restored after  [red if: the gate does not read a value]', () => {
    const db = cloneMigrated();
    const before = new Map(C6.map(([r, k]) => [`${r} ${k}`, must(`SELECT coalesce((SELECT split_part(c, '=', 2) FROM pg_db_role_setting s JOIN pg_roles ro ON ro.oid = s.setrole, unnest(s.setconfig) c
      WHERE ro.rolname = '${r}' AND s.setdatabase = 0 AND c LIKE '${k}=%'), '-')`, db).rows[0]![0]!]));
    try {
      must(C6.map(([r, k]) => `ALTER ROLE ${r} RESET ${k};`).join('\n'), db);
      const g = gate(db);
      expect(g.code, g.out).toBe(1);
      for (const [r, k, v] of C6) expect(g.out, `${r} ${k}`).toContain(`FAIL role ${r}: ${k} is not ${v}`);
      expect(g.out).not.toContain('gate: pass');
    } finally {
      must(C6.map(([r, k]) => { const v = before.get(`${r} ${k}`)!; return v === '-' ? `ALTER ROLE ${r} RESET ${k};` : `ALTER ROLE ${r} SET ${k} = '${v}';`; }).join('\n'), db);
    }
  });
  it('a value set wrong (poly_app lock_timeout 6s) is a FAIL as a missing one is  [red if: the gate checks only that some value is set]', () => {
    const db = cloneMigrated();
    const was = must(`SELECT coalesce((SELECT split_part(c, '=', 2) FROM pg_db_role_setting s JOIN pg_roles ro ON ro.oid = s.setrole, unnest(s.setconfig) c
      WHERE ro.rolname = 'poly_app' AND s.setdatabase = 0 AND c LIKE 'lock_timeout=%'), '-')`, db).rows[0]![0]!;
    try {
      must(`ALTER ROLE poly_app SET lock_timeout = '6s'`, db);
      const g = gate(db);
      expect(g.code, g.out).toBe(1);
      expect(g.out).toContain('FAIL role poly_app: lock_timeout is not 5s');
    } finally {
      must(was === '-' ? 'ALTER ROLE poly_app RESET lock_timeout' : `ALTER ROLE poly_app SET lock_timeout = '${was}'`, db);
    }
  });
});
