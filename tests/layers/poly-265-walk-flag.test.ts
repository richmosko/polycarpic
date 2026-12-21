// POLY-265 (criterion 4): the walk-app option in apps/web/tests/e2e/serve.ts prints the MFA secret line only for an argument on its own
// command line. CI and deploy set environment variables and never pass arguments to this entry point, so none of them can switch it on.
// Security read F4 (process/cairn/reviews/POLY-265/security-read.md @ debb86b68): every tracked file is scanned, not a list of known routes.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const FLAG = '--print-mfa-secret';
const SERVE = 'apps/web/tests/e2e/serve.ts';
const SELF = 'tests/layers/poly-265-walk-flag.test.ts';
// Prose records (reviews, issue files, design docs) are read by people, never executed or passed as arguments. Scripts under those folders are scanned.
const PROSE = [/^(process\/cairn|docs)\/.*\.(md|html|pdf)$/];

// The files that may carry the flag literal, given the tracked file list and a reader. Exported shape kept local; the plant test calls it.
function carriers(files: string[], readOne: (p: string) => string): string[] {
  return files.filter((f) => !PROSE.some((re) => re.test(f))).filter((f) => {
    try {
      return readOne(f).includes(FLAG);
    } catch {
      return false; // a tracked path deleted in the working tree, or a submodule entry
    }
  });
}

function tracked(): string[] {
  const r = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ls-files failed: ${r.stderr}`);
  return r.stdout.split('\0').filter(Boolean);
}

describe('walk-app MFA secret option (POLY-265)', () => {
  it('serve.ts reads the flag from its argument list, never from the environment [red if: the option is an env variable]', () => {
    const src = read(SERVE);
    expect(src).toContain(`process.argv.includes('${FLAG}')`);
    const lines = src.split('\n').filter((l) => l.includes(FLAG));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l).not.toMatch(/process\.env/);
  });

  it('no tracked file but serve.ts and this test carries the flag [red if: a workflow, compose file, script, skill or config passes it]', () => {
    const files = tracked();
    expect(files.length).toBeGreaterThan(100); // the scan really ran over the tree
    expect(files).toContain(SERVE);
    expect(carriers(files, read).sort()).toEqual([SERVE, SELF].sort());
  });

  it('the scan sees a carrier in any route seceng named [red if: the scan skips a directory]', () => {
    const planted = ['process/cairn/reviews/X/run.sh', 'docs/DESIGN/styled-screens/js/a.js', 'infra/compose/x.yml', 'scripts/pre-pr.sh', 'packages/a/package.json', 'turbo.json', 'Dockerfile', '.claude/skills/x/SKILL.md', '.github/actions/a/action.yml'];
    const prose = ['process/cairn/reviews/X/note.md', 'docs/SECURITY/index.html'];
    const fake = (p: string) => (p === 'README.md' ? 'nothing' : `run: node serve.ts ${FLAG}`);
    expect(carriers([...planted, ...prose, 'README.md'], fake).sort()).toEqual([...planted].sort());
  });
});
