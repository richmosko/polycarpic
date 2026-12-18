// POLY-129 criterion 7, the checks registry.test.ts does not make: Part 1's exact routes, the strictness the published request bodies
// must show, and the CI pair that fails a stale openapi.json. Titles end [red if: <mutation>].
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ROUTES } from './registry.ts';

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, '..', '..', '..');
const root = join(web, '..', '..');
const API = join(web, 'src', 'routes', 'api', 'v1');
const METHODS = 'GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|fallback';

const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
/** The methods a +server.ts exports, read from its source: `export const GET`, `export async function GET`, `export { GET }`. */
function exportedMethods(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const direct = [...code.matchAll(new RegExp(`export\\s+(?:const|let|(?:async\\s+)?function)\\s+(${METHODS})\\b`, 'g'))].map((m) => m[1]!);
  const listed = [...code.matchAll(/export\s*\{([^}]*)\}/g)].flatMap((m) => m[1]!.split(',').map((s) => s.trim().split(/\s+as\s+/).pop()!)).filter((n) => new RegExp(`^(${METHODS})$`).test(n));
  return [...new Set([...direct, ...listed])];
}
const onDisk = (): string[] =>
  walk(API).filter((f) => /\/\+server\.(ts|js)$/.test(f)).flatMap((f) => {
    const path = `/api/v1/${relative(API, dirname(f))}`.replace(/\[(\w+)\]/g, '{$1}');
    return exportedMethods(readFileSync(f, 'utf8')).map((m) => `${m} ${path}`);
  }).sort();

// Part 1's six, and POLY-174's ten (ruling R3 and addendum A1), and POLY-64's two (ruling §6), and POLY-191's four (ruling §5, addendum 7), and POLY-211's two (ruling §4), and POLY-110's two (export and re-check, ruling R6, R7), and POLY-210's three (accounts replace categories, ruling §8).
const WANT = [
  'DELETE /api/v1/entities/{id}/accounts/{accountId}',
  'DELETE /api/v1/entities/{id}/connections/{cid}',
  'DELETE /api/v1/entities/{id}/members/{userId}',
  'DELETE /api/v1/entities/{id}/rules/{ruleId}',
  'DELETE /api/v1/invitations/{id}',
  'GET /api/v1/entities',
  'GET /api/v1/entities/chart-templates', // POLY-209: the chooser's data
  'GET /api/v1/entities/chart-templates/{key}', // POLY-209: template Preview
  'GET /api/v1/entities/{id}/accounts/{accountId}/move-preview', // POLY-212 §6: the move preview
  'GET /api/v1/entities/{id}/accounts/{accountId}/register', // POLY-206 §3.2
  'GET /api/v1/entities/{id}/chart',
  'GET /api/v1/entities/{id}/connections',
  'GET /api/v1/entities/{id}/copy-preview', // POLY-209: copy Preview
  'GET /api/v1/entities/{id}/custodial-accounts',
  'GET /api/v1/entities/{id}/custodial-accounts/{ca}/duplicates', // POLY-216 §5
  'GET /api/v1/entities/{id}/custodial-accounts/{ca}/feed-start', // POLY-220 §5: the move preview
  'GET /api/v1/entities/{id}/custodial-accounts/{ca}/held', // POLY-220 §5
  'GET /api/v1/entities/{id}/import-schedule', // POLY-204 §3
  'GET /api/v1/entities/{id}/invitations',
  'GET /api/v1/entities/{id}/journal-entries', // POLY-206 §3.3
  'GET /api/v1/entities/{id}/journal-entries/{entryId}', // POLY-206 §3.4
  'GET /api/v1/entities/{id}/members',
  'GET /api/v1/entities/{id}/provider-categories',
  'GET /api/v1/health',
  'GET /api/v1/me/notices',
  'GET /api/v1/me/offers',
  'PATCH /api/v1/entities/{id}/accounts/{accountId}',
  'PATCH /api/v1/entities/{id}/members/{userId}',
  'PATCH /api/v1/entities/{id}/provider-accounts/{pa}',
  'POST /api/v1/entities',
  'POST /api/v1/entities/{id}/accounts',
  'POST /api/v1/entities/{id}/accounts/{accountId}/move', // POLY-212 §6: the move
  'POST /api/v1/entities/{id}/connections',
  'POST /api/v1/entities/{id}/connections/{cid}/sync', // POLY-204 §3: Sync now
  'POST /api/v1/entities/{id}/custodial-accounts',
  'POST /api/v1/entities/{id}/custodial-accounts/{ca}/feed-start', // POLY-220 §5: the move
  'POST /api/v1/entities/{id}/drafts/post',
  'POST /api/v1/entities/{id}/drafts/post-selected',
  'POST /api/v1/entities/{id}/export',
  'POST /api/v1/entities/{id}/export/recheck',
  'POST /api/v1/entities/{id}/invitations',
  'POST /api/v1/entities/{id}/journal-entries',
  'POST /api/v1/entities/{id}/journal-entries/combine', // POLY-223 §4
  'POST /api/v1/entities/{id}/journal-entries/{entryId}/correct',
  'POST /api/v1/entities/{id}/journal-entries/{entryId}/ungroup', // POLY-222 §5
  'POST /api/v1/entities/{id}/offers',
  'POST /api/v1/me/notices/read',
  'POST /api/v1/me/offers/lookup',
  'POST /api/v1/me/offers/{id}/accept',
  'POST /api/v1/me/offers/{id}/decline',
  'POST /api/v1/me/search', // POLY-225 §4
  'PUT /api/v1/entities/{id}/drafts/{rawTransactionId}',
  'PUT /api/v1/entities/{id}/import-schedule', // POLY-204 §3
  'PUT /api/v1/entities/{id}/provider-categories',
];

