// POLY-196 parser sandbox, the running container (test-plan.md §3 P1-P15; security-conditions.md SC3, SC4, SC5, SC11, SC12). Image job only:
// needs a Docker daemon and the app image built from this tree (POLY_APP_TEST_IMAGE, default polycarpic:ci).
// The container's flags are staging.yml's `parser` service as Compose renders it, translated one key to one `docker run` flag; each plant edits
// one flag and the probe must see the property change (a probe that cannot fail proves nothing). The socket directory is a named volume
// prepared as provision prepares the box's (owner parser uid, group worker gid, 2750 setgid).
// Residue (SC5) and OOM (SC12) use a test child script through serve()'s tests-only `childScript` option; the shipped entrypoint takes none.
// Memory: the largest valid input is parsed in a fresh container per round, and memory.peak, memory.swap.peak and pids.peak are printed
// as `parser-memory {json}` lines; the image job copies them to its summary (process/cairn/reviews/POLY-196/memory.md).
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = join(dirname(new URL(import.meta.url).pathname), '..', '..', '..');
const IMG = process.env.POLY_APP_TEST_IMAGE ?? 'polycarpic:ci';
const TAG = `poly196qa${process.pid}`;
const PARSER_UID = '10108';
const WORKER_GID = '10102';
const SOCK = '/run/parser/parser.sock';
const made = { containers: [] as string[], volumes: [] as string[] };

