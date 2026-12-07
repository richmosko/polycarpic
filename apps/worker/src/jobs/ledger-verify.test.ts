// POLY-109c: the weekly verifier job (architect-ruling.md §5.4; seceng H25–H27). The seam:
//   buildJobs({ mailer, origin, log, operatorAlertEmail }): has 'ledger.verify', every 7 days, run at start like every job
//   @poly/db/jobs  verifyTargets(): Promise<string[]>
//                  verifyChain(entityId): Promise<{ verdict: string; journalNumber: string | null; entries: number }>
// Titles end [red if: <mutation>].
import { inspect } from 'node:util';
import { sanitize } from '@poly/config/log';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Verdict = { verdict: string; journalNumber: string | null; entries: number };
const db = vi.hoisted(() => ({ verifyTargets: vi.fn(async (): Promise<string[]> => []), verifyChain: vi.fn(async (_id: string): Promise<any> => null) }));
vi.mock('../../../../packages/db/src/jobs.ts', () => db);

const A = '00000000-0000-4000-8000-0000000109a1';
const B = '00000000-0000-4000-8000-0000000109b2';
const C = '00000000-0000-4000-8000-0000000109c3';
const OPERATOR = 'ops@qa.test';
const SUBJECT = 'Polycarpic SEV1: ledger chain check failed';
const START = '2026-12-07T05:06:07.000Z';
const ok: Verdict = { verdict: 'ok', journalNumber: null, entries: 4 };

const logger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() });
const sink = () => { const sent: any[] = []; return { sent, send: vi.fn(async (m: any) => { sent.push(m); }) }; };
const verdicts = (by: Record<string, Verdict | Error>) => {
  db.verifyTargets.mockResolvedValue(Object.keys(by));
  db.verifyChain.mockImplementation(async (id: string) => { const v = by[id]!; if (v instanceof Error) throw v; return v; });
};
async function job(o: { mailer?: ReturnType<typeof sink>; log?: ReturnType<typeof logger> } = { mailer: sink() }) {
  const { buildJobs } = await import('./index.ts') as any;
  const jobs = buildJobs({ mailer: o.mailer, origin: 'https://app.qa.test', log: o.log ?? logger(), operatorAlertEmail: OPERATOR });
  const j = jobs.find((x: any) => x.name === 'ledger.verify');
  expect(j, 'buildJobs has ledger.verify').toBeDefined();
  return j;
}
const line = (log: ReturnType<typeof logger>) => [...log.info.mock.calls, ...log.warn.mock.calls, ...log.error.mock.calls].filter((c) => c[0] === 'ledger_verify.run');

beforeAll(async () => { await import('./index.ts'); }, 60_000);
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(START)); db.verifyTargets.mockReset(); db.verifyChain.mockReset(); });
afterEach(() => { vi.useRealTimers(); });

describe('the schedule entry', () => {
  it('runs every 7 days, under setInterval\'s cap, with or without a mailer  [red if: development has no verifier, or the interval is wrong]', async () => {
    for (const mailer of [sink(), undefined]) {
      const j = await job({ mailer });
      expect(j.everyMs).toBe(604_800_000);
      expect(j.everyMs).toBeLessThan(2 ** 31 - 1);
    }
  });
});

describe('one run', () => {
  it('every live entity is checked, one call each; all ok: the counts are logged and nobody is mailed  [red if: a clean run alerts, or an entity is skipped]', async () => {
    const log = logger();
    const mailer = sink();
    verdicts({ [A]: ok, [B]: ok, [C]: ok });
    await (await job({ mailer, log })).run();
    expect(db.verifyChain.mock.calls.map((c) => c[0])).toEqual([A, B, C]);
    expect(line(log).map((c) => c[1])).toEqual([{ live: 3, ok: 3, broken: 0, unreadable: 0 }]);
    expect(mailer.sent).toEqual([]);
  });
  it('the four counts pass the log allowlist (C-33)  [red if: the logger drops them and the run leaves no numbers]', () => {
    expect(sanitize({ live: 3, ok: 1, broken: 1, unreadable: 1 })).toEqual({ out: { live: 3, ok: 1, broken: 1, unreadable: 1 }, dropped: 0 });
  });
  it('a break and a call that throws: both counted, the others still checked, one operator mail  [red if: the first failure stops the run, or a throw counts as verified]', async () => {
    const log = logger();
    const mailer = sink();
    verdicts({ [A]: { verdict: 'hash_mismatch', journalNumber: '2', entries: 4 }, [B]: new Error('canceling statement due to statement timeout'), [C]: ok });
    await (await job({ mailer, log })).run();
    expect(db.verifyChain).toHaveBeenCalledTimes(3);
    expect(line(log).map((c) => c[1])).toEqual([{ live: 3, ok: 1, broken: 1, unreadable: 1 }]);
    expect(mailer.sent).toHaveLength(1);
    const m = mailer.sent[0];
    expect([m.to, m.subject, m.idempotencyKey]).toEqual([OPERATOR, SUBJECT, `ledger-verify-${START}`]);
    const about = (id: string) => m.text.split('\n').find((l: string) => l.includes(id)) ?? '';
    expect(about(A)).toMatch(/hash_mismatch/);
    expect(about(A)).toMatch(/\b2\b/);
    expect(about(B)).toMatch(/unreadable/);
    expect(m.text, 'an entity that passed is not listed').not.toContain(C);
  });
  it('an unreadable entity alone is a failed run: the operator is mailed (H25)  [red if: only a break alerts]', async () => {
    const mailer = sink();
    verdicts({ [A]: new Error('boom') });
    await (await job({ mailer })).run();
    expect(mailer.sent.map((m) => m.to)).toEqual([OPERATOR]);
  });
  it('the target list cannot be read: the run fails whole and the operator is mailed  [red if: a run that checked nothing counts as done]', async () => {
    const mailer = sink();
    db.verifyTargets.mockRejectedValue(new Error('permission denied for function verify_targets'));
    await expect((await job({ mailer })).run()).rejects.toThrow();
    expect(mailer.sent.map((m) => [m.to, m.subject])).toEqual([[OPERATOR, SUBJECT]]);
    expect(db.verifyChain).not.toHaveBeenCalled();
  });
  it('no mailer (development): a break is logged and nothing throws  [red if: a developer\'s worker crashes on a break]', async () => {
    const log = logger();
    verdicts({ [A]: { verdict: 'number_gap', journalNumber: '2', entries: 1 } });
    await (await job({ mailer: undefined, log })).run();
    expect(line(log).map((c) => c[1])).toEqual([{ live: 1, ok: 0, broken: 1, unreadable: 0 }]);
  });
  // H27: an error's text can carry ledger content (a driver quotes the failing row). The control proves the canary was there to leak.
  it('nothing from a failing call reaches the operator mail or a log line  [red if: the error message is mailed or logged]', async () => {
    const CANARY = 'qacanary109';
    const log = logger();
    const mailer = sink();
    const error = new Error(`Failing row contains (${CANARY}, 987654.3210).`);
    expect(error.message).toContain(CANARY);
    verdicts({ [A]: error });
    await (await job({ mailer, log })).run();
    const logged = inspect([log.info.mock.calls, log.warn.mock.calls, log.error.mock.calls, log.debug.mock.calls], { depth: 8 });
    expect(logged).toContain('ledger_verify.run');
    expect(logged).not.toContain(CANARY);
    expect(mailer.sent).toHaveLength(1);
    expect(inspect(mailer.sent)).not.toContain(CANARY);
  });
});
