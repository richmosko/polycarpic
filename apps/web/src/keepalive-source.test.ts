// POLY-169 I6 (seceng conditions §5): no page keeps a session alive by itself. Nothing the browser runs issues a request on a timer, a
// socket or a stream. This is the source half; the 25 simulated hours are tests/e2e/keepalive.spec.ts. Server-only files (src/ops, main.ts,
// *.server.ts, hooks.server.ts, +server.ts) never run in a page. Titles end [red if: ...].
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('.', import.meta.url));
const SERVER_ONLY = /^(ops\/|main\.ts$)|(\.server\.ts|\+server\.ts)$/;
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
const browserFiles = (): string[] => walk(SRC).filter((f) => /\.(ts|js|svelte|html)$/.test(f) && !/\.test\.ts$/.test(f)).map((f) => relative(SRC, f)).filter((f) => !SERVER_ONLY.test(f));

const BANNED: [string, RegExp][] = [
  ['setInterval', /\bsetInterval\s*\(/],
  ['EventSource', /\bEventSource\b/],
  ['WebSocket', /\bWebSocket\b/],
  ['sendBeacon', /\bsendBeacon\b/],
  ['a meta refresh', /http-equiv\s*=\s*["']?refresh/i],
];
/** What makes a request from a page: fetch, SvelteKit's reloads and navigations, and our own API helpers. */
const REQUESTS = /\b(fetch|invalidate|invalidateAll|goto|preloadData|preloadCode|XMLHttpRequest|authPost|authGet|auth)\s*(\(|\.)/;

/** The argument text of every call to `name`, by matching its parentheses. */
function callsOf(text: string, name: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(new RegExp(`\\b${name}\\s*\\(`, 'g'))) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < text.length && depth > 0; i++) depth += text[i] === '(' ? 1 : text[i] === ')' ? -1 : 0;
    out.push(text.slice(m.index + m[0].length, i - 1));
  }
  return out;
}

/** The faults of one file's text. A timer callback that is a bare name is looked up in the same file; one that cannot be is a fault. */
function faults(text: string): string[] {
  const out = BANNED.filter(([, re]) => re.test(text)).map(([what]) => what);
  for (const timer of ['setTimeout', 'requestIdleCallback', 'requestAnimationFrame'])
    for (const args of callsOf(text, timer)) {
      const named = /^\s*([A-Za-z_$][\w$]*)\s*(,|$)/.exec(args)?.[1];
      let body = args;
      if (named) {
        const def = new RegExp(`(function\\s+${named}\\b|\\b(const|let)\\s+${named}\\s*=)[\\s\\S]{0,600}`).exec(text);
        if (!def) { out.push(`${timer}(${named}): the callback is not in this file`); continue; }
        body = def[0];
      }
      if (REQUESTS.test(body)) out.push(`a request from a ${timer} callback`);
    }
  return out;
}

/** POLY-194 N34: one browser file may request from a setTimeout callback, named by exact path. Nothing else about it is exempt. */
const REREAD = 'lib/connections/unlink-reread.ts';
const REREAD_FAULT = 'a request from a setTimeout callback';
/** The two faults the module's timer shape can raise: it requests from a timer, and its clock hands setTimeout a parameter rather than a function in this file. */
const exemptFault = (x: string): boolean => x === REREAD_FAULT || /^setTimeout\(\w+\): the callback is not in this file$/.test(x);
const faultsAt = (path: string, text: string): string[] => faults(text).filter((x) => !(path === REREAD && exemptFault(x)));

describe('POLY-169 I6: nothing in a page issues a request by itself', () => {
  it('the scan reads the pages and the set-up components  [red if: the file walk reads nothing, so the next case is vacuous]', () => {
    const files = browserFiles();
    for (const f of ['app.html', 'routes/+layout.svelte', 'lib/second-step/SecondStepSetup.svelte', 'routes/sign-in/+page.svelte']) expect(files).toContain(f);
    expect(files.filter((f) => SERVER_ONLY.test(f))).toEqual([]);
  });
  it('no browser file has a setInterval, a socket, a stream, a beacon, a meta refresh or a request from a timer callback  [red if: a page keeps a session alive by itself]', () => {
    expect(browserFiles().flatMap((f) => faultsAt(f, readFileSync(join(SRC, f), 'utf8')).map((x) => `${f}: ${x}`))).toEqual([]);
  });
  it.each([
    ["setInterval(() => fetch('/'), 60000);", 'setInterval'],
    ["setTimeout(() => fetch('/'), 60000);", 'a request from a setTimeout callback'],
    ['setTimeout(() => { void invalidateAll(); }, 60000);', 'a request from a setTimeout callback'],
    ["const ping = () => { fetch('/api/auth/ok'); setTimeout(ping, 1000); };", 'a request from a setTimeout callback'],
    ['setTimeout(elsewhere, 1000);', 'setTimeout(elsewhere): the callback is not in this file'],
    ["new EventSource('/events')", 'EventSource'],
    ["new WebSocket('wss://x')", 'WebSocket'],
    ['<meta http-equiv="refresh" content="60">', 'a meta refresh'],
  ])('planted: %s is a fault  [red if: the scan cannot see it]', (planted, fault) => {
    expect(faults(planted)).toContain(fault);
  });
  it('N34: the re-read module is the one exemption, by exact path: it exists and uses setTimeout; the same text at any other path, or with a setInterval in it, is a fault [red if: the exemption is a pattern, a directory, or covers more than the timer request]', () => {
    expect(browserFiles()).toContain(REREAD);
    const text = readFileSync(join(SRC, REREAD), 'utf8');
    expect(text).toMatch(/\bsetTimeout\s*\(/);
    expect(faults(text).some(exemptFault), 'positive control: the scan does see the module\'s timer, so the exemption is what keeps it green').toBe(true);
    expect(faultsAt(REREAD, text)).toEqual([]);
    expect(faultsAt('lib/connections/copy-of-unlink-reread.ts', text).some(exemptFault), 'a planted copy at another path').toBe(true);
    expect(faultsAt('routes/custodial-accounts/connections/+page.svelte', text).some(exemptFault), 'the same text in the page').toBe(true);
    expect(faultsAt(REREAD, `${text}\nsetInterval(() => fetch('/'), 5000);`)).toContain('setInterval');
  });
  it('control: the busy hold the pages use, a timer that only changes state, is no fault', () => {
    expect(faults('if (hold) setTimeout(() => (busy = false), hold);')).toEqual([]);
  });
  it('kit.version.pollInterval is unset or 0  [red if: Kit polls for a new version, which is a request on a timer]', () => {
    for (const f of ['../vite.config.ts', '../svelte.config.js']) {
      let text = '';
      try { text = readFileSync(join(SRC, f), 'utf8'); } catch { continue; }
      for (const m of text.matchAll(/pollInterval\s*:\s*([^,}\s]+)/g)) expect(m[1], f).toBe('0');
    }
  });
});
