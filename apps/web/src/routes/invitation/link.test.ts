import { describe, expect, it, vi } from 'vitest';
import { lookUp, signUpPath, takeToken } from './link';

const CODE = 'kq3V0x9dLm2Tz8pYwR4uNc7aHf1sJbE6oGiXyQ5-_tA';
const ID = '2d9e3f74-8c2a-4e6d-9f77-3b4c5d6e7f80';
const answering = (status: number, body: unknown) => vi.fn(async (_u: string | URL | Request, _i?: RequestInit) => new Response(JSON.stringify(body), { status }));

describe('the emailed link', () => {
  it('takes the token and leaves a clean address [red if: the token stays in the address bar]', () => {
    expect(takeToken(`https://poly.test/invitation?token=${CODE}`)).toEqual({ token: CODE, clean: '/invitation' });
    expect(takeToken('https://poly.test/invitation?token=garbled&x=1#h')).toEqual({ token: 'garbled', clean: '/invitation?x=1#h' });
    expect(takeToken('https://poly.test/invitation')).toEqual({ token: null, clean: '/invitation' });
  });
  it('hands the token to Sign up, the one place it goes in an address (POLY-87’s hold)', () => {
    expect(signUpPath(CODE)).toBe(`/sign-up?invitation=${CODE}`);
    expect(signUpPath(null)).toBe('/sign-up');
  });
  it('sends the token in a request body only [red if: it is put in the URL]', async () => {
    const f = answering(200, { id: ID });
    await lookUp(CODE, f);
    expect(f.mock.calls[0]![0]).toBe('/api/v1/me/offers/lookup');
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body))).toEqual({ token: CODE });
  });
  it('goes to the offer, or says it was already joined', async () => {
    expect(await lookUp(CODE, answering(200, { id: ID }))).toEqual({ kind: 'offer', id: ID });
    expect(await lookUp(CODE, answering(200, { joinedEntity: ID }))).toEqual({ kind: 'joined', entityId: ID });
  });
  it('gives every link that finds nothing the same answer, by status alone [red if: one dead case reads differently]', async () => {
    for (const [status, body] of [[404, { code: 'not_found' }], [404, {}], [400, { code: 'invalid' }]] as const) expect(await lookUp(CODE, answering(status, body))).toEqual({ kind: 'dead' });
  });
  it('tells the rate limit and a lapsed session apart from a fault, and follows no id that is not a uuid', async () => {
    expect(await lookUp(CODE, answering(429, { code: 'too_many' }))).toEqual({ kind: 'too-many' });
    expect(await lookUp(CODE, answering(401, {}))).toEqual({ kind: 'signed-out' });
    expect(await lookUp(CODE, answering(500, {}))).toEqual({ kind: 'failed' });
    expect(await lookUp(CODE, answering(200, { id: '../x' }))).toEqual({ kind: 'failed' });
    expect(await lookUp(CODE, vi.fn(async () => Promise.reject(new Error('offline'))))).toEqual({ kind: 'failed' });
  });
});
