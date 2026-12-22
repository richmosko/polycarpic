// POLY-184 F13 (seceng build review, addendum at 91e66a64): pre-pr left selected tests/layers and top-level tests/infra readers off the not-run list because "lint runs them",
// but those lint steps are gated (`vitest run tests/layers` on layers||node, `-c tests/infra/vitest.config.ts` on image||ci). A reader is subtracted from the not-run
// list only when the step that covers it is PLANNED AS RUN for the keys, exactly as the tests/ci whole-suite step is (pre-pr-readers-covered.test.ts). Otherwise it is
// run by the reader step or named as not run. The left-to-CI list says `backup job`, never `image backup step`.
//   covering step for tests/layers/*            : a run step whose command is `pnpm exec vitest run tests/layers`
//   covering step for tests/infra/<top>.test.*  : a run step whose command is `pnpm exec vitest run -c tests/infra/vitest.config.ts`
// Stub pnpm records its arguments (exit 0); no container, no network. Runs alone:
//   pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/pre-pr-readers-lint-covered.test.ts --exclude '.claude/**'
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { ROOT } from './helpers.ts';

const SCRIPT = join(ROOT, 'infra', 'ci', 'pre-pr.mjs');
const LAYERS = 'tests/layers/y.test.ts';
const INFRA = 'tests/infra/x.test.ts';
const DB = 'tests/db/z.test.ts';
const CHANGED = 'infra/ops/lib/stack.py';

