// POLY-129 R4: changes go to /api/v1 as JSON, and only a status and a code come back to the page (seceng S7).
import { describe, expect, it, vi } from 'vitest';
import { createEntity, outcomeOf, send, sendChange, treeOf } from './api';

const answering = (status: number, body: string | null) => vi.fn<typeof fetch>(async () => new Response(body, { status }));

describe('send', () => {
  it('posts a JSON body with its content type  [red if: the API would answer 415]', async () => {
    const f = answering(201, '{"id":"x"}');
    expect(await send('POST', '/api/v1/entities', { name: 'A' }, f)).toEqual({ status: 201, code: null });
    expect(f).toHaveBeenCalledWith('/api/v1/entities', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"A"}' });
  });
  it('sends a DELETE with no body, and reads an empty 204', async () => {
    const f = answering(204, null);
    expect(await send('DELETE', '/p', undefined, f)).toEqual({ status: 204, code: null });
    expect(f).toHaveBeenCalledWith('/p', { method: 'DELETE' });
  });
  it('returns the code of a refusal and nothing else of its body', async () => {
    expect(await send('POST', '/p', {}, answering(409, '{"code":"name_taken","message":"<b>x</b>"}'))).toEqual({ status: 409, code: 'name_taken' });
  });
  it('reads a body that is not JSON, and a network fault, as no code', async () => {
    expect(await send('POST', '/p', {}, answering(500, '<html>'))).toEqual({ status: 500, code: null });
    expect(await send('POST', '/p', {}, vi.fn<typeof fetch>(async () => Promise.reject(new TypeError('offline'))))).toEqual({ status: 0, code: null });
  });
});

describe('sendChange', () => {
  const who = { entity: { id: 'e1' }, member: { userId: 'u2' } };
  it('lowers with PATCH and removes with a bodyless DELETE', async () => {
    const f = answering(200, '{}');
    await sendChange({ ...who, kind: 'lower', to: 'viewer' }, f);
    await sendChange({ ...who, kind: 'remove' }, f);
    expect(f.mock.calls).toEqual([
      ['/api/v1/entities/e1/members/u2', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"role":"viewer"}' }],
      ['/api/v1/entities/e1/members/u2', { method: 'DELETE' }],
    ]);
  });
});

describe('outcomeOf', () => {
  const of = (status: number, code: string | null = null, checked = false) => outcomeOf({ status, code }, checked);
  it('asks for a fresh check only when the server says so  [red if: the page decides it, or another 403 opens it]', () => {
    expect(of(403, 'step_up_required')).toBe('step-up');
    expect(of(403, 'second_step_required')).toBe('failed');
    expect(of(403, 'cross_origin')).toBe('failed');
    expect(of(409, 'step_up_required')).toBe('failed');
  });
  it('never asks twice for one request  [red if: a refused retry opens the check again]', () => {
    expect(of(403, 'step_up_required', true)).toBe('failed');
  });
  it('applies on 200 and 204, signs in on 401, and fails otherwise', () => {
    expect([of(200), of(204, null, true), of(401), of(404, 'not_found'), of(409, 'multi_owner'), of(0)]).toEqual(['applied', 'applied', 'sign-in', 'failed', 'failed', 'failed']);
  });
});

// POLY-209: createEntity reads the new id, the copy's counts and a copy refusal by name; nothing else of the body.
describe('createEntity', () => {
  const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  it('201: the id and the counts, and no stray field  [red if: another field of the body is returned]', async () => {
    const r = await createEntity({ name: 'X' }, answer(201, { id: 'e1', categories: 50, others: 7, secret: 'no' }));
    expect(r).toEqual({ status: 201, code: null, id: 'e1', categories: 50, others: 7, refusal: null });
  });
  it('a copy_row refusal is read by its fields; a network fault is status 0', async () => {
    const r = await createEntity({}, answer(422, { code: 'copy_row', number: '1605', name: 'Accumulated depreciation', reason: 'bad_number' }));
    expect(r.refusal).toEqual({ code: 'copy_row', number: '1605', name: 'Accumulated depreciation', reason: 'bad_number' });
    expect(r.id).toBeNull();
    const f = await createEntity({}, (async () => { throw new Error('down'); }) as unknown as typeof fetch);
    expect(f.status).toBe(0);
  });
});

// POLY-209: Preview's wire rows are flat with a depth (root 0); the page rebuilds the tree from number order.
describe('treeOf', () => {
  it('each row’s parent is the last row one level up; the side follows class and contra  [red if: a child hangs under the wrong parent]', () => {
    const t = treeOf([
      { number: '1000', name: 'Assets', depth: 0, class: 'asset', contra: false, taxTag: null },
      { number: '1600', name: 'Fixed assets', depth: 1, class: 'asset', contra: false, taxTag: null },
      { number: '1605', name: 'Accumulated depreciation', depth: 2, class: 'asset', contra: true, taxTag: null },
      { number: '1900', name: 'Suspense', depth: 1, class: 'asset', contra: false, taxTag: null },
      { number: '3000', name: 'Equity', depth: 0, class: 'equity', contra: false, taxTag: null },
    ]);
    expect(t.map((r) => [r.number, r.parentId, r.normalSide])).toEqual([
      ['1000', null, 'debit'],
      ['1600', '1000', 'debit'],
      ['1605', '1600', 'credit'],
      ['1900', '1000', 'debit'],
      ['3000', null, 'credit'],
    ]);
  });
});
