// TEMPORARY (POLY-170f, ruling R5): the uncapped amd64 memory baseline of the auth container. It runs once, before the cap merges, and is
// then removed; the standing check is the ruled burst file. It measures, it does not judge the margin: an OOM kill here is a result.
//
// Runs on the box `1-first-deploy` made (the real staging compose, the job's image, Postgres, auth's pool and listener). The load is sent from
// the `web` container to http://auth:3000, so no driver is charged to auth's memory limit. Each sample is a fresh cgroup (`docker restart`),
// with the limit set by `docker update` and swap pinned off. Two phases of N requests in flight: A without the healthcheck, B with the
// compose healthcheck command run back to back inside the auth container. `memory.peak` is a lifetime maximum, so peak after B includes A.
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { IN_CI, isRoot, log, missing, projectContainers, putRoot, root, secret } from './harness.ts';

const gap = missing();
if (gap.length && IN_CI) throw new Error(`deploy-real: ${gap.join(', ')} missing in CI: T-real must run, not skip`);
const suite = gap.length ? describe.skip : describe;

const ORIGIN = 'https://staging.example.com';
const MIB = 1024 * 1024;
const RUNS = 5;
const CONFIGS: { limit: number; levels: number[] }[] = [
  { limit: 1024, levels: [1, 2, 3, 4] },
  { limit: 192, levels: [1, 2] },
  { limit: 256, levels: [1, 2] },
];
const PHASE_MS = 3000;
const BUDGET_MS = 8.5 * 60_000; // no new sample after this: the job has 15 minutes, and every sample taken is already in the log

const nameOf = (service: string): string => { const c = projectContainers().find((x) => x.service === service); if (!c) throw new Error(`no ${service} container`); return c.name; };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const must = (r: { code: number; out: string; err: string }, what: string): string => { if (r.code !== 0) throw new Error(`${what}: exit ${r.code}: ${r.err.trim() || r.out.trim()}`); return r.out; };
const inspect = (name: string, format: string): string => must(root(['docker', 'inspect', '-f', format, name]), `inspect ${format}`).trim();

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

// In the web container: `n` workers, each sending sign-ins one after another until the time is up, so at most n are in flight. Every request has
// its own forwarded address (the limiter allows 5 a minute per address). Even requests: the seeded address with a wrong password. Odd: unknown.
const LOAD_JS = `
  const q = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
  const status = {}; let sent = 0, inFlight = 0, maxInFlight = 0;
  const end = Date.now() + q.ms;
  const worker = async () => {
    while (Date.now() < end) {
      const i = sent++, a = q.base + i;
      const ip = '10.' + ((a >> 16) & 255) + '.' + ((a >> 8) & 255) + '.' + (a & 255);
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      let s;
      try {
        const r = await fetch('http://auth:3000/api/auth/sign-in/email', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', origin: q.origin, 'x-forwarded-for': ip }, body: JSON.stringify({ email: i % 2 ? 'nobody-' + a + '@example.test' : q.email, password: q.wrong }), signal: AbortSignal.timeout(15000) });
        await r.arrayBuffer(); s = String(r.status);
      } catch (e) { s = 'neterr'; await new Promise((x) => setTimeout(x, 200)); }
      inFlight--; status[s] = (status[s] || 0) + 1;
    }
  };
  Promise.all(Array.from({ length: q.n }, worker)).then(() => process.stdout.write(JSON.stringify({ sent, maxInFlight, status })));
`;
const READY_JS = `(async () => { for (let i = 0; i < 150; i++) { try { const r = await fetch('http://auth:3000/api/auth/ok', { headers: { 'x-forwarded-for': '10.255.0.1' }, signal: AbortSignal.timeout(2000) }); if (r.status === 200) process.exit(0); } catch {} await new Promise((x) => setTimeout(x, 200)); } process.exit(1); })()`;

interface Load { sent: number; maxInFlight: number; status: Record<string, number> }
let addressBase = 1;
let email = '';

