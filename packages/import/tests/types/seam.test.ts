import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = fileURLToPath(new URL('.', import.meta.url));
const seam = resolve(here, 'seam.ts');
const tsconfig = resolve(here, '../../tsconfig.json');

// Options come from the package's own tsconfig, so the test compiles what the package compiles.
const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(tsconfig, ts.sys.readFile).config, ts.sys, resolve(tsconfig, '..'));
const options: ts.CompilerOptions = { ...parsed.options, noEmit: true, configFilePath: tsconfig };

function diagnostics(text?: string): string[] {
  const host = ts.createCompilerHost(options);
  if (text !== undefined) {
    const get = host.getSourceFile.bind(host);
    host.getSourceFile = (name, lang, ...rest) => (resolve(name) === seam ? ts.createSourceFile(name, text, lang) : get(name, lang, ...rest));
  }
  const program = ts.createProgram([seam], options, host);
  return ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file === undefined || resolve(d.file.fileName) === seam)
    .map((d) => `${d.file ? `${ts.getLineAndCharacterOfPosition(d.file, d.start ?? 0).line + 1}: ` : ''}${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
}

// Each of the two cases below compiles the seam with tsc. Measured on the CI runner: 7.7 s for the first, over the default 5 s; 60 s leaves headroom for a slow runner.
const TSC_TIMEOUT = 60_000;

describe('POLY-64 seam: the import core contract', () => {
  const source = readFileSync(seam, 'utf8');
  const directives = (source.match(/@ts-expect-error/g) ?? []).length;

  it('the seam file compiles with zero diagnostics: every positive type-checks and every negative is a real error', () => {
    expect(diagnostics()).toEqual([]);
  }, TSC_TIMEOUT);
  // The fault fired: stripping the directives must yield one diagnostic per negative, so no negative passes by accident.
  it('fault fired: with the directives stripped, every negative produces its own diagnostic', () => {
    expect(directives).toBeGreaterThanOrEqual(9); // nine since the two schedule negatives left the seam (db/schedule is confined to the poll job)
    const stripped = source.replaceAll('@ts-expect-error', 'plain comment');
    const got = diagnostics(stripped);
    // Once built, the stripped file has exactly one diagnostic per negative; unbuilt it has more, so equality is the built-state check.
    expect(got).toHaveLength(directives);
  }, TSC_TIMEOUT);
});
