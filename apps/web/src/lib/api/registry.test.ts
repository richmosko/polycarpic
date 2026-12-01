// POLY-129 R3: every /api/v1 route is registered, and openapi.json holds exactly the registry. Titles end [red if: <mutation>].
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { registry } from './registry.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const apiRoot = join(here, '..', '..', 'routes', 'api', 'v1');
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

const METHODS = /export\s+(?:const\s+|(?:async\s+)?function\s+)(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|fallback)\b/g;
/** `METHOD /api/v1/…` for every handler a +server.ts exports, in OpenAPI's `{name}` spelling. */
const served = walk(apiRoot)
  .filter((f) => /[/\\]\+server\.(ts|js)$/.test(f))
  .flatMap((f) => {
    const dir = relative(apiRoot, f).split(/[/\\]/).slice(0, -1);
    const path = ['/api/v1', ...dir.map((s) => s.replace(/^\[(.+)\]$/, '{$1}'))].join('/');
    return [...readFileSync(f, 'utf8').matchAll(METHODS)].map((m) => `${m[1]} ${path}`);
  })
  .sort();
const registered = registry.map((r) => `${r.method} ${r.path}`).sort();

describe('the /api/v1 registry', () => {
  it('names exactly the handlers under routes/api/v1  [red if: a +server.ts or a method has no entry, or an entry has no handler]', () => {
    expect(served.length).toBeGreaterThan(1);
    expect(registered).toEqual(served);
  });

  it('openapi.json has exactly the registered operations  [red if: a route was added without regenerating]', () => {
    const doc = JSON.parse(readFileSync(join(here, '..', '..', '..', 'openapi', 'openapi.json'), 'utf8')) as { openapi: string; paths: Record<string, Record<string, unknown>> };
    expect(doc.openapi).toBe('3.1.0');
    const documented = Object.entries(doc.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`)).sort();
    expect(documented).toEqual(registered);
  });

  it('each path parameter is declared, and only health is public  [red if: a parameter has no schema, or another route is marked public]', () => {
    for (const r of registry) {
      const inPath = [...r.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      expect(Object.keys(r.request?.params?.shape ?? {}), `${r.method} ${r.path}`).toEqual(inPath);
    }
    expect(registry.filter((r) => r.public).map((r) => r.path)).toEqual(['/api/v1/health']);
  });
});
