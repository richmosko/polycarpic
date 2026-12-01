// POLY-129 R4: changes go to /api/v1 as JSON, and only a status and a code come back to the page (seceng S7).
import { describe, expect, it, vi } from 'vitest';
import { outcomeOf, send, sendChange } from './api';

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
