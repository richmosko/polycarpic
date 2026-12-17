// POLY-190 C2 to C4: restore-lib.sh's `ledger_check <dump|base> <container>` sourced and run against a clone on this harness's stock Postgres
// (LEDGER_DB names the clone), with a `docker` shim that fails or filters calls picked by their `/* <tag> */`. Used by drill-ledger-check.
// QA_DRILL_INFRA (tests only) points a run at another checkout's infra/ to show the cases red on a parent sha.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { cloneMigrated } from './api';
import { fedWorld } from './feeds';
import { postedImport } from './import-correct';
import { must, ROOT, server, sh } from './pg';
import { world } from './posting';
import { closeSql } from './sql';
import { connect, disconnect } from './web-api';

export const INFRA = process.env.QA_DRILL_INFRA ?? join(ROOT, 'infra');
export const MIGS = join(dirname(INFRA), 'packages', 'db', 'migrations');
const realDocker = sh('bash', ['-c', 'command -v docker']).out.trim();
let dir = '';
let shim = '';
/** A clone with two entities, each with a posted import entry; and, when asked, a clone with entities, accounts and counters but no entry. */
export const dbs = { base: '', empty: '' };

export async function setupLedgerCheck(o: { empty?: boolean } = {}): Promise<void> {
  dir = mkdtempSync(join(tmpdir(), 'poly190-l-'));
  shim = join(dir, 'shim');
  mkdirSync(shim);
  // QA_TAG: the tags of the calls to touch (space-separated); each call that carries one writes that tag to QA_FIRED. QA_MODE fail: a psql error
  // (exit 2, "simulated failure" on stderr); QA_MODE filter: the real answer passed through QA_FILTER (a sed program).
  writeFileSync(join(shim, 'docker'), `#!/bin/bash
for t in $QA_TAG; do
  if [[ "$*" == *"/* $t */"* ]]; then
    echo "$t" >> "$QA_FIRED"
    case "$QA_MODE" in
      fail) echo 'psql: simulated failure' >&2; exit 2 ;;
      filter) "$QA_DOCKER" "$@" | sed "$QA_FILTER"; exit 0 ;;
    esac
  fi
done
exec "$QA_DOCKER" "$@"
`, { mode: 0o755 });
  dbs.base = cloneMigrated();
  connect(dbs.base);
  for (let i = 0; i < 2; i++) await postedImport(await fedWorld(dbs.base), 2); // a feed range over the rows' day, so the import posts
  disconnect();
  if (o.empty) {
    dbs.empty = cloneMigrated(); // ruling §1 case (b)
    connect(dbs.empty);
    await world(dbs.empty);
    disconnect();
  }
  // copy() takes `base` as a template, which needs no other session on it: the web-api pool and the sql helper's worker are closed
  await closeSql();
}
export const teardownLedgerCheck = () => { if (dir) rmSync(dir, { recursive: true, force: true }); };

/** An infra tree: backup/ is INFRA's (or a copy with one text of restore-lib.sh replaced), and ../packages/db/migrations holds `files`. */
export function tree(files?: string[], plant?: [string, string]): string {
  const t = mkdtempSync(join(dir, 'tree-'));
  mkdirSync(join(t, 'infra'));
  if (!plant) symlinkSync(join(INFRA, 'backup'), join(t, 'infra', 'backup'));
  else {
    const b = join(t, 'infra', 'backup');
    mkdirSync(b);
    for (const f of readdirSync(join(INFRA, 'backup'))) if (f !== 'restore-lib.sh') symlinkSync(join(INFRA, 'backup', f), join(b, f));
    const lib = readFileSync(join(INFRA, 'backup', 'restore-lib.sh'), 'utf8');
    if (!lib.includes(plant[0])) throw new Error(`plant text not in restore-lib.sh: ${plant[0]}`); // a plant that changes nothing tests nothing
    writeFileSync(join(b, 'restore-lib.sh'), lib.replace(plant[0], plant[1]));
  }
  const m = join(t, 'packages', 'db', 'migrations');
  mkdirSync(m, { recursive: true });
  for (const f of files ?? readdirSync(MIGS).filter((x) => /^\d{4}_.*\.sql$/.test(x))) copyFileSync(join(MIGS, f), join(m, f));
  return join(t, 'infra');
}
let full = '';
const fullTree = () => (full ||= tree());

/** sh, without blocking: the cases run concurrently, since each ledger_check is some twenty `docker exec psql` calls and mostly waits. */
function shAsync(cmd: string, args: string[]): Promise<{ code: number; out: string; err: string }> {
  return new Promise((res) => {
    const c = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    c.stdout.on('data', (d) => (out += d));
    c.stderr.on('data', (d) => (err += d));
    c.on('error', (e) => { err += String(e); });
    c.on('close', (code) => res({ code: code ?? 127, out, err }));
  });
}

export type Run = { kind?: string; text: string; lines: number; fired: boolean; tags: string[]; err: string };
export async function check(db: string, o: { inst?: 'dump' | 'base'; tag?: string; mode?: 'fail' | 'filter'; filter?: string; here?: string } = {}): Promise<Run> {
  const fired = join(dir, `fired-${Math.random().toString(36).slice(2)}`);
  const script = `HERE='${o.here ?? fullTree()}'; . "$HERE/backup/restore-lib.sh"; set +e; res() { printf '%s %s %s\\n' "$1" "$2" "$3"; }; LEDGER_DB='${db}' ledger_check ${o.inst ?? 'dump'} '${server().container}'`;
  const r = await shAsync('env', [`PATH=${shim}:${process.env.PATH}`, `QA_DOCKER=${realDocker}`, `QA_FIRED=${fired}`, `QA_TAG=${o.tag ?? ''}`, `QA_MODE=${o.mode ?? ''}`, `QA_FILTER=${o.filter ?? ''}`, 'bash', '-c', script]);
  const all = r.out.split('\n').filter((l) => /^(PASS|FAIL|SKIP) DR9 /.test(l));
  const m = /^(PASS|FAIL|SKIP) DR9 (.*)$/m.exec(r.out);
  const tags = existsSync(fired) ? [...new Set(readFileSync(fired, 'utf8').trim().split('\n'))].sort() : [];
  return { kind: m?.[1], text: m?.[2] ?? '', lines: all.length, fired: tags.length > 0, tags, err: r.err };
}
export const copy = (): string => {
  const db = `${dbs.base}_c${Math.random().toString(36).slice(2, 8)}`;
  must(`CREATE DATABASE "${db}" TEMPLATE "${dbs.base}"`, 'postgres');
  return db;
};
export const NEWEST = /; newest entry \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/;
/** Tombstone `e` as the purge does (ledger-seed.ts's seed-T): purged_at set, then `extra` run as poly_purge, which the append-only triggers admit
 *  on a tombstone. Replica mode leaves the foreign keys out, so a plant may keep lines whose entries are gone. */
export const tombstone = (db: string, e: string, extra = '') => must(`SET session_replication_role = replica;
  UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${e}';
  SET ROLE poly_purge; ${extra}`, db);
export const entities = (db: string) => must(`SELECT entity_id FROM public.entity_journal_counter WHERE last_number > 0 ORDER BY entity_id`, db).rows.map((r) => r[0]!);