function sh(args: string[], o: { input?: string | Buffer; timeout?: number } = {}) {
  const r = spawnSync('docker', args, { input: o.input, timeout: o.timeout ?? 120_000, maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status ?? 127, out: (r.stdout ?? Buffer.alloc(0)).toString('utf8').trim(), err: (r.stderr ?? Buffer.alloc(0)).toString('utf8') + (r.error ? String(r.error) : '') };
}
const must = (args: string[], o: { input?: string | Buffer } = {}) => {
  const r = sh(args, o);
  if (r.code !== 0) throw new Error(`docker ${args.slice(0, 3).join(' ')} failed (${r.code}): ${r.err.slice(-600)}`);
  return r.out;
};

// ---- the rendered service, as flags ----
type Svc = Record<string, any>;
function rendered(): Svc {
  const d = '@sha256:';
  const env = { ...process.env, POLY_POSTGRES_IMAGE: 'x' + d + 'a'.repeat(64), POLY_APP_IMAGE: 'x' + d + '1'.repeat(64), POLY_TOOLS_IMAGE: 'x' + d + '2'.repeat(64), POLY_CADDY_IMAGE: 'x' + d + '3'.repeat(64), POLY_BIND_ADDR: '127.0.0.1' };
  const r = spawnSync('docker', ['compose', '-f', join(ROOT, 'infra', 'compose', 'staging.yml'), 'config', '--no-env-resolution', '--format', 'json'], { encoding: 'utf8', env });
  if (r.status !== 0) throw new Error(`compose config failed: ${r.stderr}`);
  return JSON.parse(r.stdout).services.parser;
}
const KNOWN = new Set(['restart', 'cap_drop', 'cpus', 'command', 'entrypoint', 'environment', 'image', 'ipc', 'mem_limit', 'memswap_limit', 'network_mode', 'pids_limit', 'read_only', 'security_opt', 'ulimits', 'user', 'volumes', 'healthcheck', 'tmpfs']);
function flags(s: Svc, vol: string): string[] {
  const f: string[] = [];
  for (const k of Object.keys(s)) if (!KNOWN.has(k)) throw new Error(`the parser service has a key this test does not translate: ${k}`);
  if (s.user) f.push('--user', s.user);
  if (s.read_only) f.push('--read-only');
  for (const c of s.cap_drop ?? []) f.push('--cap-drop', c);
  for (const o of s.security_opt ?? []) f.push('--security-opt', o);
  if (s.network_mode) f.push('--network', s.network_mode);
  if (s.ipc) f.push('--ipc', s.ipc);
  if (s.cpus != null) f.push('--cpus', String(s.cpus));
  if (s.mem_limit != null) f.push('--memory', String(s.mem_limit));
  if (s.memswap_limit != null) f.push('--memory-swap', String(s.memswap_limit));
  if (s.pids_limit != null) f.push('--pids-limit', String(s.pids_limit));
  for (const [k, v] of Object.entries<any>(s.ulimits ?? {})) { const soft = typeof v === 'number' ? v : (v.soft ?? 0); f.push('--ulimit', `${k}=${soft}:${typeof v === 'number' ? v : (v.hard ?? soft)}`); } // Compose prints `core: 0` as {}
  for (const [k, v] of Object.entries<any>(s.environment ?? {})) f.push('-e', `${k}=${v}`);
  for (const v of s.volumes ?? []) {
    if (v.target !== '/run/parser') throw new Error(`unexpected mount ${v.target}`);
    f.push('-v', `${vol}:${v.target}${v.read_only ? ':ro' : ''}`);
  }
  for (const t of s.tmpfs ?? []) f.push('--tmpfs', t);
  return f;
}

// ---- the socket directory, as provision makes it ----
function socketVolume(mode = '2750'): string {
  const vol = `${TAG}-sock-${made.volumes.length}`;
  must(['volume', 'create', vol]);
  made.volumes.push(vol);
  must(['run', '--rm', '--user', '0:0', '--network', 'none', '-v', `${vol}:/d`, '--entrypoint', 'sh', IMG, '-c', `chown ${PARSER_UID}:${WORKER_GID} /d && chmod ${mode} /d`]);
  return vol;
}
function probeVolume(files: Record<string, string>): string {
  const vol = `${TAG}-probe-${made.volumes.length}`;
  must(['volume', 'create', vol]);
  made.volumes.push(vol);
  for (const [name, text] of Object.entries(files)) {
    must(['run', '--rm', '-i', '--user', '0:0', '--network', 'none', '-v', `${vol}:/probe`, '--entrypoint', 'sh', IMG, '-c', `cat > /probe/${name} && chmod 0444 /probe/${name}`], { input: text });
  }
  return vol;
}

type Started = { name: string; vol: string; svc: Svc };
function start(edit: (s: Svc) => void = () => {}, o: { vol?: string; extra?: string[]; entry?: string[] } = {}): Started {
  const svc = structuredClone(rendered());
  edit(svc);
  const vol = o.vol ?? socketVolume();
  const name = `${TAG}-p${made.containers.length}`;
  made.containers.push(name);
  const tail = o.entry ?? svc.command ?? [];
  must(['run', '-d', '--name', name, ...flags(svc, vol), ...(o.extra ?? []), IMG, ...tail]);
  waitListening(name);
  return { name, vol, svc };
}
function waitListening(name: string) {
  for (let i = 0; i < 100; i++) {
    const st = sh(['inspect', '-f', '{{.State.Running}} {{.State.ExitCode}}', name]).out;
    if (!st.startsWith('true')) return; // exited: the caller reads the exit code
    if (sh(['exec', name, 'node', '--v8-pool-size=1', '-e', `process.exit(require('fs').existsSync(${JSON.stringify(SOCK)})?0:1)`]).code === 0) return;
    spawnSync('sleep', ['0.1']);
  }
  throw new Error(`${name}: no socket after 10 s; logs: ${sh(['logs', name]).err.slice(-600)}`);
}
const state = (name: string) => {
  for (let i = 0; i < 100; i++) {
    const [run, code] = sh(['inspect', '-f', '{{.State.Running}} {{.State.ExitCode}}', name]).out.split(' ');
    if (run === 'false') return { running: false, code: Number(code) };
    spawnSync('sleep', ['0.1']);
  }
  return { running: true, code: null as number | null };
};
const exited = (name: string) => state(name);
const running = (name: string) => sh(['inspect', '-f', '{{.State.Running}}', name]).out === 'true';

/** A probe run inside the parser container (an exec: ppid 0, so the residue scan passes it over). Prints JSON. */
function probe(name: string, js: string): any {
  const r = sh(['exec', name, 'node', '--v8-pool-size=1', '-e', js]);
  if (r.code !== 0) throw new Error(`probe failed (${r.code}): ${r.err.slice(-800)}`);
  return JSON.parse(r.out);
}

// ---- the worker's side: a client container on the socket volume ----
// The answer is a stream of frames (Addendum 3): head, one per row, end. The client counts rows without keeping them and prints a summary.
const CLIENT = `
const net = require('net'); const crypto = require('crypto');
const [path, kind, format] = process.argv.slice(1);
const chunks = []; process.stdin.on('data', (c) => chunks.push(c)); process.stdin.on('end', () => {
  const body = Buffer.concat(chunks);
  const fr = (b) => { const h = Buffer.alloc(4); h.writeUInt32BE(b.length); return Buffer.concat([h, b]); };
  const id = crypto.randomUUID();
  const header = kind === 'ping' ? { v: 1, id, kind } : { v: 1, id, kind, format };
  const s = net.connect(path);
  let buf = Buffer.alloc(0), head = null, last = null, rows = 0, frames = 0;
  const out = (o) => { clearTimeout(t); console.log(JSON.stringify(o)); process.exit(0); };
  const t = setTimeout(() => out({ err: 'timeout' }), 30000);
  s.on('connect', () => { s.write(fr(Buffer.from(JSON.stringify(header)))); if (kind !== 'ping') s.write(fr(body)); });
  s.on('data', (d) => { buf = Buffer.concat([buf, d]); while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) { const f = JSON.parse(buf.subarray(4, 4 + buf.readUInt32BE(0))); buf = buf.subarray(4 + buf.readUInt32BE(0)); frames++; if (head === null) head = f; else { last = f; if (f.end !== true && f.ok !== false) rows++; } } });
  let error = null; s.on('error', (e) => { error = e.code; }); // EPIPE while the body is still going out: the answer may already be in
  s.on('close', () => {
    if (head === null) return out({ err: error || 'closed' });
    const refusal = head.ok === false ? head : (last && last.ok === false ? last : null);
    out({ ok: refusal === null && last !== null && last.end === true, code: refusal ? refusal.code : undefined, rows, end: last && last.end === true ? last.rows : null, idOk: head.id === id });
  });
});`;
function client(vol: string, user: string, kind: 'ping' | 'transactions', body: Buffer | string = '', o: { ro?: boolean; format?: string } = {}): any {
  const r = sh(['run', '--rm', '-i', '--network', 'none', '--read-only', '--user', user, '-v', `${vol}:/run/parser${o.ro === false ? '' : ':ro'}`, '--entrypoint', 'node', IMG, '--v8-pool-size=1', '-e', CLIENT, SOCK, kind, o.format ?? 'fake-rows/1'], { input: body });
  if (r.code !== 0) throw new Error(`client failed (${r.code}): ${r.err.slice(-600)}`);
  return JSON.parse(r.out.split('\n').pop()!);
}
const WORKER = `10102:${WORKER_GID}`;
const row = (i: number, pad = 0) => ({ providerAccountRef: 'ref-1', postedDate: '2026-01-10', amount: '-1.00', currency: 'USD', payee: `P${i}`, memo: 'm'.repeat(pad), providerTxnId: `t-${i}`, payload: { i } });
const fakeRows = (rows: unknown[]) => rows.map((r) => JSON.stringify(r) + '\n').join(''); // NDJSON (Addendum 3)

beforeAll(() => {
  const r = sh(['image', 'inspect', IMG]);
  if (r.code !== 0) throw new Error(`the app image ${IMG} is not built (bash infra/ci/image.sh build)`);
  const ok = sh(['run', '--rm', '--entrypoint', 'sh', IMG, '-c', 'test -f /app/apps/parser/src/main.ts']);
  if (ok.code !== 0) throw new Error(`${IMG} has no apps/parser: rebuild it from this tree`);
}, 300_000);
afterAll(() => {
  for (const c of made.containers) sh(['rm', '-f', c]);
  for (const v of made.volumes) sh(['volume', 'rm', '-f', v]);
});

describe('the shipped parser, as rendered', () => {
  let p: Started;
  beforeAll(() => { p = start(); }, 300_000);

  it('control: the worker answers a request and a ping through the socket [red if: nothing below can fail for the right reason]', () => {
    expect(client(p.vol, WORKER, 'transactions', fakeRows([row(1), row(2)]))).toEqual({ ok: true, rows: 2, end: 2, idOk: true });
    expect(client(p.vol, WORKER, 'ping').ok).toBe(true);
    expect(sh(['exec', p.name, '/app/bin/polycarpic', 'parser', 'health']).code, 'the health exec').toBe(0);
  });
  it('P1 P2: no secret file and no secret-shaped environment key [red if: /run/secrets holds a file or the env carries a credential]', () => {
    const r = probe(p.name, `const fs=require('fs');let s=null;try{s=fs.readdirSync('/run/secrets')}catch{};console.log(JSON.stringify({s,env:Object.keys(process.env)}))`);
    expect(r.s === null || r.s.length === 0, `/run/secrets: ${JSON.stringify(r.s)}`).toBe(true);
    expect(r.env.filter((k: string) => /PASSWORD|KEY|TOKEN|SECRET|_FILE$|^DATABASE_/.test(k))).toEqual([]);
  });
  it('P3: inspect shows no network, read-only root, ALL dropped, no-new-privileges, and the socket dir as the one mount [red if: the running container differs from the render]', () => {
    const i = JSON.parse(must(['inspect', p.name]))[0];
    expect(i.HostConfig.NetworkMode).toBe('none');
    expect(i.HostConfig.ReadonlyRootfs).toBe(true);
    expect(i.HostConfig.CapDrop).toEqual(['ALL']);
    expect(i.HostConfig.SecurityOpt).toEqual(['no-new-privileges:true']);
    expect(i.Mounts.map((m: any) => m.Destination)).toEqual(['/run/parser']);
    expect(i.HostConfig.IpcMode).toBe('none');
    expect(i.HostConfig.PidsLimit).toBe(32);
    expect(i.HostConfig.Memory).toBe(i.HostConfig.MemorySwap);
    expect(i.HostConfig.Tmpfs ?? {}).toEqual({});
  });
  it('P4 P5 P6: lo is the only interface; no name resolves and no address is reached [red if: the parser has a route out]', async () => {
    const r = probe(p.name, `const os=require('os'),dns=require('dns'),net=require('net');
      const t=(h,port)=>new Promise(r=>{const s=net.connect({host:h,port,timeout:2000});s.on('connect',()=>{s.destroy();r('connected')});s.on('timeout',()=>{s.destroy();r('timeout')});s.on('error',e=>r(e.code))});
      (async()=>{const ifs=Object.keys(os.networkInterfaces());const look=await new Promise(r=>dns.lookup('postgres',e=>r(e?e.code:'resolved')));
      console.log(JSON.stringify({ifs,look,out:await t('1.1.1.1',443),gw:await t('172.17.0.1',5432)}))})()`);
    expect(r.ifs).toEqual(['lo']);
    expect(r.look).not.toBe('resolved');
    expect(r.out).not.toBe('connected');
    expect(r.gw).not.toBe('connected');
  });
  it('P7: no Postgres socket anywhere [red if: a database socket is mounted in]', () => {
    const r = probe(p.name, `const fs=require('fs'),path=require('path');const hits=[];const walk=(d,n)=>{if(n>12)return;let es=[];try{es=fs.readdirSync(d,{withFileTypes:true})}catch{return}for(const e of es){const f=path.join(d,e.name);if(['/proc','/sys','/dev'].includes(f))continue;if(e.name.startsWith('.s.PGSQL'))hits.push(f);if(e.isDirectory())walk(f,n+1)}};walk('/',0);console.log(JSON.stringify(hits))`);
    expect(r).toEqual([]);
  });
  it('P9 P13 P15: non-root at the rendered uid, no effective capability, and PID 1 is the parser server [red if: root, a capability, or a wrapper process]', () => {
    const r = probe(p.name, `const fs=require('fs');const st=fs.readFileSync('/proc/1/status','utf8');console.log(JSON.stringify({uid:process.getuid(),cap:/CapEff:\\s*(\\w+)/.exec(st)[1],uid1:/Uid:\\s*(\\d+)/.exec(st)[1],cmd:fs.readFileSync('/proc/1/cmdline','utf8').split('\\0').filter(Boolean)}))`);
    expect(String(r.uid)).toBe(PARSER_UID);
    expect(r.uid1).toBe(PARSER_UID);
    expect(BigInt('0x' + r.cap)).toBe(0n);
    expect(r.cmd[0]).toMatch(/node$/);
    expect(r.cmd.join(' ')).toContain('apps/parser/src/main.ts');
  });
  it('P10 SC4: the socket is 0660 in the worker\'s group; the worker connects through a read-only mount; uid 10001 is refused EACCES [red if: another uid reaches the parser]', () => {
    const m = probe(p.name, `const s=require('fs').statSync(${JSON.stringify(SOCK)});console.log(JSON.stringify({mode:(s.mode&0o7777).toString(8),gid:s.gid}))`);
    expect(m).toEqual({ mode: '660', gid: Number(WORKER_GID) });
    expect(client(p.vol, WORKER, 'ping', '', { ro: true }).ok).toBe(true);
    expect(client(p.vol, '10001:10001', 'ping')).toEqual({ err: 'EACCES' });
    expect(client(p.vol, '10002:10002', 'ping'), 'prod\'s worker gid against staging\'s dir').toEqual({ err: 'EACCES' });
  });
  it('SC12: one 8 MiB line with no newline is parse_failed (the line cap), and the server answers the next request [red if: no line cap: the child grows to the input]', () => {
    expect(client(p.vol, WORKER, 'transactions', 'x'.repeat(8 * 1024 * 1024))).toMatchObject({ ok: false, code: 'parse_failed' });
    expect(running(p.name)).toBe(true);
    expect(client(p.vol, WORKER, 'transactions', fakeRows([row(1)]))).toMatchObject({ ok: true, rows: 1 });
  });
  it('8 MiB + 1 is input_too_large, and the server lives [red if: the body cap moved]', () => {
    expect(client(p.vol, WORKER, 'transactions', Buffer.alloc(8 * 1024 * 1024 + 1, 0x20))).toMatchObject({ ok: false, code: 'input_too_large' });
    expect(running(p.name)).toBe(true);
  });
});

describe('probes on their own container (they leave state the residue scan would see)', () => {
  it('P8 P14: every writable mount but the socket dir refuses a file; / /app /etc /tmp are EROFS [red if: a path is writable]', () => {
    const p = start();
    const r = probe(p.name, `const fs=require('fs');const out={};const ms=fs.readFileSync('/proc/self/mounts','utf8').trim().split('\\n').map(l=>l.split(' '));
      const targets=new Set(['/','/app','/etc','/tmp','/var/tmp','/dev/shm',...ms.filter(m=>/(^|,)rw(,|$)/.test(m[3])&&!['proc','sysfs','devpts','mqueue','cgroup2','cgroup'].includes(m[2])&&!m[1].startsWith('/proc')&&!m[1].startsWith('/sys')&&!m[1].startsWith('/dev/'))].map(m=>Array.isArray(m)?m[1]:m));
      for(const t of targets){const f=t.replace(/\\/$/,'')+'/.poly196-w';try{fs.writeFileSync(f,'x');fs.unlinkSync(f);out[t]='written'}catch(e){out[t]=e.code}}console.log(JSON.stringify(out))`);
    expect(r['/run/parser'], 'the socket dir is the one writable place').toBe('written');
    const others = Object.entries(r).filter(([k, v]) => k !== '/run/parser' && v === 'written');
    expect(others, JSON.stringify(r)).toEqual([]);
    for (const k of ['/', '/app', '/etc']) expect(r[k], k).toBe('EROFS');
  });
  it('P11: no /dev/shm [red if: ipc is not none]', () => {
    const p = start();
    expect(probe(p.name, `console.log(JSON.stringify(require('fs').existsSync('/dev/shm')))`)).toBe(false);
  });
  it('P12: the task limit holds (a spawn past it fails EAGAIN) [red if: pids_limit is missing]', () => {
    const p = start();
    // a light child (sh waiting on stdin), so the probe meets the task limit before the memory limit
    const r = probe(p.name, `const cp=require('child_process');let n=0,err=null;const kids=[];for(;n<64;n++){let k;try{k=cp.spawn('/bin/sh',['-c','read x'],{stdio:['pipe','ignore','ignore']})}catch(e){err=e.code;break}k.on('error',e=>{err=err||e.code});if(k.pid===undefined){break}kids.push(k)}
      setTimeout(()=>{for(const k of kids)try{k.kill('SIGKILL')}catch{};console.log(JSON.stringify({n,err,alive:kids.length}))},1500)`);
    expect(r.alive, 'fewer than 32 tasks fit').toBeLessThan(32);
    expect(r.err, JSON.stringify(r)).toBe('EAGAIN');
  });
});

describe('plants: each one flag changed, the probe sees it', () => {
  it('read_only false → / is writable (P8 red)', () => {
    const p = start((s) => { s.read_only = false; });
    expect(probe(p.name, `try{require('fs').writeFileSync('/tmp/.w','x');console.log('"written"')}catch(e){console.log(JSON.stringify(e.code))}`)).toBe('written');
  });
  it('user 0:0 → uid 0 (P9 red)', () => {
    // root with ALL dropped has no DAC override, so the dir is root's for this plant
    const v = socketVolume();
    must(['run', '--rm', '--user', '0:0', '--network', 'none', '-v', `${v}:/d`, '--entrypoint', 'sh', IMG, '-c', 'chown 0:0 /d']);
    const p = start((s) => { s.user = '0:0'; }, { vol: v });
    expect(probe(p.name, `console.log(process.getuid())`)).toBe(0);
  });
  it('networks: default → an interface besides lo (P4 red)', () => {
    const p = start((s) => { s.network_mode = 'bridge'; });
    expect(probe(p.name, `console.log(JSON.stringify(Object.keys(require('os').networkInterfaces())))`).length).toBeGreaterThan(1);
  });
  it('tmpfs /tmp → /tmp writable (P14 red)', () => {
    const p = start((s) => { s.tmpfs = ['/tmp']; });
    expect(probe(p.name, `try{require('fs').writeFileSync('/tmp/.w','x');console.log('"written"')}catch(e){console.log(JSON.stringify(e.code))}`)).toBe('written');
  });
  it('no ipc → /dev/shm present (P11 red)', () => {
    const p = start((s) => { delete s.ipc; });
    expect(probe(p.name, `console.log(JSON.stringify(require('fs').existsSync('/dev/shm')))`)).toBe(true);
  });
  it('no pids_limit → 40 spawns succeed (P12 red)', () => {
    const p = start((s) => { delete s.pids_limit; });
    const r = probe(p.name, `const cp=require('child_process');const kids=[];let err=null;for(let n=0;n<40;n++){const k=cp.spawn('/bin/sh',['-c','read x'],{stdio:['pipe','ignore','ignore']});k.on('error',e=>{err=e.code});kids.push(k)}
      setTimeout(()=>{const n=kids.filter(k=>k.exitCode===null&&k.signalCode===null).length;for(const k of kids)try{k.kill('SIGKILL')}catch{};console.log(JSON.stringify({n,err}))},2500)`);
    expect(r).toEqual({ n: 40, err: null });
  });
  it('SC4 setgid removed → the socket is in the parser\'s group and the worker is refused', () => {
    const p = start(() => {}, { vol: socketVolume('0750') });
    expect(client(p.vol, WORKER, 'ping')).toEqual({ err: 'EACCES' });
  });
});

describe('SC11: start refusals in the image (exit 78)', () => {
  it('a secret mounted at /run/secrets → exit 78 [red if: the parser starts with a secret in reach]', () => {
    const sec = probeVolume({ db_password_worker: 'placeholder\n' });
    const p = start(() => {}, { extra: ['-v', `${sec}:/run/secrets:ro`] });
    expect(exited(p.name)).toEqual({ running: false, code: 78 });
  });
  it('a DATABASE_ key → exit 78', () => {
    const p = start((s) => { s.environment.DATABASE_HOST = 'postgres'; });
    expect(exited(p.name)).toEqual({ running: false, code: 78 });
  });
});

// Residue and OOM through serve()'s tests-only childScript. Each child reads the request and answers ok with no rows, after its fault.
const answerChild = (fault: string, adj = true) => `
import { writeFileSync } from 'node:fs';
${adj ? "writeFileSync('/proc/self/oom_score_adj', '1000');" : '// SC12 plant: no oom_score_adj write'}
const chunks = []; for await (const c of process.stdin) chunks.push(c);
const b = Buffer.concat(chunks); const h = JSON.parse(b.subarray(4, 4 + b.readUInt32BE(0)));
${fault}
const f = (o) => { const a = Buffer.from(JSON.stringify(o)); const l = Buffer.alloc(4); l.writeUInt32BE(a.length); return Buffer.concat([l, a]); };
process.stdout.write(Buffer.concat([f({ v: 1, id: h.id, ok: true }), f({ v: 1, id: h.id, end: true, rows: 0 })]), () => process.exit(0));`;
const CHILDREN: Record<string, string> = {
  'clean.mjs': answerChild(''),
  'noadj.mjs': answerChild('', false),
  'detached.mjs': answerChild(`(await import('node:child_process')).spawn(process.execPath, ['--v8-pool-size=1', '-e', 'setTimeout(()=>{},600000)'], { detached: true, stdio: 'ignore' }).unref();`),
  'file.mjs': answerChild(`writeFileSync('/run/parser/left-behind', 'x');`),
  // SC5 exec tree: a leftover that looks like the health check (its cmdline loops `parser health`) is still residue; only an exec from outside is exempt
  'healthloop.mjs': answerChild(`(await import('node:child_process')).spawn('/bin/sh', ['-c', 'while :; do /app/bin/polycarpic parser health; done'], { detached: true, stdio: 'ignore' }).unref();`),
  'sysv.mjs': answerChild(`(await import('node:child_process')).execFileSync('ipcmk', ['-M', '4096']);`),
  'oom.mjs': `
import { writeFileSync } from 'node:fs';
writeFileSync('/proc/self/oom_score_adj', '1000');
const keep = []; for (;;) { const b = Buffer.allocUnsafe(16 * 1024 * 1024); b.fill(1); keep.push(b); }`,
};
function withChild(script: string): Started {
  const pv = probeVolume(CHILDREN);
  const boot = `import('/app/apps/parser/src/server.ts').then((m) => m.serve(process.env.PARSER_SOCKET, { childScript: '/probe/${script}' }))`;
  return start(() => {}, { extra: ['-v', `${pv}:/probe:ro`, '--entrypoint', 'node'], entry: ['--v8-pool-size=1', '-e', boot] });
}

describe('SC5: residue a child leaves ends the server with exit 70 before the next request', () => {
  it('control: a clean child, three requests answered, the server still running [red if: the scan sees residue where there is none]', () => {
    const p = withChild('clean.mjs');
    for (let i = 0; i < 3; i++) expect(client(p.vol, WORKER, 'transactions', fakeRows([]))).toMatchObject({ ok: true });
    expect(running(p.name)).toBe(true);
  });
  for (const [label, script] of [['a detached process (setsid: out of the killed group)', 'detached.mjs'], ['a file in the socket dir', 'file.mjs'], ['a detached grandchild looping `parser health` (named like the health check)', 'healthloop.mjs'], ['a SysV shared-memory segment', 'sysv.mjs']] as const) {
    it(`${label} → the next ping ends the server, exit 70 [red if: residue survives into the next entity's request]`, () => {
      const p = withChild(script);
      expect(client(p.vol, WORKER, 'transactions', fakeRows([]))).toMatchObject({ ok: true });
      client(p.vol, WORKER, 'ping');
      expect(exited(p.name)).toEqual({ running: false, code: 70 });
    });
  }
});

describe('SC5: a health check beside requests is never residue', () => {
  it('200 small requests with health execs looping beside them: every one answered, the server still running [red if: the scan counts the health exec or a child being reaped]', async () => {
    const p = start();
    let stop = false;
    const health = (async () => { while (!stop) await new Promise<void>((r) => spawn('docker', ['exec', p.name, '/app/bin/polycarpic', 'parser', 'health']).on('close', () => r())); })();
    const LOOP = `const net=require('net'),c=require('crypto');const fr=b=>{const h=Buffer.alloc(4);h.writeUInt32BE(b.length);return Buffer.concat([h,b])};let ok=0;
      const one=()=>new Promise(r=>{const id=c.randomUUID();const s=net.connect(${JSON.stringify(SOCK)});let buf=Buffer.alloc(0);s.on('connect',()=>{s.write(fr(Buffer.from(JSON.stringify({v:1,id,kind:'transactions',format:'fake-rows/1'}))));s.write(fr(Buffer.from('{"a":1}\\n')))});s.on('data',d=>{buf=Buffer.concat([buf,d])});s.on('error',()=>{});s.on('close',()=>{const h=buf.length>8?JSON.parse(buf.subarray(4,4+buf.readUInt32BE(0))):null;if(h&&h.ok)ok++;r()})});
      (async()=>{for(let i=0;i<200;i++)await one();console.log(ok)})()`;
    const out = await new Promise<string>((resolve) => { let o = ''; const c = spawn('docker', ['run', '--rm', '--network', 'none', '--user', WORKER, '-v', `${p.vol}:/run/parser:ro`, '--entrypoint', 'node', IMG, '-e', LOOP]); c.stdout.on('data', (d) => { o += d; }); c.on('close', () => resolve(o.trim())); });
    stop = true;
    await health;
    if (!running(p.name)) process.stderr.write(`parser-exit-log ${sh(['logs', p.name]).err.split('\n').filter((l) => l.includes('parser')).slice(-3).join(' | ')}\n`);
    expect(running(p.name), 'the server did not exit 70').toBe(true);
    expect(Number(out)).toBe(200);
  }, 180_000);
});

describe('SC12: a child past the container\'s memory is OOM-killed, never the server', () => {
  it('a child that does not set its OOM score to 1000 is refused before a byte is piped: parser_crashed [red if: the server skips the read of /proc/<child>/oom_score_adj]', () => {
    const p = withChild('noadj.mjs');
    // the server kills the child and closes with no frame: the worker reads a close before any byte as parser_crashed (parser-client.test.ts)
    const r = client(p.vol, WORKER, 'transactions', fakeRows([]));
    expect(r.code === 'parser_crashed' || r.err === 'closed', JSON.stringify(r)).toBe(true);
    expect(running(p.name)).toBe(true);
  });
  it('the OOM child is parser_crashed; the server answers a ping after it [red if: the kernel takes the server]', () => {
    const p = withChild('oom.mjs');
    expect(client(p.vol, WORKER, 'transactions', fakeRows([]))).toMatchObject({ ok: false, code: 'parser_crashed' });
    expect(client(p.vol, WORKER, 'ping').ok).toBe(true);
    expect(running(p.name)).toBe(true);
  });
});

// Addendum 3's gate: 1, 4 and 8 MiB answer, each in a fresh container with a health exec looping beside the request; the server's own peak
// (VmHWM of PID 1) stays within a band across 1 and 8 MiB (a server that holds the body grows by it). memory.peak, pids.peak and the server's
// peak are printed as `parser-memory` lines for memory.md. The limit is the Principal's call from these figures, so it is read, not asserted.
function clientAsync(vol: string, body: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const c = spawn('docker', ['run', '--rm', '-i', '--network', 'none', '--read-only', '--user', WORKER, '-v', `${vol}:/run/parser:ro`, '--entrypoint', 'node', IMG, '--v8-pool-size=1', '-e', CLIENT, SOCK, 'transactions', 'fake-rows/1']);
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', () => { try { resolve(JSON.parse(out.trim().split('\n').pop()!)); } catch (e) { reject(e); } });
    c.stdin.end(body);
  });
}
/** NDJSON of at most 20,000 rows, padded so the body is within 1% under `bytes` (a bare row is about 160 bytes, so 1 MiB holds fewer rows). */
const sizedBody = (bytes: number) => {
  const bare = Buffer.byteLength(fakeRows([row(19_999, 0)]));
  const n = Math.min(20_000, Math.floor(bytes / (bare + 8)));
  const pad = Math.floor(bytes * 0.995 / n) - bare;
  return { n, body: fakeRows(Array.from({ length: n }, (_, i) => row(i, Math.max(0, pad)))) };
};
describe('memory: Addendum 3\'s gate (1, 4 and 8 MiB, a health exec running)', () => {
  const hwm: Record<string, number> = {};
  for (const mib of [1, 4, 8]) {
    it(`${mib} MiB answers, the server lives, and the peaks are recorded [red if: the server or the limit cannot carry the input]`, async () => {
      const { n, body } = sizedBody(mib * 1024 * 1024);
      expect(Buffer.byteLength(body)).toBeGreaterThan(mib * 1024 * 1024 * 0.97);
      expect(Buffer.byteLength(body)).toBeLessThanOrEqual(8 * 1024 * 1024);
      const p = start();
      let checks = 0;
      // One health check at a time, as Docker runs them, held running through the request: a loop inside one exec (its chain reaches the
      // exec's ppid-0 shell, so it is exempt) runs `parser health` back to back for 4 s; the request starts 300 ms in and ends well inside.
      const loopSh = 'e=$(($(date +%s)+4)); n=0; while [ "$(date +%s)" -lt "$e" ]; do /app/bin/polycarpic parser health >/dev/null 2>&1; n=$((n+1)); done; echo "$n"';
      const health = new Promise<void>((r) => { const h = spawn('docker', ['exec', p.name, 'sh', '-c', loopSh]); let o = ''; h.stdout.on('data', (d: Buffer) => { o += d; }); h.on('close', () => { checks = Number(o.trim()) || 0; r(); }); });
      await new Promise((r) => setTimeout(r, 300));
      const t0 = Date.now();
      const answer = await clientAsync(p.vol, body);
      const ms = Date.now() - t0;
      await health;
      const alive = running(p.name);
      const st = alive ? null : JSON.parse(must(['inspect', p.name]))[0].State;
      if (!alive) process.stderr.write(`parser-exit-log ${sh(['logs', p.name]).err.split('\n').filter((l) => l.includes('parser')).slice(-3).join(' | ')}\n`);
      const c = alive ? probe(p.name, `const fs=require('fs');const r=(f)=>{try{return Number(fs.readFileSync('/sys/fs/cgroup/'+f,'utf8').trim())}catch{return null}};const s=fs.readFileSync('/proc/1/status','utf8');console.log(JSON.stringify({peak:r('memory.peak'),swap:r('memory.swap.peak'),max:r('memory.max'),pids:r('pids.peak'),serverHwmKb:Number(/VmHWM:\\s*(\\d+)/.exec(s)[1])}))`) : {};
      process.stderr.write(`parser-memory ${JSON.stringify({ mib, bytes: Buffer.byteLength(body), rows: n, ms, healthChecks: checks, answer, serverExit: st?.ExitCode, oomKilled: st?.OOMKilled, memoryPeak: c.peak, swapPeak: c.swap, memoryMax: c.max, pidsPeak: c.pids, serverHwmKb: c.serverHwmKb })}\n`); // stderr: the image job greps the log, and vitest drops a passing test's console
      expect(alive, 'the server survived').toBe(true);
      expect(answer).toMatchObject({ ok: true, rows: n, end: n });
      if (c.swap !== null) expect(c.swap).toBe(0);
      if (c.pids !== null) expect(c.pids, 'pids.peak: the ruling raises the limit to 64 if this exceeds 24').toBeLessThanOrEqual(24);
      hwm[mib] = c.serverHwmKb;
      expect(c.max - c.peak, 'Addendum 3: the limit leaves at least 32 MiB over the peak').toBeGreaterThanOrEqual(32 * 1024 * 1024);
    }, 180_000);
  }
  // measured 3.4 to 6.7 MiB over ten runs (563c25928); a server holding the body adds about 7 MiB more (1 MiB to 8 MiB of body)
  it('the server\'s own peak is flat: 8 MiB minus 1 MiB is under 10 MiB [red if: the server buffers the body or the answer]', () => {
    expect(hwm[1], 'the 1 MiB run recorded').toBeGreaterThan(0);
    expect(hwm[8]! - hwm[1]!).toBeLessThan(10 * 1024);
  });
});

it('the test reads staging.yml, the file the box runs [red if: the parser service moved]', () => {
  expect(readFileSync(join(ROOT, 'infra', 'compose', 'staging.yml'), 'utf8')).toMatch(/^\s{2}parser:/m);
});
