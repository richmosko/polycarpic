// The number of ledger triggers the drill's ledger check arms, read from the list the script itself loops over (LEDGER_TRIGGERS in infra/backup/restore-lib.sh),
// so adding a trigger there changes the expected line without a typed number in a test.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const text = readFileSync(fileURLToPath(new URL('../../../infra/backup/restore-lib.sh', import.meta.url)), 'utf8');
const m = /^LEDGER_TRIGGERS='([^']*)'/m.exec(text);
if (!m) throw new Error('LEDGER_TRIGGERS not found in infra/backup/restore-lib.sh');
export const TRIGGER_COUNT: number = m[1]!.trim().split(/\s+/).length;
/** POLY-223 Addendum 2 (A2.2): the entries with no `@n` tag, the ones a restore from before 0058 (58 migrations) must have armed. */
export const UNTAGGED_COUNT: number = m[1]!.trim().split(/\s+/).filter((e) => !e.includes('@')).length;
/** The number of migration files in the checkout: what `drizzle.__drizzle_migrations` counts on a fully migrated stack. */
export const MIGRATIONS: number = readdirSync(fileURLToPath(new URL('../../../packages/db/migrations', import.meta.url))).filter((f) => /^\d{4}_.*\.sql$/.test(f)).length;