function setup() {
  const d = mkdtempSync(join(tmpdir(), 'poly184-f13-'));
  const git = (...a: string[]) => spawnSync('git', a, { cwd: d, encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 'a@b.c'); git('config', 'user.name', 'qa');
  for (const f of [LAYERS, INFRA, DB]) {
    mkdirSync(join(d, f.split('/').slice(0, -1).join('/')), { recursive: true });
    writeFileSync(join(d, f), "import { readFileSync } from 'node:fs';\nconst x = readFileSync('infra/ops/lib/stack.py', 'utf8');\n");
  }
  mkdirSync(join(d, 'scripts', 'layers'), { recursive: true }); // the real layers step runs this first, then vitest
  writeFileSync(join(d, 'scripts', 'layers', 'check.mjs'), '');
  mkdirSync(join(d, '.github', 'workflows'), { recursive: true });
  const step = (name: string, run: string, ifx: string) => ({ name, run, if: ifx });
  writeFileSync(join(d, '.github', 'workflows', 'ci.yml'), stringify({
    on: ['push'],
    jobs: {
      lint: { steps: [
        step('Layer map checks (criterion 6)', 'node scripts/layers/check.mjs\npnpm exec vitest run tests/layers\n', "needs.changes.outputs.layers == 'true' || needs.changes.outputs.node == 'true'"),
        step('Infra lint fixtures', 'pnpm exec vitest run -c tests/infra/vitest.config.ts', "needs.changes.outputs.image == 'true' || needs.changes.outputs.ci == 'true'"),
      ] },
      cairn: { steps: [{ name: 'x', run: 'true' }] },
      guard: { steps: [{ name: 'x', run: 'true' }] },
    },
  }));
  git('add', '-A'); git('commit', '-qm', 'x');
  const bin = mkdtempSync(join(tmpdir(), 'poly184-f13bin-'));
  const calls = join(bin, 'calls');
  writeFileSync(calls, '');
  writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\necho "$*" >> "${calls}"\nexit 0\n`);
  chmodSync(join(bin, 'pnpm'), 0o755);
  return { d, bin, calls };
}
function run(keys: string) {
  const s = setup();
  const r = spawnSync('node', [SCRIPT, '--repo', s.d, '--workflow', join(s.d, '.github', 'workflows', 'ci.yml'), '--keys', keys, '--cairn-run', 'false', '--changed', CHANGED],
    { cwd: s.d, encoding: 'utf8', env: { PATH: `${s.bin}:${process.env.PATH ?? ''}`, HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp', XDG_CACHE_HOME: mkdtempSync(join(tmpdir(), 'poly184-f13x-')) } });
  return { out: r.stdout ?? '', err: r.stderr ?? '', pnpm: readFileSync(s.calls, 'utf8').split('\n').filter(Boolean) };
}
/** The reader's own lines: the `NOT run` lines name files; a covering step's line names none. */
const notRun = (out: string) => out.split('\n').filter((l) => /NOT run/.test(l)).join('\n');
const ranByName = (pnpm: string[], f: string) => pnpm.some((c) => c.includes(f));
const ranByCover = (pnpm: string[], re: RegExp) => pnpm.some((c) => re.test(c));
const LAYERS_COVER = /^exec vitest run tests\/layers\s*$/;
const INFRA_COVER = /^exec vitest run -c tests\/infra\/vitest\.config\.ts\s*$/;

describe('F13: a selected reader is run, covered by a planned step, or named not run', () => {
  const selected = (r: ReturnType<typeof run>) => { for (const f of [LAYERS, INFRA, DB]) expect(r.out, `${f} is selected`).toContain(f); };
  it('--keys provision: no lint step covers tests/layers or tests/infra, so both are run by the reader step or named not run  [red if: "lint runs them" is assumed while the lint steps are skipped]', () => {
    const r = run('provision');
    selected(r);
    expect(ranByCover(r.pnpm, LAYERS_COVER) || ranByCover(r.pnpm, INFRA_COVER), 'the gated lint steps did not run').toBe(false);
    for (const f of [LAYERS, INFRA]) expect(notRun(r.out).includes(f) || ranByName(r.pnpm, f), `${f}: neither run nor named\n${r.out}`).toBe(true);
    expect(notRun(r.out), 'the database reader stays named').toContain(DB);
  });
  it('--keys node: the layers step is planned (covers tests/layers), the infra step is not (tests/infra is run or named)  [red if: both are subtracted]', () => {
    const r = run('node');
    expect(ranByCover(r.pnpm, LAYERS_COVER), 'layers step ran').toBe(true);
    expect(notRun(r.out), 'a covered file is not named as not run').not.toContain(LAYERS);
    expect(notRun(r.out).includes(INFRA) || ranByName(r.pnpm, INFRA), `${INFRA}: neither run nor named\n${r.out}`).toBe(true);
  });
  it('--keys ci: the infra step is planned, the layers step is not  [red if: both are subtracted]', () => {
    const r = run('ci');
    expect(ranByCover(r.pnpm, INFRA_COVER), 'infra step ran').toBe(true);
    expect(notRun(r.out), 'a covered file is not named as not run').not.toContain(INFRA);
    expect(notRun(r.out).includes(LAYERS) || ranByName(r.pnpm, LAYERS), `${LAYERS}: neither run nor named\n${r.out}`).toBe(true);
  });
  it('--keys layers,image: both covering steps are planned, neither file is named as not run, and neither is run a second time  [control: the subtraction still happens]', () => {
    const r = run('layers,image');
    expect(ranByCover(r.pnpm, LAYERS_COVER) && ranByCover(r.pnpm, INFRA_COVER)).toBe(true);
    expect(notRun(r.out)).not.toContain(LAYERS);
    expect(notRun(r.out)).not.toContain(INFRA);
    expect(ranByName(r.pnpm, LAYERS) || ranByName(r.pnpm, INFRA), 'not run twice').toBe(false);
  });
});

describe('F13: the left-to-CI list names the backup job', () => {
  it('--keys backup: `left to CI` says `backup job`, not `image backup step`  [red if: the wording describes the old shape]', () => {
    const r = run('backup');
    const line = r.out.split('\n').find((l) => /left to CI/.test(l)) ?? '';
    expect(line, r.out).toMatch(/\bbackup job\b/);
    expect(line).not.toMatch(/image backup step/);
  });
});
