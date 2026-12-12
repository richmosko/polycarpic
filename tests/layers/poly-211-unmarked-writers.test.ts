// POLY-211f SC11: no non-test file under apps/web/src imports the unmarked ledger writers (only manual.ts and posting/write.ts call them), so a
// later route cannot open Q1's gap to every manager. The scanner is shown able to see each import shape on planted text.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BANNED = ['postEntry', 'postEntries', 'correctEntry', 'reverseEntry'];
/** The names a source text takes from '@poly/ledger': static, dynamic-destructured, and `import * as x` member use. `as` aliases read by source name. */
function importedFromLedger(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/import\s+(?!type\b)\{([^}]*)\}\s*from\s*['"]@poly\/ledger(?:\/[^'"]*)?['"]/g)) for (const part of m[1]!.split(',')) out.push(part.trim().split(/\s+as\s+/)[0]!.trim());
  for (const m of src.matchAll(/const\s*\{([^}]*)\}\s*=\s*await\s+import\(\s*['"]@poly\/ledger[^'"]*['"]\s*\)/g)) for (const part of m[1]!.split(',')) out.push(part.trim().split(/\s*:\s*/)[0]!);
  for (const m of src.matchAll(/import\s+\*\s+as\s+(\w+)\s+from\s*['"]@poly\/ledger['"]/g)) for (const b of BANNED) if (new RegExp(`\\b${m[1]}\\.${b}\\b`).test(src)) out.push(b);
  return out.filter(Boolean);
}
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const isTest = (f: string) => /\.(test|spec)\.[tj]s$/.test(f) || /[/\\]tests?[/\\]/.test(f);

describe('the unmarked writers stay out of the web', () => {
  it('the scan sees each banned name in each import shape  [red if: the scanner is blind]', () => {
    for (const b of BANNED) {
      expect(importedFromLedger(`import { ${b} } from '@poly/ledger';`)).toContain(b);
      expect(importedFromLedger(`import { x, ${b} as z } from "@poly/ledger";`)).toContain(b);
      expect(importedFromLedger(`const { ${b} } = await import('@poly/ledger');`)).toContain(b);
      expect(importedFromLedger(`import * as l from '@poly/ledger';\nl.${b}(tx);`)).toContain(b);
    }
    expect(importedFromLedger(`import { postManualEntry, chartTree } from '@poly/ledger';`)).toEqual(['postManualEntry', 'chartTree']);
  });
  it('no non-test file under apps/web/src imports postEntry, postEntries, correctEntry or reverseEntry from @poly/ledger', () => {
    const files = walk(join(root, 'apps/web/src')).filter((f) => /\.(ts|js|svelte)$/.test(f) && !isTest(f));
    expect(files.length).toBeGreaterThan(50);
    const hits = files.flatMap((f) => importedFromLedger(readFileSync(f, 'utf8')).filter((n) => BANNED.includes(n)).map((n) => `${f.slice(root.length + 1)}: ${n}`));
    expect(hits).toEqual([]);
  });
});
