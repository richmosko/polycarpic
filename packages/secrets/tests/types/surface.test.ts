import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = fileURLToPath(new URL('.', import.meta.url));
const surface = resolve(here, 'surface.ts');
const tsconfig = resolve(here, '../../tsconfig.json');

// Options come from the package's own tsconfig (R4), so the test compiles what the package compiles.
const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(tsconfig, ts.sys.readFile).config, ts.sys, resolve(tsconfig, '..'));
const options: ts.CompilerOptions = { ...parsed.options, noEmit: true, configFilePath: tsconfig };

function diagnostics(text?: string): string[] {
  const host = ts.createCompilerHost(options);
  if (text !== undefined) {
    const get = host.getSourceFile.bind(host);
    host.getSourceFile = (name, lang, ...rest) => (resolve(name) === surface ? ts.createSourceFile(name, text, lang) : get(name, lang, ...rest));
  }
  const program = ts.createProgram([surface], options, host);
  return ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file === undefined || resolve(d.file.fileName) === surface)
    .map((d) => `${d.file ? `${ts.getLineAndCharacterOfPosition(d.file, d.start ?? 0).line + 1}: ` : ''}${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
}

describe('type surface (S10.2, criterion 3)', () => {
  const source = readFileSync(surface, 'utf8');
  const directives = (source.match(/@ts-expect-error/g) ?? []).length;

  it('the surface file compiles with zero diagnostics: the positives type-check and every negative is a real error', () => {
    expect(diagnostics()).toEqual([]);
  });
  it('fault fired: with the directives stripped, every negative produces its own diagnostic', () => {
    expect(directives).toBeGreaterThanOrEqual(8);
    const stripped = source.replaceAll('@ts-expect-error', 'plain comment');
    expect(diagnostics(stripped)).toHaveLength(directives);
  });
});
