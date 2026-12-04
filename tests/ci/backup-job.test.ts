// POLY-184 B1 option (a), with seceng's S17, S20 and S23: the backup, uploader, restore and drill container tests (384 s on the long run) leave the
// `image` job and run as their own job, in parallel. Contract (devops builds to it):
//   * job id `backup`, `needs: changes`, `if:` exactly `needs.changes.outputs.backup == 'true'` (no new condition), permissions exactly contents: read,
//     a timeout, its own checkout/Node/pnpm/install, the age + postgresql-client install before the step that runs tests/infra/vitest.backup.config.ts;
//   * `image` loses those two steps and nothing else: its job `if:` still names image, node and backup, and every remaining step's `if:` is none,
//     always(), or the image key it has today -- no check moved behind a condition it did not have (S20);
//   * `app` needs `backup` and the aggregate requires it (tests/ci/aggregate.test.ts), so a red backup suite still blocks the merge.
// Runs alone: pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/backup-job.test.ts --exclude '.claude/**'
import { describe, expect, it } from 'vitest';
import { needsOf, steps, wf, type Job } from './helpers.ts';

const w = wf('ci.yml');
const BACKUP_RUN = /vitest\.backup\.config\.ts/;
const runsBackup = (j: Job) => steps(j).some((s) => BACKUP_RUN.test(s.run ?? ''));
const image = w.jobs.image!;
const backup = w.jobs.backup;
const IF_OK = (i: string | undefined) => i === undefined || i === 'always()' || i === "needs.changes.outputs.image == 'true'";

describe('the image job no longer runs the backup suite, and no check in it gains a condition (S20)', () => {
  it('no step of the image job runs the backup config or installs age for it  [red if: the 384 s suite is still in the serial job]', () => {
    expect(runsBackup(image)).toBe(false);
    expect(steps(image).filter((s) => /apt-get install[^\n]*\bage\b/.test(s.run ?? ''))).toEqual([]);
  });
  it('the image job still runs on the image, node and backup keys  [red if: the job `if:` was narrowed]', () => {
    for (const k of ['image', 'node', 'backup']) expect(image.if ?? '', k).toContain(`needs.changes.outputs.${k} == 'true'`);
  });
  it('every remaining step has no `if:`, always(), or the image key it has today  [red if: a check was moved behind a condition it did not have]', () => {
    for (const s of steps(image)) expect(IF_OK(s.if), `${s.name}: ${s.if}`).toBe(true);
  });
  it('the checks the table of S20 names are all still steps of the image job (control: passes today and must keep passing)', () => {
    const text = steps(image).map((s) => s.run ?? '').join('\n');
    for (const re of [/image\.sh check polycarpic:ci/, /image\.sh scan polycarpic:ci/, /image\.sh scan polycarpic-postgres:ci/, /image\.sh scan polycarpic-caddy:ci/, /image\.sh scan polycarpic-tools:ci/, /vitest\.image\.config\.ts/, /age --version/, /--no-cache --pull -f infra\/backup\/tools\.Dockerfile/, /install-compose\.sh/, /docker compose version/])
      expect(text).toMatch(re);
  });
});

describe('the backup job (S17, S20, S23)', () => {
  it('exists, and it is the one job that runs the backup suite  [red if: the suite is not in a job of its own]', () => {
    expect(backup, 'a job `backup`').toBeDefined();
    expect(Object.entries(w.jobs).filter(([, j]) => runsBackup(j)).map(([id]) => id)).toEqual(['backup']);
  });
  it('needs changes only, `if:` is exactly the backup key, contents: read, a timeout  [red if: a new condition, a token or no timeout]', () => {
    expect(backup).toBeDefined();
    expect(needsOf(backup!)).toEqual(['changes']);
    expect(backup!.if).toBe("needs.changes.outputs.backup == 'true'");
    expect(backup!.permissions).toEqual({ contents: 'read' });
    expect(backup!['timeout-minutes']).toBeGreaterThan(0);
    expect(backup!['timeout-minutes']).toBeLessThanOrEqual(25);
  });
  it('checkout keeps no credentials; no step has an `if:`; no secret is read  [red if: the new runner holds a token it does not need]', () => {
    expect(backup).toBeDefined();
    const ss = steps(backup!);
    const co = ss.find((s) => /actions\/checkout/.test(s.uses ?? ''));
    expect(co?.with?.['persist-credentials']).toBe(false);
    for (const s of ss) expect(s.if === undefined || s.if === 'always()', `${s.name}: ${s.if}`).toBe(true);
    expect(JSON.stringify(backup)).not.toMatch(/secrets\./);
  });
  it('installs the workspace and age before the suite runs  [red if: the suite starts on an unset-up runner]', () => {
    expect(backup).toBeDefined();
    const ss = steps(backup!);
    const at = (re: RegExp) => ss.findIndex((s) => re.test(`${s.uses ?? ''} ${s.run ?? ''}`));
    const test = at(BACKUP_RUN);
    expect(test).toBeGreaterThan(-1);
    expect(at(/actions\/setup-node/)).toBeGreaterThan(-1);
    for (const re of [/pnpm install --frozen-lockfile/, /apt-get install[^\n]*\bage\b/]) {
      expect(at(re), String(re)).toBeGreaterThan(-1);
      expect(at(re), String(re)).toBeLessThan(test);
    }
    expect(ss.map((s) => s.run ?? '').join('\n')).toMatch(/postgresql-client/);
  });
  it('keeps the timing record and the CI-timing upload steps of the other jobs  [red if: the new job is invisible to the timing report]', () => {
    expect(backup).toBeDefined();
    const text = steps(backup!).map((s) => `${s.uses ?? ''} ${s.run ?? ''} ${JSON.stringify(s.env ?? {})}`).join('\n');
    expect(text).toMatch(/job-report\.mjs/);
    expect(text).toMatch(/JOB_NAME[^\n]*backup/);
    expect(text).toMatch(/upload-artifact/);
  });
  it('the `app` aggregate needs the backup job  [red if: a red backup suite does not block the merge]', () => {
    expect(needsOf(w.jobs.app!)).toContain('backup');
  });
});
