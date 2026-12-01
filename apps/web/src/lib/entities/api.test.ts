// POLY-129 R4: changes go to /api/v1 as JSON, and only a status and a code come back to the page (seceng S7).
import { describe, expect, it, vi } from 'vitest';
import { send } from './api';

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
