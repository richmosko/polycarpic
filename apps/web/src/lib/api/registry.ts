// Every /api/v1 route (POLY-129 R3): scripts/openapi.ts builds apps/web/openapi/openapi.json from this list, and registry.test.ts fails when
// a +server.ts under routes/api/v1 has a method that is not here.
import type { z } from 'zod';
import { createEntityBody, created, entityParams, entitySummary, errorBody, health, lowerMemberBody, member, memberParams } from './schemas.ts';

export interface ApiResponse {
  description: string;
  schema?: z.ZodType;
}
export interface ApiRoute {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  /** OpenAPI path: `{name}` for a route parameter. */
  path: string;
  summary: string;
  /** No session is needed. */
  public?: boolean;
  request?: { params?: z.ZodObject; body?: z.ZodType };
  responses: Record<number, ApiResponse>;
}

const ok = (description: string, schema?: z.ZodType): ApiResponse => ({ description, ...(schema ? { schema } : {}) });
const refusal = (description: string): ApiResponse => ({ description, schema: errorBody });

/** Every route with a session answers 401, and 403 while the sign-in gate holds (hooks.server.ts). */
const unauthenticated = refusal('unauthenticated: no live session');
const gated = refusal('second_step_required');
/** A changing route also refuses a missing or foreign Origin, and a body that is not JSON. */
const changing = {
  401: unauthenticated,
  403: refusal('cross_origin (a missing or foreign Origin) or second_step_required'),
};
const notJson = refusal('unsupported_media_type: the body is not application/json');
const memberRefusals = {
  ...changing,
  403: refusal('cross_origin (a missing or foreign Origin), second_step_required, or step_up_required (no fresh confirmation)'),
  404: refusal("not_found: no such member, the caller is not an owner, a raise, the same role, or the caller's own row"),
  409: refusal('multi_owner, founder or last_owner'),
};

export const ROUTES: readonly ApiRoute[] = [
  {
    method: 'GET',
    path: '/api/v1/health',
    summary: 'Whether the app can answer',
    public: true,
    responses: { 200: ok('Healthy', health), 503: ok('Not healthy', health) },
  },
  {
    method: 'GET',
    path: '/api/v1/entities',
    summary: 'The entities the caller holds a role on',
    responses: { 200: ok("The entities, the caller's own Person first", entitySummary.array()), 401: unauthenticated, 403: gated },
  },
  {
    method: 'POST',
    path: '/api/v1/entities',
    summary: 'Create an entity; the caller becomes its founder and owner',
    request: { body: createEntityBody },
    responses: { 201: ok('Created', created), 400: refusal('invalid'), ...changing, 409: refusal('name_taken'), 415: notJson },
  },
  {
    method: 'GET',
    path: '/api/v1/entities/{id}/members',
    summary: 'The members of an entity the caller may see',
    request: { params: entityParams },
    responses: {
      200: ok('The members; a viewer sees only their own row', member.array()),
      401: unauthenticated,
      403: gated,
      404: refusal('not_found: the caller is not a member, or there is no such entity'),
    },
  },
  {
    method: 'PATCH',
    path: '/api/v1/entities/{id}/members/{userId}',
    summary: "Lower another member's role (owners only)",
    request: { params: memberParams, body: lowerMemberBody },
    responses: { 200: ok('The member with the new role', member), 400: refusal('invalid'), ...memberRefusals, 415: notJson },
  },
  {
    method: 'DELETE',
    path: '/api/v1/entities/{id}/members/{userId}',
    summary: 'Remove another member (owners only)',
    request: { params: memberParams },
    responses: { 204: ok('Removed'), ...memberRefusals, 415: notJson },
  },
];