describe('the /api/v1 routes', () => {
  it('the scanner finds every way a handler is exported, and nothing in a comment or a helper: the positive case [red if: a way of exporting goes unseen]', () => {
    const src = `// export const PUT = 1\n/* export function DELETE() {} */\nexport const GET = x;\nexport async function POST() {}\nexport function PATCH() {}\nconst h = 1;\nexport { h as OPTIONS, helper };\nexport const GETTER = 2;`;
    expect(exportedMethods(src).sort()).toEqual(['GET', 'OPTIONS', 'PATCH', 'POST']);
  });

  it('are exactly these, on disk and in the registry, each once [red if: a route is missing or added, or exported in a way registry.test.ts does not read]', () => {
    expect(onDisk()).toEqual(WANT);
    expect(ROUTES.map((r) => `${r.method} ${r.path}`).sort()).toEqual(WANT);
  });
});

describe('openapi.json and its freshness check', () => {
  const file = join(web, 'openapi', 'openapi.json');

  it('the two request bodies are strict, and neither admits more than the ruling allows [red if: the published schema has an extra property, admits owner on PATCH, or is not strict]', () => {
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    const text = (p: string, m: string) => JSON.stringify(doc.paths[p][m].requestBody);
    const create = text('/api/v1/entities', 'post');
    const lower = text('/api/v1/entities/{id}/members/{userId}', 'patch');
    for (const s of [create, lower]) expect(s).toContain('"additionalProperties":false');
    expect(create).not.toMatch(/self_?[uU]ser/);
    expect(lower).toContain('viewer');
    expect(lower).toContain('manager');
    expect(lower).not.toContain('owner');
  });

  it('POLY-191: the three draft request bodies are strict, and Post selected publishes no createRule (D48) [red if: a published body admits an extra key]', () => {
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    const body = (p: string, m: string) => JSON.stringify(doc.paths[p][m].requestBody);
    for (const [p, m] of [['/api/v1/entities/{id}/drafts/post', 'post'], ['/api/v1/entities/{id}/drafts/post-selected', 'post'], ['/api/v1/entities/{id}/drafts/{rawTransactionId}', 'put']] as const) {
      expect(body(p, m), p).toContain('"additionalProperties":false');
      expect(body(p, m), p).not.toMatch(/"additionalProperties":(true|\{)/);
    }
    expect(body('/api/v1/entities/{id}/drafts/post', 'post')).toContain('createRule');
    expect(body('/api/v1/entities/{id}/drafts/post-selected', 'post')).not.toContain('createRule');
  });

  it('POLY-174: every offer request body is strict, and an offer never admits viewer [red if: a published body admits an extra key]', () => {
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    for (const p of ['/api/v1/entities/{id}/invitations', '/api/v1/entities/{id}/offers', '/api/v1/me/notices/read', '/api/v1/me/offers/lookup', '/api/v1/me/offers/{id}/accept', '/api/v1/me/offers/{id}/decline']) {
      expect(JSON.stringify(doc.paths[p].post.requestBody), p).toContain('"additionalProperties":false');
    }
    expect(JSON.stringify(doc.paths['/api/v1/entities/{id}/offers'].post.requestBody)).not.toContain('viewer');
  });

  // POLY-220 Addendum 2 section 4: a query parameter is required exactly when its schema is not optional. Red on the fault: the generator's constant `true`.
  it('query flags: held `before` is optional, feed-start `date` is required, and every other query parameter keeps required: true [red if: the generator marks every query parameter required]', () => {
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    const query = (path: string, method: string) => (doc.paths[path][method].parameters as { in: string; name: string; required: boolean }[]).filter((x) => x.in === 'query');
    expect(query('/api/v1/entities/{id}/custodial-accounts/{ca}/held', 'get')).toEqual([expect.objectContaining({ name: 'before', required: false })]);
    expect(query('/api/v1/entities/{id}/custodial-accounts/{ca}/feed-start', 'get')).toEqual([expect.objectContaining({ name: 'date', required: true })]);
    const others = Object.entries(doc.paths).flatMap(([path, ops]) => Object.entries(ops as Record<string, any>).flatMap(([m, op]) => (op.parameters ?? []).filter((x: any) => x.in === 'query').map((x: any) => ({ path, m, name: x.name, required: x.required }))))
      .filter((x) => !/custodial-accounts\/\{ca\}\/(held|feed-start)$/.test(x.path))
      // POLY-206: every query value of the register and the journal list is optional (the read defaults it).
      .filter((x) => !/\/(accounts\/\{accountId\}\/register|journal-entries)$/.test(x.path) || x.m !== 'get');
    for (const [path, names] of [['/api/v1/entities/{id}/accounts/{accountId}/register', ['page', 'size']], ['/api/v1/entities/{id}/journal-entries', ['from', 'to', 'sort', 'page', 'size', 'focus']]] as const) {
      expect(query(path, 'get').map((x) => [x.name, x.required]), path).toEqual(names.map((n) => [n, false]));
    }
    expect(others.length, 'there are other query parameters to hold').toBeGreaterThan(0);
    for (const x of others) expect(x.required, `${x.m} ${x.path} ?${x.name}`).toBe(true);
  });

  it('lower and remove publish the step-up refusal on 403, and create does not (S13) [red if: step_up_required is missing from the error codes or from either route\'s 403]', () => {
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    const member = doc.paths['/api/v1/entities/{id}/members/{userId}'];
    for (const m of ['patch', 'delete']) expect(member[m].responses['403'].description, m).toContain('step_up_required');
    expect(JSON.stringify(member.patch.responses['403']), 'the error body admits the code').toContain('"step_up_required"');
    expect(doc.paths['/api/v1/entities'].post.responses['403'].description).not.toContain('step_up_required');
  });

  it('infra/ci/generated.json has a CI pair that regenerates it, so the Generated-output freshness step fails when it is stale [red if: the pair is missing, points elsewhere or is left out of CI]', () => {
    const { pairs } = JSON.parse(readFileSync(join(root, 'infra', 'ci', 'generated.json'), 'utf8')) as { pairs: { root: string; output: string; command: string[]; ci: boolean }[] };
    const pair = pairs.find((p) => file.startsWith(`${join(root, p.root, p.output)}/`) || join(root, p.root, p.output) === file);
    expect(pair, 'a pair whose output holds openapi.json').toBeDefined();
    expect(pair!.ci).toBe(true);
    expect(pair!.command.join(' ')).toContain('openapi');
    expect(existsSync(file)).toBe(true);
  });
});
