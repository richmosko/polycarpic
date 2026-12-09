// POLY-205 KP20 (security-conditions.md): no tracked file holds a credential keyring line or public line, `<key_id> <43 base64url characters>` on a line of its own.
// Test keys are made at run time (tests/db/helpers/credential-keys.ts, connections.ts, apps/web/tests/e2e/serve.ts). The RFC 7748 vectors are hex, so they never match.
// This is a guard, green when the tree is clean; the planted cases below show it goes red on the fault.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers';

const LINE = /^[a-z0-9][a-z0-9-]{0,31} [A-Za-z0-9_-]{43}$/m;
export const hits = (name: string, text: string): string[] => (LINE.test(text) ? [name] : []);
// Exact paths that may hold such a line, with the reason. Empty: the vectors are hex.
const ALLOWED: string[] = [];

describe('KP20: nothing key-like is tracked', () => {
  it('positive controls: a keyring line and a public line are found; hex, a 42-character key and a prose line are not [red if: the pattern is wrong]', () => {
    const k = Buffer.alloc(32, 0x41).toString('base64url');
    expect(hits('a', `k1 ${k}\n`)).toEqual(['a']);
    expect(hits('b', `x\n2026-12-a ${k}\nmore`)).toEqual(['b']);
    expect(hits('c', `k1 ${k.slice(1)}\n`)).toEqual([]);
    expect(hits('d', `k1 ${Buffer.alloc(32, 0x41).toString('hex')}\n`)).toEqual([]);
    expect(hits('e', `the key is k1 ${k} in a sentence`)).toEqual([]);
  });
  it('no tracked file has such a line, apart from the listed exact paths [red if: a test or a fixture commits a key]', () => {
    const r = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    expect(r.status, r.stderr).toBe(0);
    const files = r.stdout.split('\0').filter(Boolean);
    expect(files.length, 'the scan reads the tree').toBeGreaterThan(100);
    const found: string[] = [];
    for (const f of files) {
      if (ALLOWED.includes(f) || /\.(png|jpe?g|gif|ico|woff2?|pdf|zip|gz|webp)$/i.test(f)) continue;
      let text: string;
      try { text = readFileSync(join(ROOT, f), 'utf8'); } catch { continue; }
      found.push(...hits(f, text));
    }
    expect(found).toEqual([]);
  });
});
