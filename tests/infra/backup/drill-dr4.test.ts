// POLY-190 C1 (ruling §1 "Tests (qa)", seceng S1): DR4's restore point through REAL drills (each about 33 s). The set is the globalSetup's A with
// WAL then WALH: three segments, each closed by a switch after one heartbeat commit, so replay ends exactly on a segment boundary (PG 17 names the
// NEXT segment for that LSN; the drill takes lsn - 1). R is the last heartbeat's commit time (fixture `beat`, to the second).
// (b) "no journal entries, heartbeat only" is shown at the function level: DR4 reads no ledger row (tests/db/drill-restore-point.test.ts), and an
// empty ledger passes DR9 (tests/db/drill-ledger-check.test.ts). Titles end [red if: <fault>].
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Files, fixtures, plantObject, tsToMs } from './artifacts.ts';
import { type Laptop, laptop } from './laptop.ts';
import { APP_KEY, INSTANCE, KEY_ID, type Stack, attach, sh } from './stack.ts';
import { type Fake, attachFake } from './uploader.ts';

let s: Stack, fake: Fake, lap: Laptop;
let setupError: string | null = null;
let SET: Files = {}, WAL: Files = {}, WALH: Files = {}, WALBARE: Files = {};
let BEAT = '';
// One drill per case. laptop.ts stops a run at 240 s (+10 s to kill), and a case's work is synchronous, so vitest cannot cut it sooner: this
// limit sits just past the harness's stop, so a hung drill fails its own case with the harness's report and four cases cannot take the job.
const CASE_MS = 270_000;
let boxCred = '';

beforeAll(() => {
  try {
    s = attach(); fake = attachFake(); lap = laptop(s, fake);
    ({ A: SET, WAL, WALH, WALBARE, beat: BEAT } = fixtures());
    boxCred = join(lap.dir, 'box-credential');
    writeFileSync(boxCred, `${KEY_ID}\n${APP_KEY}\n`); chmodSync(boxCred, 0o600);
  } catch (e) { setupError = String((e as Error).message); }
});
afterAll(() => { if (lap) lap.cleanup(); if (fake) fake.reset(); });
beforeEach(() => { if (setupError) throw new Error(setupError); lap.resetLogs(); lap.setFdesetup(0); fake.reset(); });
afterEach(() => { const ids = lap.scratches(); if (ids.length) sh('docker', ['rm', '-f', '-v', ...ids]); });

const tsOf = (n: string) => /-(\d{8}T\d{6}Z)\.age$/.exec(n)![1]!;
const segOf = (n: string) => /-([0-9A-F]{24})\.age$/.exec(n)![1]!;
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
/** the WAL objects in segment order */
// The set also holds a base backup's `<seg>.<offset>.backup` object (upload.sh's re_wal admits it, `.partial` and `.history` too); only plain
// segments (`-<24 hex>.age`) are ordered, counted or deleted here. The drill's own LISTED_WAL also skips any name with a dot.
const SEGMENT = /-[0-9A-F]{24}\.age$/;
const ordered = (w: Files) => Object.keys(w).filter((n) => SEGMENT.test(n)).sort((a, b) => segOf(a).localeCompare(segOf(b)));
/** Plants the set and `wal`; returns each planted WAL object's fileId, by name. */
function plant(wal: Files): Record<string, string> {
  const up = tsToMs(tsOf(Object.keys(SET)[0]!)) + 60_000;
  for (const [n, b] of Object.entries(SET)) plantObject(fake, s.major, 'dump', n, b, up);
  return Object.fromEntries(Object.entries(wal).map(([n, b]) => [n, plantObject(fake, s.major, 'wal', n, b, up).fileId]));
}
/** The fileIds the drill downloaded, from the fake's own request log (b2_download_file_by_id?fileId=…). */
const downloaded = (): string[] => fake.log().flatMap((l) => { const m = /b2_download_file_by_id\?(?:.*&)?fileId=([^&\s]+)/.exec(l); return m ? [decodeURIComponent(m[1]!)] : []; });
const drill = (before: string) => lap.run('drill.sh', ['--identity', lap.identity, '--read-credential', lap.credential, '--bucket', 'poly-test-bucket', '--box-credential', boxCred, '--instance', INSTANCE, '--before', before]);
const dr4 = (out: string) => out.split('\n').flatMap((l) => { const m = /^(PASS|FAIL|SKIP) DR4 (.*)$/.exec(l); return m ? [{ kind: m[1]!, text: m[2]! }] : []; });
const R = () => tsToMs(BEAT.replace(/[-:]/g, ''));
const both = (): Files => ({ ...WAL }); // fixtures() WAL already holds WALBARE then WALH