function startLoad(web: string, n: number): Promise<Load> {
  const input = JSON.stringify({ n, ms: PHASE_MS, base: addressBase, origin: ORIGIN, email, wrong: 'not-the-' + 'password-of-anyone' });
  addressBase += 5000;
  const argv = ['docker', 'exec', '-i', web, 'node', '-e', LOAD_JS];
  const child = spawn(isRoot ? argv[0]! : 'sudo', isRoot ? argv.slice(1) : ['-n', ...argv], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  child.stdin.end(input);
  return new Promise((resolve, reject) => child.once('close', (c) => (c === 0 ? resolve(JSON.parse(out) as Load) : reject(new Error(`load exit ${c}: ${err}`)))));
}

/** One command as a child that does not block the event loop; resolves with its exit code. */
function execAsync(argv: string[]): Promise<number> {
  const child = spawn(isRoot ? argv[0]! : 'sudo', isRoot ? argv.slice(1) : ['-n', ...argv], { stdio: 'ignore' });
  return new Promise((resolve) => child.once('close', (c) => resolve(c ?? 127)));
}

interface Sample {
  limit: number; level: number; run: number; killed: boolean; restarts: number; oomKill: number;
  idle: number; idleAnon: number; peakIdle: number; peakA: number; peakB: number; anonAfter: number;
  sent: number; maxInFlight: number; status: Record<string, number>; checks: number; checkFails: number;
}

async function sample(limit: number, level: number, run: number, healthcheck: string[]): Promise<Sample> {
  const auth = nameOf('auth');
  const web = nameOf('web');
  must(root(['docker', 'update', '--memory', `${limit}m`, '--memory-swap', `${limit}m`, auth]), 'docker update');
  must(root(['docker', 'restart', auth], { timeout: 120_000 }), 'docker restart');
  must(root(['docker', 'exec', web, 'node', '-e', READY_JS], { timeout: 90_000 }), 'auth ready after the restart');
  await sleep(1500);
  const start = cgroup(auth);
  if (!start) throw new Error('no cgroup for auth at idle');
  // the sample counts only on the limit and swap setting it names
  if (start['memory.max'] !== limit * MIB || start['memory.swap.max'] !== 0) throw new Error(`limit not applied: memory.max ${start['memory.max']}, memory.swap.max ${start['memory.swap.max']}`);
  const restartsBefore = Number(inspect(auth, '{{.RestartCount}}'));

  const a = await startLoad(web, level);
  const afterA = cgroup(auth);
  let checks = 0;
  let checkFails = 0;
  let done = false;
  const bp = startLoad(web, level).finally(() => (done = true));
  while (!done) {
    const code = await execAsync(['docker', 'exec', auth, ...healthcheck]);
    checks++;
    if (code !== 0) checkFails++;
  }
  const b = await bp;
  await sleep(2000);
  const end = cgroup(auth);
  const restarts = Number(inspect(auth, '{{.RestartCount}}')) - restartsBefore;
  const killed = restarts > 0 || !end;
  const status: Record<string, number> = { ...a.status };
  for (const [k, v] of Object.entries(b.status)) status[k] = (status[k] ?? 0) + v;
  // after a restart the cgroup is a new one: its numbers say nothing about the load, so a killed sample carries none
  const live = killed ? undefined : end!;
  return {
    limit, level, run, killed, restarts, oomKill: live ? live['events.oom_kill']! : NaN,
    idle: mib(start['memory.current']), idleAnon: mib(start['anon']), peakIdle: mib(start['memory.peak']),
    peakA: killed ? NaN : mib(afterA?.['memory.peak']), peakB: mib(live?.['memory.peak']), anonAfter: mib(live?.['anon']),
    sent: a.sent + b.sent, maxInFlight: Math.max(a.maxInFlight, b.maxInFlight), status, checks, checkFails,
  };
}

suite('POLY-170f TEMPORARY: the uncapped memory baseline of auth', () => {
  let original: { memory: string; swap: string } | null = null;
  const samples: Sample[] = [];

  afterAll(() => {
    if (!original) return;
    const auth = nameOf('auth');
    root(['docker', 'update', '--memory', original.memory, '--memory-swap', original.swap, auth]);
    root(['docker', 'restart', auth], { timeout: 120_000 });
    root(['docker', 'exec', nameOf('web'), 'node', '-e', READY_JS], { timeout: 90_000 });
  });

  it('measures peak memory at 1 to 4 sign-ins in flight at 1g, and at 1 and 2 at 192m and 256m, on fresh containers', async () => {
    const auth = nameOf('auth');
    original = { memory: inspect(auth, '{{.HostConfig.Memory}}'), swap: inspect(auth, '{{.HostConfig.MemorySwap}}') };
    const test = JSON.parse(inspect(auth, '{{json .Config.Healthcheck.Test}}')) as string[];
    expect(test[0]).toBe('CMD');
    const healthcheck = test.slice(1);

    const host = must(root(['sh', '-c', 'uname -rm; grep -E "^(MemTotal|SwapTotal):" /proc/meminfo; docker version -f "docker {{.Server.Version}}"']), 'host facts').trim();
    const emit = (line: string) => { log(line); console.log(line); };
    emit(`## POLY-170f baseline: host\n${host}\ncompose limit ${Number(original.memory) / MIB} MiB, memory-swap ${Number(original.swap) / MIB} MiB; node ${must(root(['docker', 'exec', auth, 'node', '--version']), 'node version').trim()}`);

    // one credential account, so that half the load runs verify; hashed by the image's own function before any sample (each sample restarts)
    email = `mem-${Date.now()}@example.test`;
    const password = secret('auth-memory/user-password', 18);
    const hashJs = `
      const { hashPassword } = await import('/app/packages/auth/node_modules/better-auth/dist/crypto/index.mjs');
      process.stdout.write(await hashPassword(await new Promise((r) => { let s = ''; process.stdin.on('data', (d) => (s += d)); process.stdin.on('end', () => r(s)); })));`;
    const hash = must(root(['docker', 'exec', '-i', auth, 'node', '--input-type=module', '-e', hashJs], { input: password }), 'hash').trim();
    const id = '1a3c8d2f-4e5b-4c6d-9f70-8192a3b4c5d6';
    const sql = `INSERT INTO public."user" (id, name, email, email_verified) VALUES ('${id}', 'Memory Baseline', '${email}', true);
      INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${id}', 'credential', '${id}', '${hash}');`;
    must(root(['docker', 'exec', '-i', nameOf('postgres'), 'psql', '-U', 'postgres', '-d', 'polycarpic', '-X', '-v', 'ON_ERROR_STOP=1'], { input: sql }), 'seed');

    const t0 = Date.now();
    // round by round across every configuration, so a run cut by the budget still has samples of each
    rounds: for (let run = 1; run <= RUNS; run++) {
      for (const c of CONFIGS) {
        for (const level of c.levels) {
          if (Date.now() - t0 > BUDGET_MS) break rounds;
          const s = await sample(c.limit, level, run, healthcheck);
          samples.push(s);
          emit(`auth-memory-sample ${JSON.stringify(s)}`);
        }
      }
    }

    const rows = ['| limit | in flight | samples | killed | max peak, no healthcheck | max peak, healthcheck | max anon after | max idle |', '|---|---|---|---|---|---|---|---|'];
    const top = (xs: number[]): string => { const f = xs.filter((x) => !Number.isNaN(x)); return f.length ? String(Math.max(...f)) : '-'; };
    for (const c of CONFIGS) {
      for (const level of c.levels) {
        const g = samples.filter((s) => s.limit === c.limit && s.level === level);
        rows.push(`| ${c.limit} | ${level} | ${g.length} | ${g.filter((s) => s.killed || s.oomKill > 0).length} | ${top(g.map((s) => s.peakA))} | ${top(g.map((s) => s.peakB))} | ${top(g.map((s) => s.anonAfter))} | ${top(g.map((s) => s.idle))} |`);
      }
    }
    const table = rows.join('\n');
    emit(`## POLY-170f baseline (MiB), ${samples.length} samples in ${Math.round((Date.now() - t0) / 1000)} s\n${table}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### auth memory baseline (MiB)\n\n${table}\n`);
    putRoot('/run/poly-deploy-real/auth-memory.json', JSON.stringify(samples), '0600');

    // the controls: the numbers mean something only if the load was what it says
    expect(samples.length, 'every configuration was sampled at least once').toBeGreaterThanOrEqual(CONFIGS.reduce((n, c) => n + c.levels.length, 0));
    for (const s of samples.filter((x) => !x.killed)) {
      expect(Object.keys(s.status), `limit ${s.limit} level ${s.level} run ${s.run}: every answer is 401`).toEqual(['401']);
      expect(s.maxInFlight).toBe(s.level);
      expect(s.checks - s.checkFails, 'the healthcheck ran during phase B').toBeGreaterThanOrEqual(1);
    }
    expect(samples.filter((s) => s.limit === 1024 && (s.killed || s.oomKill > 0)), 'no kill at 1g').toEqual([]);
    const at = (level: number) => Math.max(...samples.filter((s) => s.limit === 1024 && s.level === level).map((s) => s.peakA));
    expect(at(4) - at(1), 'four in flight hashed at once: the peak rose well above one in flight').toBeGreaterThan(40);
  }, 12 * 60_000);
});
