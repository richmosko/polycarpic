// POLY-170 R4.4, R5 (seceng H17 to H20): the auth container under a sign-in burst, at the memory limits the compose files set.
//
// Runs on the box `1-first-deploy` made: the real staging compose, the job's image, Postgres, auth's pool and listener. For staging's limit and then
// prod's, each read from its compose file, on a fresh cgroup with swap pinned off: ROUNDS rounds, each sending waves of WAVE sign-ins at once
// (a wrong password for a seeded address, and unknown addresses), with the compose healthcheck command run back to back inside the auth container.
// The load is sent from the `web` container, so no driver is charged to auth's limit. The rounds reach past 30 s, when Docker's own first
// healthcheck runs, so the peak can include two healthchecks at once, which counts (seceng). It asserts:
//   - no OOM kill and no restart, and the container's final peak at least MARGIN under the limit;
//   - every answer 401 or the one busy 503, at least one of each; the healthcheck passing throughout; a correct sign-in 200 afterwards;
//   - after round BAND_ROUND, with the test's healthcheck beside every round so far and Docker's own not yet started, the peak's rise over idle
//     inside band.ts's band: two hashes ran at once, not one and not three.
// `anon` after each round is reported (H19), and on a kill the kernel's own account. Measured figures: process/cairn/reviews/POLY-170/.
//
// [red if: the cap is raised, removed or lowered to 1, a hash grows, the service or the health check grows, or a compose limit is lowered]
import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { BAND_ROUND, riseOutsideBand } from './band.ts';
import { IN_CI, ROOT, isRoot, log, missing, projectContainers, root, secret } from './harness.ts';

const gap = missing();
if (gap.length && IN_CI) throw new Error(`deploy-real: ${gap.join(', ')} missing in CI: T-real must run, not skip`);
const suite = gap.length ? describe.skip : describe;

const ORIGIN = 'https://staging.example.com';
const MIB = 1024 * 1024;
const MARGIN_MIB = 32; // seceng H18
const WAVE = 50;
const ROUNDS = 12; // with the settles, past 30 s on a fast runner too, so Docker's own first healthcheck can fall inside the load
const ROUND_MS = 1500;
const SETTLE_MS = 1000;
const DOCKER_FIRST_CHECK_S = 30; // compose's interval: Docker's own first check runs this long after the container starts
const BUSY_BODY = '{"code":"AUTH_BUSY","message":"AUTH_BUSY"}';

/** The `mem_limit` of the auth service in a compose file of this checkout, in MiB: the file itself, never a copy of its value. */
function composeLimit(file: 'staging' | 'prod'): number {
  const doc = parse(readFileSync(join(ROOT, 'infra', 'compose', `${file}.yml`), 'utf8'), { merge: true }) as { services: { auth: { mem_limit: string } } };
  const m = /^(\d+)([mg])$/.exec(String(doc.services.auth.mem_limit));
  if (!m) throw new Error(`${file}.yml: auth's mem_limit is not <n>m or <n>g`);
  return Number(m[1]) * (m[2] === 'g' ? 1024 : 1);
}

const nameOf = (service: string): string => { const c = projectContainers().find((x) => x.service === service); if (!c) throw new Error(`no ${service} container`); return c.name; };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const must = (r: { code: number; out: string; err: string }, what: string): string => { if (r.code !== 0) throw new Error(`${what}: exit ${r.code}: ${r.err.trim() || r.out.trim()}`); return r.out; };
const inspect = (name: string, format: string): string => must(root(['docker', 'inspect', '-f', format, name]), `inspect ${format}`).trim();
const sudo = (argv: string[]): [string, string[]] => (isRoot ? [argv[0]!, argv.slice(1)] : ['sudo', ['-n', ...argv]]);
const emit = (line: string): void => { log(line); console.log(line); };

