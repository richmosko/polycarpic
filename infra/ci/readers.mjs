// POLY-184 A3: which test files read a changed file by name. Used by `node infra/ci/pre-pr.mjs --readers` and by pre-pr's own run; nothing in CI calls it
// (S9: CI's job filters stay in changes.mjs). A test file is a `*.test.ts|mjs|js` under <repo>/tests.
//   by name   its code holds a changed path, or that path's file name, as the whole content of a quoted literal, or a literal that ends in `/` plus either;
//   dynamic   it is a dynamic reader (readdirSync, globSync, glob, or a read call whose arguments hold a `+` or a `${`) AND a changed path is under infra/,
//             .github/ or is Dockerfile: the target cannot be read from the text, so the test is selected rather than skipped (S10, fail closed).
// Comments are dropped before the text is read, so a comment that names a file is not a read of it.
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

const TEST_FILE = /\.test\.(ts|mjs|js)$/;
const READ_CALL = /\b(?:readFileSync|existsSync|statSync|readFile)\s*\(/g;
const DIR_CALL = /\b(?:readdirSync|globSync|glob)\s*\(/;

/** The test files under <repo>/tests, repo-relative, sorted. */
export function listTests(repo) {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(join(dir, e.name), `${rel}/${e.name}`); }
      else if (TEST_FILE.test(e.name)) out.push(`${rel}/${e.name}`);
    }
  };
  try { walk(join(repo, 'tests'), 'tests'); } catch { /* no tests directory: nothing to select */ }
  return out.sort();
}

const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');

/** The whole contents of every quoted literal of the text. */
export function literals(text) {
  return [...text.matchAll(/'([^'\n\\]*)'|"([^"\n\\]*)"|`([^`\\]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');
}

/** The text between the parenthesis a read call opens and its match. */
function argsOf(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') { depth -= 1; if (depth === 0) return text.slice(open + 1, i); }
  }
  return text.slice(open + 1);
}

export function isDynamicReader(text) {
  if (DIR_CALL.test(text)) return true;
  for (const m of text.matchAll(READ_CALL)) {
    const args = argsOf(text, m.index + m[0].length - 1);
    if (args.includes('+') || args.includes('${')) return true;
  }
  return false;
}

const dynamicTrigger = (p) => p.startsWith('infra/') || p.startsWith('.github/') || p === 'Dockerfile';

export function namesChanged(text, changed) {
  const lits = literals(text);
  return changed.some((p) => {
    const names = [p, basename(p)];
    return lits.some((l) => names.some((n) => l === n || l.endsWith(`/${n}`)));
  });
}

/** Repo-relative test files that read a changed file by name, or are dynamic readers on a change under infra/, .github/ or Dockerfile. */
export function selectReaders(repo, changed) {
  const paths = changed.map((p) => p.trim()).filter(Boolean);
  if (paths.length === 0) return [];
  const dyn = paths.some(dynamicTrigger);
  return listTests(repo).filter((f) => {
    const text = stripComments(readFileSync(join(repo, f), 'utf8'));
    return namesChanged(text, paths) || (dyn && isDynamicReader(text));
  });
}
