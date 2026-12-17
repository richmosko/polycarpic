// The number of ledger triggers the drill's ledger check arms, read from the list the script itself reads (infra/backup/always-triggers.txt, POLY-190 C10:
// the one list the drill and the deploy gate share), so adding a trigger there changes the expected line without a typed number in a test.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lines = readFileSync(fileURLToPath(new URL('../../../infra/backup/always-triggers.txt', import.meta.url)), 'utf8').split('\n').filter(Boolean);
if (lines.length === 0) throw new Error('infra/backup/always-triggers.txt is empty');
export const TRIGGER_COUNT: number = lines.length;
/** POLY-223 Addendum 2 (A2.2): the entries with no `@n` tag, the ones a restore from before 0058 (58 migrations) must have armed. */
export const UNTAGGED_COUNT: number = lines.filter((e) => !e.includes('@')).length;
/** The entries a restore of an instance with `migs` migrations must have armed: untagged, or tagged at most `migs`. */
export const requiredAt = (migs: number): number => lines.filter((e) => !e.includes('@') || Number(e.split('@')[1]) <= migs).length;
/** The number of migration files in the checkout: what `drizzle.__drizzle_migrations` counts on a fully migrated stack. */
export const MIGRATIONS: number = readdirSync(fileURLToPath(new URL('../../../packages/db/migrations', import.meta.url))).filter((f) => /^\d{4}_.*\.sql$/.test(f)).length;