describe('C1: DR4 on a real drill', () => {
  it('(a) the happy set, the last commit a heartbeat and replay ending on a segment boundary: PASS, the newest listed is the one replayed to, R before T  [red if: the boundary LSN is read as the next segment (part 8), or R is not the last commit]', () => {
    expect(ordered(WALH)).toHaveLength(3);
    plant(both());
    const newest = segOf(ordered(both()).pop()!);
    const T = iso(R() + 60_000);
    const r = drill(T);
    const d = dr4(r.out);
    expect(d, r.out.slice(-1500) + r.err.slice(-500)).toHaveLength(1);
    expect(d[0]).toEqual({ kind: 'PASS', text: expect.stringMatching(new RegExp(`^the base recovered through the WAL and promoted; the newest WAL chosen \\(${newest}\\) is the newest listed; it replayed to ${BEAT.slice(0, 16)}:\\d\\dZ \\((0|1) min before ${T}, --before; limit 10 min\\)$`)) });
  }, CASE_MS);
  it('(c) --before = R + W + 5 s on the same set: part 3, 11 min before, and the run still chose the planted set  [red if: part 3 is removed, or the window reads the upload time]', () => {
    const ids = plant(both());
    const newestName = ordered(both()).pop()!;
    const T = iso(R() + 605_000);
    const r = drill(T);
    const d = dr4(r.out);
    expect(d, r.out.slice(-1500)).toHaveLength(1);
    expect(d[0]!.kind).toBe('FAIL');
    expect(d[0]!.text).toMatch(new RegExp(`^it replayed to ${BEAT.slice(0, 16)}:\\d\\dZ, 11 min before ${T} \\(--before\\), beyond the 10-minute limit: recent WAL is missing, or the box committed nothing \\(heartbeat stopped\\)$`));
    // the run chose the planted set: the fake's log shows the drill downloading the newest planted segment
    expect(downloaded(), 'the newest planted WAL segment was downloaded').toContain(ids[newestName]);
  }, CASE_MS);
  it('(d) the base with only the WAL up to its own switch (a checkpoint and a switch, no commit after the base): part 5  [red if: R is read from the newest object\'s upload time or name]', () => {
    plant(WALBARE);
    const r = drill(iso(R() + 60_000));
    const d = dr4(r.out);
    expect(d, r.out.slice(-1500)).toHaveLength(1);
    expect(d[0]).toEqual({ kind: 'FAIL', text: 'it replayed no transaction, so the restore point cannot be read' });
  }, CASE_MS);
  it('(e) the happy set with a middle segment deleted: part 8, replay stopped before the newest listed  [red if: part 8 is removed (a WAL gap reads as a pass)]', () => {
    const all = both();
    const names = ordered(all);
    const gone = names[names.length - 2]!; // a middle one: not the newest
    delete all[gone];
    plant(all);
    const newest = segOf(names[names.length - 1]!);
    const r = drill(iso(R() + 60_000));
    const d = dr4(r.out);
    expect(d, r.out.slice(-1500)).toHaveLength(1);
    expect(d[0]!.kind).toBe('FAIL');
    expect(d[0]!.text).toContain(`, before the newest listed (${newest}): WAL is missing from the set`);
    expect(d[0]!.text).toMatch(/it stopped replaying in [0-9A-F]{24}, before the newest listed/);
  }, CASE_MS);
});
