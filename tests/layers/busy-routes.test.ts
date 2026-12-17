// POLY-190 C6 (ruling §2 "55P03 is busy"; seceng A1). Pure: reads source files. Each route on the ruling's list imports isBusy from the one helper,
// so a write route that leaves it out is seen at review; and no app or package source changes the two timeouts the roles set (only the migrator,
// which layers.json already exempts, and the definers' function-level SET in migrations may). Titles end [red if: <fault>].
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = 'apps/web/src/routes/api/v1/entities/[id]';
/** Ruling §2's table, both locks, in its order. */
const ROUTES = [
  'journal-entries', 'journal-entries/[entryId]/correct', 'journal-entries/[entryId]/ungroup', 'journal-entries/combine', 'drafts/post', 'drafts/post-selected',
  'accounts/[accountId]', 'accounts/[accountId]/move',
  'accounts', 'drafts/[rawTransactionId]', 'rules/[ruleId]', 'provider-categories', 'provider-accounts/[pa]', 'custodial-accounts', 'custodial-accounts/[ca]/feed-start',
];
// Routes import by relative path, as every route file does (backend-190): '../…/lib/server/busy.ts'.
const IMPORT = /import \{ isBusy \} from '(\.\.\/)+lib\/server\/busy\.ts';/;

describe('C6: every route on the list tests isBusy', () => {
  it('the list has the ruling\'s fifteen routes, each a +server.ts that exists', () => {
    expect(ROUTES).toHaveLength(15);
    for (const r of ROUTES) expect(() => readFileSync(join(ROOT, BASE, r, '+server.ts')), r).not.toThrow();
  });
  it.each(ROUTES)('%s imports isBusy from lib/server/busy.ts and calls it  [red if: the route leaves the helper out]', (r) => {
    const s = readFileSync(join(ROOT, BASE, r, '+server.ts'), 'utf8');
    expect(s).toMatch(IMPORT);
    expect(s).toMatch(/\bisBusy\(/);
    expect(s).toMatch(/refuse\(409,\s*['"]busy['"]\)/);
  });
  it('apps/web/src/lib/server/busy.ts exports isBusy  [red if: the helper is missing]', () => {
    expect(readFileSync(join(ROOT, 'apps/web/src/lib/server/busy.ts'), 'utf8')).toMatch(/export\s+(const|function)\s+isBusy\b/);
  });
});

/** Every .ts and .svelte source under apps/ and packages/, tests and node_modules left out. */
function sources(): string[] {
  const out: string[] = [];
  for (const top of ['apps', 'packages']) {
    for (const p of readdirSync(join(ROOT, top), { recursive: true }) as string[]) {
      const parts = p.split(sep);
      if (parts.includes('node_modules') || parts.includes('build') || parts.includes('.svelte-kit') || parts.includes('dist') || parts.includes('migrations')) continue;
      if (!/\.(ts|svelte|js|mjs)$/.test(p) || /\.(test|spec)\.ts$/.test(p)) continue;
      out.push(relative(ROOT, join(ROOT, top, p)));
    }
  }
  return out;
}
describe('seceng A1: no source sets lock_timeout or idle_in_transaction_session_timeout', () => {
  it('only packages/db/src/migrate.ts names either setting in a SET or set_config  [red if: a route or package lifts the role\'s bound]', () => {
    const hits = sources().filter((f) => /\b(SET\s+(LOCAL\s+|SESSION\s+)?(lock_timeout|idle_in_transaction_session_timeout)|set_config\(\s*['"](lock_timeout|idle_in_transaction_session_timeout))/i.test(readFileSync(join(ROOT, f), 'utf8')));
    expect(hits).toEqual(['packages/db/src/migrate.ts']);
  });
});