/** The container's own cgroup, read from the host. null when the container has no running process (it was just killed). */
function cgroup(name: string): Record<string, number> | null {
  const script = `pid=$(docker inspect -f '{{.State.Pid}}' "$1"); [ "$pid" != 0 ] || exit 3
    cg=/sys/fs/cgroup$(sed -n 's/^0:://p' /proc/$pid/cgroup)
    for f in memory.max memory.swap.max memory.peak memory.current; do echo "$f $(cat $cg/$f)"; done
    sed 's/^/events./' $cg/memory.events
    grep -E '^(anon|file|kernel) ' $cg/memory.stat`;
  const r = root(['sh', '-c', script, 'sh', name]);
  if (r.code !== 0) return null;
  return Object.fromEntries(r.out.trim().split('\n').map((l) => { const [k, v] = l.split(' '); return [k!, Number(v)]; }));
}
const mib = (b: number | undefined): number => (b === undefined ? NaN : Math.round((b / MIB) * 10) / 10);

// In the web container: waves of `wave` sign-ins sent at once, one wave after another until the time is up. Every request has its own forwarded
// address (the limiter allows 5 a minute per address, and one address holds 2 places). Even requests: the seeded address with a wrong password.
// Odd: an unknown address. A 503 counts as `busy` only when it is the ruled answer exactly; any other is `503-other`.
const LOAD_JS = `
  const q = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
  const status = {}; let sent = 0, waves = 0;
  const one = async (i) => {
    const a = q.base + i;
    const ip = '10.' + ((a >> 16) & 255) + '.' + ((a >> 8) & 255) + '.' + (a & 255);
    let s;
    try {
      const r = await fetch('http://auth:3000/api/auth/sign-in/email', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', origin: q.origin, 'x-forwarded-for': ip }, body: JSON.stringify({ email: i % 2 ? 'nobody-' + a + '@example.test' : q.email, password: q.wrong }), signal: AbortSignal.timeout(15000) });
      const body = await r.text();
      s = String(r.status);
      if (r.status === 503) s = body === q.busy && r.headers.get('retry-after') === '2' && r.headers.get('cache-control') === 'no-store' && r.headers.get('content-type') === 'application/json' && r.headers.getSetCookie().length === 0 ? 'busy' : '503-other';
    } catch (e) { s = 'neterr'; await new Promise((x) => setTimeout(x, 200)); }
    status[s] = (status[s] || 0) + 1;
  };
  (async () => {
    const end = Date.now() + q.ms;
    while (Date.now() < end) { const from = sent; sent += q.wave; waves++; await Promise.all(Array.from({ length: q.wave }, (_, k) => one(from + k))); }
    process.stdout.write(JSON.stringify({ sent, waves, status }));
  })();
`;
const READY_JS = `(async () => { for (let i = 0; i < 150; i++) { try { const r = await fetch('http://auth:3000/api/auth/ok', { headers: { 'x-forwarded-for': '10.255.0.1' }, signal: AbortSignal.timeout(2000) }); if (r.status === 200) process.exit(0); } catch {} await new Promise((x) => setTimeout(x, 200)); } process.exit(1); })()`;
const SIGN_IN_JS = `
  const q = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
  fetch('http://auth:3000/api/auth/sign-in/email', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', origin: q.origin, 'x-forwarded-for': '10.255.0.2' }, body: JSON.stringify({ email: q.email, password: q.password }) }).then((r) => process.stdout.write(String(r.status)));
`;

interface Load { sent: number; waves: number; status: Record<string, number> }
let addressBase = 1;

