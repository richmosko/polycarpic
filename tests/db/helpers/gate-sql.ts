// POLY-190 C10: gate-check.sql reads the trigger list as the psql variable :'always_triggers' (gate-check.sh binds it from
// infra/backup/always-triggers.txt, @n tags stripped, space-joined). A test that runs the SQL text itself, inside its own transaction,
// gets the same list bound here as a literal, so the gate it runs is the one the script runs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './pg';

/** The list as gate-check.sh binds it. */
export const alwaysTriggers = (): string =>
  readFileSync(join(ROOT, 'infra', 'backup', 'always-triggers.txt'), 'utf8').trim().split('\n').map((l) => l.replace(/@[0-9]+$/, '')).join(' ');

/** gate-check.sql with :'always_triggers' replaced by the list as a quoted literal. */
export const gateSql = (): string =>
  readFileSync(join(ROOT, 'infra', 'postgres', 'gate-check.sql'), 'utf8').replaceAll(":'always_triggers'", `'${alwaysTriggers()}'`);
