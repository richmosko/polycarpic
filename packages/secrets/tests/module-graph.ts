// S9 / R4: a walk of the import graph from one entry file. Returns the set of resolved absolute file paths plus every bare specifier
// (a leaf: `node:fs`, `@hpke/core`, ...). Follows static imports, `import type`, `export * from`, `export {..} from`, `import()`,
// `import x = require()` (all through ts.preProcessFile) and `/// <reference path>` directives.
// The package's own name is not a leaf: `self` maps `@poly/secrets` and each `@poly/secrets/<sub>` to a source file, and the walk
// continues through it. An `@poly/secrets/...` specifier missing from `self` fails the walk.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';

export class UnresolvedImport extends Error {}
export type SelfMap = Map<string, string>;

const SELF = '@poly/secrets';

function resolveRelative(from: string, spec: string): string {
  const base = resolve(dirname(from), spec);
  // S9.3: `./open`, `./open.ts` and `./open.js` all land on open.ts.
  const stem = base.replace(/\.(?:ts|js|mts|mjs)$/, '');
  for (const candidate of [`${stem}.ts`, `${stem}/index.ts`]) if (existsSync(candidate)) return candidate;
  throw new UnresolvedImport(`cannot resolve ${spec} from ${from}`);
}

// The self map of a package directory, from the `exports` map of its package.json: { '.': './src/index.ts', './open': ... }.
export function selfMapOf(packageDir: string): SelfMap {
  const exportsMap = JSON.parse(readFileSync(resolve(packageDir, 'package.json'), 'utf8')).exports as Record<string, string>;
  return new Map(Object.entries(exportsMap).map(([k, v]) => [k === '.' ? SELF : `${SELF}/${k.slice(2)}`, resolve(packageDir, v)]));
}

export function walk(entry: string, self: SelfMap = new Map()): Set<string> {
  const seen = new Set<string>();
  const out = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    out.add(file);
    const info = ts.preProcessFile(readFileSync(file, 'utf8'), true, true);
    for (const imp of info.importedFiles) {
      const spec = imp.fileName;
      if (spec.startsWith('.')) visit(resolveRelative(file, spec));
      else if (spec === SELF || spec.startsWith(`${SELF}/`)) {
        const target = self.get(spec);
        if (!target) throw new UnresolvedImport(`${spec} is not in the self map (from ${file})`);
        visit(target);
      } else out.add(spec);
    }
    for (const ref of info.referencedFiles) visit(resolveRelative(file, ref.fileName));
  };
  visit(resolve(entry));
  return out;
}

const FORBIDDEN_BARE = ['fs', 'node:fs', 'fs/promises', 'node:fs/promises'];

// S9.2: what an index graph must not reach. `dir` is the directory holding index.ts, open.ts and keyring.ts.
export function forbiddenIn(graph: Set<string>, dir: string): string[] {
  const hits: string[] = [];
  for (const f of ['open.ts', 'keyring.ts']) if (graph.has(resolve(dir, f))) hits.push(f);
  for (const b of FORBIDDEN_BARE) if (graph.has(b)) hits.push(b);
  return hits;
}