function startLoad(web: string, email: string): Promise<Load> {
  const input = JSON.stringify({ wave: WAVE, ms: ROUND_MS, base: addressBase, origin: ORIGIN, email, busy: BUSY_BODY, wrong: 'not-the-' + 'password-of-anyone' });
  addressBase += 200_000;
  const child = spawn(...sudo(['docker', 'exec', '-i', web, 'node', '-e', LOAD_JS]), { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  child.stdin.end(input);
  return new Promise((resolve, reject) => child.once('close', (c) => (c === 0 ? resolve(JSON.parse(out) as Load) : reject(new Error(`load exit ${c}: ${err}`)))));
}

/**
 * How many of Docker's OWN healthchecks ran during [from, to], from the container's health log (our `docker exec` runs never appear there).
 * With ours running back to back, a round where this is not 0 had two healthcheck processes in the cgroup at once. -1 when the log is unread.
 */
function dockerChecksBetween(name: string, from: number, to: number): number {
  const r = root(['docker', 'inspect', '-f', '{{json .State.Health.Log}}', name]);
  if (r.code !== 0) return -1;
  const entries = (JSON.parse(r.out) ?? []) as { Start: string; End: string }[];
  return entries.filter((e) => Date.parse(e.Start) <= to && Date.parse(e.End) >= from).length;
}

/**
 * The state the band is read in: how old the running container is, and how many of Docker's own checks have been recorded since it started
 * (the log keeps entries from before a restart, so older ones are left out). -1 checks when the log is unread, which is not 0.
 */
function ownDockerChecksSoFar(name: string): { ageS: number; dockerChecks: number } {
  const r = root(['docker', 'inspect', '-f', '{{.State.StartedAt}}', name]);
  const started = r.code === 0 ? Date.parse(r.out.trim()) : NaN;
  const dockerChecks = Number.isFinite(started) ? dockerChecksBetween(name, started, Date.now()) : -1;
  return { ageS: Math.round((Date.now() - started) / 100) / 10, dockerChecks };
}

/** One command as a child that does not block the event loop; resolves with its exit code. */
function execAsync(argv: string[]): Promise<number> {
  const child = spawn(...sudo(argv), { stdio: 'ignore' });
  return new Promise((resolve) => child.once('close', (c) => resolve(c ?? 127)));
}

/** What the band is read from, after round BAND_ROUND: the rise, and the two facts that make it the single-healthcheck state. */
interface BandRead { rise: number; roundsWithOwnCheck: number; ageS: number; dockerChecks: number }
interface Sample {
  file: string; limit: number; rounds: number; killed: boolean; restarts: number; oomKill: number;
  idle: number; idleAnon: number; peakIdle: number; peak: number; anon: number[]; band: BandRead | null;
  sent: number; status: Record<string, number>; checks: number; checkFails: number; hashedPerSecond: number; afterStatus: string;
}

async function burst(file: 'staging' | 'prod', limit: number, healthcheck: string[], user: { email: string; password: string }): Promise<Sample> {
  const auth = nameOf('auth');
  const web = nameOf('web');
  must(root(['docker', 'update', '--memory', `${limit}m`, '--memory-swap', `${limit}m`, auth]), 'docker update');
  must(root(['docker', 'restart', auth], { timeout: 120_000 }), 'docker restart');
  must(root(['docker', 'exec', web, 'node', '-e', READY_JS], { timeout: 90_000 }), 'auth ready after the restart');
  await sleep(SETTLE_MS);
  const start = cgroup(auth);
  if (!start) throw new Error('no cgroup for auth at idle');
  // the sample counts only on the limit and swap setting it names
  if (start['memory.max'] !== limit * MIB || start['memory.swap.max'] !== 0) throw new Error(`limit not applied: memory.max ${start['memory.max']}, memory.swap.max ${start['memory.swap.max']}`);
  const restartsBefore = Number(inspect(auth, '{{.RestartCount}}'));

  const s: Sample = { file, limit, rounds: 0, killed: false, restarts: 0, oomKill: NaN, idle: mib(start['memory.current']), idleAnon: mib(start['anon']), peakIdle: mib(start['memory.peak']), peak: NaN, anon: [], band: null, sent: 0, status: {}, checks: 0, checkFails: 0, hashedPerSecond: 0, afterStatus: '' };
  let loadMs = 0;
  let roundsWithOwnCheck = 0;
  for (let round = 1; round <= ROUNDS && !s.killed; round++) {
    let done = false;
    let roundPassed = 0;
    const t0 = Date.now();
    const running = startLoad(web, user.email).finally(() => (done = true));
    running.catch(() => {}); // it is awaited below; this only keeps a rejection during the healthcheck loop from being reported as unhandled
    while (!done) {
      const code = await execAsync(['docker', 'exec', auth, ...healthcheck]);
      s.checks++;
      if (code !== 0) s.checkFails++;
      else roundPassed++;
    }
    const load = await running;
    const t1 = Date.now();
    loadMs += t1 - t0;
    const dockerOwn = dockerChecksBetween(auth, t0, t1);
    await sleep(SETTLE_MS);
    s.rounds = round;
    s.sent += load.sent;
    for (const [k, v] of Object.entries(load.status)) s.status[k] = (s.status[k] ?? 0) + v;
    s.restarts = Number(inspect(auth, '{{.RestartCount}}')) - restartsBefore;
    const now = cgroup(auth);
    s.killed = s.restarts > 0 || !now;
    // after a restart the cgroup is a new one: its numbers say nothing about the load
    if (!s.killed) {
      s.peak = mib(now!['memory.peak']);
      s.oomKill = now!['events.oom_kill']!;
      s.anon.push(mib(now!['anon']));
    }
    if (roundPassed > 0) roundsWithOwnCheck++;
    if (round === BAND_ROUND && !s.killed) {
      s.band = { rise: Math.round((s.peak - s.idle) * 10) / 10, roundsWithOwnCheck, ...ownDockerChecksSoFar(auth) };
      emit(`auth-memory-band ${JSON.stringify({ file, limit, ...s.band })}`);
    }
    emit(`auth-memory-round ${JSON.stringify({ file, limit, round, load, peak: s.peak, anon: s.anon.at(-1), killed: s.killed, oomKill: s.oomKill, ownChecksPassed: roundPassed, dockerOwnChecks: dockerOwn })}`);
    // the kernel's own account of an OOM kill, with the tasks that were in the cgroup (names and sizes only)
    if (s.killed) emit(`auth-memory-oom ${file} round ${round}\n${must(root(['sh', '-c', 'dmesg | grep -E "oom-kill|out of memory|Memory cgroup|\\\\[ *[0-9]+\\\\].* (node|runc[^ ]*)$|memory: usage" | tail -30 || true']), 'dmesg')}`);
  }
  // when Docker's own checks ran: the raw record behind each round's count
  emit(`auth-memory-health ${file} ${must(root(['docker', 'inspect', '-f', '{{.State.StartedAt}} {{json .State.Health.Log}}', auth]), 'health log').trim()}`);
  s.hashedPerSecond = Math.round(((s.status['401'] ?? 0) / (loadMs / 1000)) * 10) / 10;
  must(root(['docker', 'exec', web, 'node', '-e', READY_JS], { timeout: 90_000 }), 'auth answers after the burst');
  s.afterStatus = must(root(['docker', 'exec', '-i', web, 'node', '-e', SIGN_IN_JS], { input: JSON.stringify({ origin: ORIGIN, ...user }) }), 'sign-in after the burst').trim();
  return s;
}

suite('T-real 1d: auth keeps its memory limit under a sign-in burst (POLY-170)', () => {
  let original: { memory: string; swap: string } | null = null;

  afterAll(() => {
    if (!original) return;
    const auth = nameOf('auth');
    root(['docker', 'update', '--memory', original.memory, '--memory-swap', original.swap, auth]);
    root(['docker', 'restart', auth], { timeout: 120_000 });
    root(['docker', 'exec', nameOf('web'), 'node', '-e', READY_JS], { timeout: 90_000 });
  });

  it('bursts of sign-ins at staging\'s and at prod\'s compose limit: no OOM kill, no restart, 32 MiB spare at the peak, every answer 401 or the busy 503, and a correct sign-in 200 afterwards', async () => {
    const auth = nameOf('auth');
    original = { memory: inspect(auth, '{{.HostConfig.Memory}}'), swap: inspect(auth, '{{.HostConfig.MemorySwap}}') };
    const limits = { staging: composeLimit('staging'), prod: composeLimit('prod') };
    expect(Number(original.memory), 'the deployed container runs at the limit staging.yml sets').toBe(limits.staging * MIB);
    const test = JSON.parse(inspect(auth, '{{json .Config.Healthcheck.Test}}')) as string[];
    expect(test[0]).toBe('CMD');
    const healthcheck = test.slice(1);

    const host = must(root(['sh', '-c', 'uname -rm; grep -E "^(MemTotal|SwapTotal):" /proc/meminfo; docker version -f "docker {{.Server.Version}}"']), 'host facts').trim();
    emit(`## auth memory burst: ${host.replaceAll('\n', '; ')}; limits staging ${limits.staging}, prod ${limits.prod} MiB`);

    // one credential account, so that half the load runs verify; hashed by the image's own function before any sample (each sample restarts)
    const user = { email: `mem-${Date.now()}@example.test`, password: secret('auth-memory/user-password', 18) };
    const hashJs = `
      const { hashPassword } = await import('/app/packages/auth/node_modules/better-auth/dist/crypto/index.mjs');
      process.stdout.write(await hashPassword(await new Promise((r) => { let s = ''; process.stdin.on('data', (d) => (s += d)); process.stdin.on('end', () => r(s)); })));`;
    const hash = must(root(['docker', 'exec', '-i', auth, 'node', '--input-type=module', '-e', hashJs], { input: user.password }), 'hash').trim();
    const id = '1a3c8d2f-4e5b-4c6d-9f70-8192a3b4c5d6';
    const sql = `INSERT INTO public."user" (id, name, email, email_verified) VALUES ('${id}', 'Memory Burst', '${user.email}', true);
      INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${hash}');`;
    must(root(['docker', 'exec', '-i', nameOf('postgres'), 'psql', '-U', 'postgres', '-d', 'polycarpic', '-X', '-v', 'ON_ERROR_STOP=1'], { input: sql }), 'seed');

    const samples: Sample[] = [];
    for (const file of ['staging', 'prod'] as const) {
      const s = await burst(file, limits[file], healthcheck, user);
      samples.push(s);
      emit(`auth-memory-burst ${JSON.stringify(s)}`);
    }
    const rows = ['| compose file | limit | rounds | killed | peak | spare | idle | rise after round ' + BAND_ROUND + ' | anon after round 1 / last / max | requests | hashed answers a second |', '|---|---|---|---|---|---|---|---|---|---|---|'];
    for (const s of samples) rows.push(`| ${s.file} | ${s.limit} | ${s.rounds} | ${s.killed || s.oomKill > 0 ? 'yes' : 'no'} | ${s.peak} | ${Math.round((s.limit - s.peak) * 10) / 10} | ${s.idle} | ${s.band?.rise ?? '-'} | ${s.anon[0]} / ${s.anon.at(-1)} / ${Math.max(...s.anon)} | ${s.sent} | ${s.hashedPerSecond} |`);
    emit(`## auth memory burst (MiB)\n${rows.join('\n')}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### auth memory burst (MiB)\n\n${rows.join('\n')}\n`);

    // soft: every assertion is evaluated and reported for both limits, so one failure never hides another (the recorded no-cap run needs this)
    for (const s of samples) {
      const at = `${s.file}.yml's ${s.limit} MiB`;
      // the band, after round BAND_ROUND: valid only with the test's healthcheck beside every round so far and Docker's own not yet started
      const state = s.band && { roundsWithOwnCheck: s.band.roundsWithOwnCheck, dockerChecks: s.band.dockerChecks, beforeDockersFirst: s.band.ageS < DOCKER_FIRST_CHECK_S };
      expect.soft(state, `${at}: the state the band is read in after round ${BAND_ROUND} (${JSON.stringify(s.band)})`).toEqual({ roundsWithOwnCheck: BAND_ROUND, dockerChecks: 0, beforeDockersFirst: true });
      expect.soft(riseOutsideBand(s.band?.rise ?? NaN), `${at}: the rise over idle after round ${BAND_ROUND}`).toBeNull();
      expect.soft({ killed: s.killed, restarts: s.restarts, oomKill: s.oomKill }, `${at}: no OOM kill and no restart`).toEqual({ killed: false, restarts: 0, oomKill: 0 });
      expect.soft(s.rounds, `${at}: every round ran`).toBe(ROUNDS);
      expect.soft(Object.keys(s.status).sort(), `${at}: every answer is 401 or the ruled busy 503, and both happened: ${JSON.stringify(s.status)}`).toEqual(['401', 'busy']);
      expect.soft(s.limit - s.peak, `${at}: spare under the limit at the peak of ${s.peak} MiB`).toBeGreaterThanOrEqual(MARGIN_MIB);
      expect.soft({ checkFails: s.checkFails, ran: s.checks >= ROUNDS }, `${at}: the healthcheck ran in every round and never failed`).toEqual({ checkFails: 0, ran: true });
      expect.soft(s.afterStatus, `${at}: a correct sign-in after the burst`).toBe('200');
    }
  }, 12 * 60_000);
});
