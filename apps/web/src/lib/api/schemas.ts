// The /api/v1 request and response shapes (POLY-129 R3): the routes validate with them and openapi.ts publishes them. Server only:
// it reads the creatable types from @poly/tenancy. Zod stays in apps/web. Imports carry .ts so scripts/openapi.ts runs under node.
import { CREATABLE_TYPES, TAX_BY_TYPE, TAX_CLASSIFICATIONS, type CreatableType, type EntityMember, type EntitySummary } from '@poly/tenancy';
import { z } from 'zod';

const role = z.enum(['viewer', 'manager', 'owner']);

/** Trimmed, then 1 to 80 characters, none a control character. */
const entityName = z.string().trim().min(1).max(80).regex(/^\P{Cc}*$/u);

const createOf = <T extends CreatableType>(type: T) =>
  z.strictObject({ name: entityName, type: z.literal(type), taxClassification: z.enum(TAX_BY_TYPE[type]) });
const [first, ...rest] = CREATABLE_TYPES;
/** One shape per creatable type, each with its own tax classifications; any other key is refused. */
export const createEntityBody = z.discriminatedUnion('type', [createOf(first), ...rest.map(createOf)]);

/** Lower only: owner is not a value here (a raise is an offer the member accepts, POLY-174). */
export const lowerMemberBody = z.strictObject({ role: z.enum(['viewer', 'manager']) });

export const entitySummary = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  type: z.string().nullable(),
  taxClassification: z.enum(TAX_CLASSIFICATIONS),
  role,
  founder: z.boolean(),
  ownPerson: z.boolean(),
  ownerCount: z.int().min(0),
}) satisfies z.ZodType<EntitySummary>;

export const member = z.strictObject({
  userId: z.uuid(),
  name: z.string(),
  role,
  founder: z.boolean(),
  me: z.boolean(),
}) satisfies z.ZodType<Omit<EntityMember, 'entityId'>>;

export const created = z.strictObject({ id: z.uuid() });
export const entityParams = z.strictObject({ id: z.uuid() });
export const memberParams = z.strictObject({ id: z.uuid(), userId: z.uuid() });
export const health = z.strictObject({ ok: z.boolean() });

export const ERROR_CODES = [
  'unauthenticated',
  'second_step_required',
  'step_up_required',
  'cross_origin',
  'unsupported_media_type',
  'invalid',
  'not_found',
  'name_taken',
  'multi_owner',
  'founder',
  'last_owner',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
/** Every error body: a code and nothing else. */
export const errorBody = z.strictObject({ code: z.enum(ERROR_CODES) });
