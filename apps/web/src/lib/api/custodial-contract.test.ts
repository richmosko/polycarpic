// POLY-108 (security-review.md, "The two new routes", items 1 and 3): the published contract and the public sets for the custodial-accounts
// routes. The route-list pin itself (WANT, eighteen routes) lives in openapi-contract.test.ts and is frontend-lead's. Titles end [red if: <mutation>].
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PUBLIC_ROUTES } from '../public-routes.ts';
import { ROUTES } from './registry.ts';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const doc = JSON.parse(readFileSync(join(web, 'openapi', 'openapi.json'), 'utf8'));
const PATH = '/api/v1/entities/{id}/custodial-accounts';

const deref = (n: any): any =>
  Array.isArray(n)
    ? n.map(deref)
    : n && typeof n === 'object'
      ? n.$ref
        ? deref(n.$ref.split('/').slice(1).reduce((a: any, k: string) => a[k], doc))
        : Object.fromEntries(Object.entries(n).map(([k, v]) => [k, deref(v)]))
      : n;

describe('deref keeps arrays (the test helper itself)', () => {
  it('an enum stays an array, so a wrong enum fails the body case [red if: arrays are rebuilt as objects]', () => {
    expect(deref({ enum: ['a', 'b'], nested: [{ $ref: '#/components' }] }).enum).toEqual(['a', 'b']);
  });
});

describe('the custodial-accounts routes', () => {
  it('are in the registry, neither public, and on neither public set [red if: a route or a path joins the public routes]', () => {
    const mine = ROUTES.filter((r) => r.path === PATH);
    expect(mine.map((r) => r.method).sort()).toEqual(['GET', 'POST']);
    for (const r of mine) expect((r as any).public ?? false, r.method).toBe(false);
    expect([...PUBLIC_ROUTES].filter((p) => /custodial/.test(p))).toEqual([]);
  });

  it('POST publishes a strict body of exactly name, institution, accountType, numberLast4, with the 4-character pattern [red if: an extra property, a different pattern, or non-strict]', () => {
    const body = deref(doc.paths[PATH].post.requestBody.content['application/json'].schema);
    expect(body.additionalProperties).toBe(false);
    expect(Object.keys(body.properties).sort()).toEqual(['accountType', 'institution', 'name', 'numberLast4']);
    expect(body.properties.numberLast4.pattern).toBe('^[0-9A-Za-z]{4}$');
    expect(body.properties.accountType.enum).toEqual(['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card', 'tax_authority']);
  });

  it('publishes 401 and 403 on both methods, 400 and 404 on POST, 404 on GET [red if: a response is unpublished]', () => {
    const p = doc.paths[PATH];
    for (const m of ['get', 'post']) for (const c of ['401', '403']) expect(p[m].responses[c], `${m} ${c}`).toBeDefined();
    for (const c of ['400', '404']) expect(p.post.responses[c], `post ${c}`).toBeDefined();
    expect(p.get.responses['404']).toBeDefined();
    expect(p.post.responses['201']).toBeDefined();
  });

  it('the 200 item has exactly the nine keys and no number field but numberLast4, no createdAt [red if: a row column or a full-number field is published]', () => {
    const item = deref(doc.paths[PATH].get.responses['200'].content['application/json'].schema).items;
    expect(item.additionalProperties).toBe(false);
    expect(Object.keys(item.properties).sort()).toEqual(['accountType', 'book', 'cash', 'id', 'institution', 'market', 'name', 'numberLast4', 'unrealized']);
    expect(JSON.stringify(doc.paths[PATH])).not.toMatch(/accountNumber|fullNumber|createdAt/);
  });
});
