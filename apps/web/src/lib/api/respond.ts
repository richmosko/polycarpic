// What every /api/v1 route answers with (POLY-129 R3, seceng S7): JSON, never stored, and an error that is a code and nothing else.
import { HttpError } from '@poly/auth/web';
import { NoLiveSession } from '@poly/db';
import type { z } from 'zod';
import type { ErrorCode } from './schemas.ts';

export function reply(status: number, body?: unknown): Response {
  const headers: Record<string, string> = { 'cache-control': 'no-store' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
}

export const refuse = (status: number, code: ErrorCode): Response => reply(status, { code });

/** The body parsed by its schema; a body that is not JSON or not that shape is 400 `invalid`. */
export async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new HttpError(400, 'invalid');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, 'invalid');
  return parsed.data;
}

/**
 * Runs a route with the request's handle. hooks.server.ts has already refused a request with none; this answers the same if a route
 * is reached without it, or the session dies before the route's own transaction. A refusal is answered; anything else is thrown (500).
 */
export async function withHandle(locals: { handle?: string }, work: (handle: string) => Promise<Response>): Promise<Response> {
  if (!locals.handle) return refuse(401, 'unauthenticated');
  try {
    return await work(locals.handle);
  } catch (e) {
    if (e instanceof HttpError) return refuse(e.status, e.code as ErrorCode);
    if (e instanceof NoLiveSession) return refuse(401, 'unauthenticated');
    throw e;
  }
}
