// POLY-170 (ruling R3, R4.5; ux-copy-handoff.md): the busy line on the pages that hash a password. Pure: the sources read as text. What
// each surface shows is driven in a browser by tests/e2e/auth-busy.spec.ts. Titles end [red if: <mutation>].
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(HERE, ...p.split('/')), 'utf8');
// One pass, so whichever comment opens first wins: a `/*` inside a line comment ("/api/auth/*") opens no block.
const stripComments = (s: string) => s.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, '');
const LINE = 'The server is busy right now. Wait a few seconds and try again.';

/** The six surfaces of ruling R3, with the calls on each that can get the busy answer. */
const SURFACES: [string, string[]][] = [
  ['routes/sign-in/+page.svelte', ['/api/auth/sign-in/email']],
  ['routes/sign-up/+page.svelte', ['/api/auth/sign-up/email']],
  ['routes/sign-in/reset/+page.svelte', ['/api/auth/reset-password']],
  ['lib/second-step/ConfirmItsYou.svelte', ["'/second-step/reauth'"]],
  ['lib/second-step/SecondStepSetup.svelte', ["'/second-step/send-code'", "'/two-factor/enable'", "'/two-factor/generate-backup-codes'"]],
  ['lib/second-step/PanelAction.svelte', ["'/two-factor/disable'"]],
];

describe('POLY-170: one busy line, on every surface that hashes a password', () => {
  it('messages.ts exports SERVER_BUSY with the wording of DESIGN 5.15, character for character  [red if: the line is reworded, or says how long]', async () => {
    const m: any = await import('./lib/auth/messages.ts');
    expect(m.SERVER_BUSY).toBe(LINE);
  });
  // The literal is R3's first branch, `status === 503 && code === 'AUTH_BUSY'`; the browser spec shows that it runs first.
  for (const [file, calls] of SURFACES)
    it(`${file}: imports SERVER_BUSY, keys it on the AUTH_BUSY code, and never writes the line, the Retry-After value or the service's message  [red if: the surface is missed, carries its own copy, or reads the status alone]`, () => {
      const src = stripComments(read(file));
      for (const c of calls) expect(src, `the surface still makes ${c}`).toContain(c);
      expect(src).toMatch(/import\s*\{[^}]*\bSERVER_BUSY\b[^}]*\}\s*from\s*['"](\.\.\/)+(lib\/)?(auth\/)?messages(\.ts)?['"]/);
      expect(src).not.toContain('The server is busy');
      expect(src, 'the code, not the status alone').toMatch(/['"]AUTH_BUSY['"]/);
      expect(src).not.toMatch(/retry-?after|body\??\.message/i);
    });
  it('no other source file in apps/web carries its own copy of the line  [red if: a second copy can drift]', () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((n) => (n.isDirectory() ? walk(join(d, n.name)) : /\.(ts|svelte)$/.test(n.name) && !/\.test\.ts$/.test(n.name) ? [join(d, n.name)] : []));
    expect(walk(HERE).filter((f) => readFileSync(f, 'utf8').includes('The server is busy')).map((f) => relative(HERE, f))).toEqual(['lib/auth/messages.ts']);
  });
  it('auth.css spaces the note under the submit button as DESIGN draws it  [red if: the note sits against the button]', () => {
    expect(read('lib/auth/auth.css')).toMatch(/\.auth-submit\s*\+\s*\.auth-note\s*\{\s*margin:\s*12px 0 4px;?\s*\}/);
  });
});
