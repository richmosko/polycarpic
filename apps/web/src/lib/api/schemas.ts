// The /api/v1 request and response shapes (POLY-129 R3): the routes validate with them and openapi.ts publishes them. Server only:
// it reads the creatable types from @poly/tenancy. Zod stays in apps/web. Imports carry .ts so scripts/openapi.ts runs under node.
import { ACCOUNT_TYPES } from '@poly/ledger';
import {
  CREATABLE_TYPES,
  TAX_BY_TYPE,
  TAX_CLASSIFICATIONS,
  type CreatableType,
  type EntityMember,
  type EntitySummary,
  type MyOffer,
  type Notice,
  type PendingInvitation,
} from '@poly/tenancy';
import { z } from 'zod';

const role = z.enum(['viewer', 'manager', 'owner']);

/**
 * Trimmed, then 1 to 80 characters, none a control character or a bidirectional control (U+202A-U+202E, U+2066-U+2069: the set
 * app.my_entity_members() strips from a member's name), so a name cannot reorder the text shown after it (seceng L1).
 */
const entityName = z.string().trim().min(1).max(80).regex(/^[^\p{Cc}\u202A-\u202E\u2066-\u2069]*$/u);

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

// Custodial accounts (POLY-108 ruling §4, §5; seceng S2). The full account number has no field anywhere: only its last four.
/** A name or an institution: the entity-name rule, free text with digits allowed (Principal P1 A). */
const custodialText = entityName;
/** Exactly four digits or letters; the route upper-cases it before it is stored (S2.2). */
const numberLast4 = z.string().regex(/^[0-9A-Za-z]{4}$/);
export const createCustodialBody = z.strictObject({
  name: custodialText,
  institution: custodialText,
  accountType: z.enum(ACCOUNT_TYPES),
  numberLast4: numberLast4.optional(),
});
/** A ledger decimal as text: up to 16 whole digits and 4 places, never a number. */
const amount = z.string().regex(/^-?\d{1,16}(\.\d{1,4})?$/);
/** One account as a read path shows it (the list, the page): the mask and nothing longer, S2.4. */
export const custodialAccount = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  institution: z.string(),
  accountType: z.enum(ACCOUNT_TYPES),
  numberLast4: z.string().regex(/^[0-9A-Z]{4}$/).nullable(),
  book: amount,
  cash: amount.nullable(),
  market: amount.nullable(),
  unrealized: amount.nullable(),
});
/** A lower's answer: the member, and the offered role the lower withdrew. */
export const loweredMember = member.extend({ withdrawnOffer: role.nullable() });
export const removedMember = z.strictObject({ withdrawnOffer: role.nullable() });
export const entityParams = z.strictObject({ id: z.uuid() });

// Import (POLY-64 ruling §6). The link body names a source and nothing else: no user, entity, grant, hash or sealed field (K21).
export const linkBody = z.strictObject({ provider: z.literal('fake') });
export const mapBody = z.strictObject({ custodialAccountId: z.uuid().nullable(), tracked: z.boolean().optional() });
export const providerAccountParams = z.strictObject({ id: z.uuid(), pa: z.uuid() });
export const providerAccount = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  numberMask: z.string().regex(/^[0-9A-Z]{4}$/).nullable(),
  tracked: z.boolean(),
  custodialAccountId: z.uuid().nullable(),
});
export const linkedConnection = z.strictObject({
  connection: z.strictObject({ id: z.uuid(), provider: z.string(), sourceType: z.string(), linkHealth: z.string() }),
  accounts: providerAccount.array(),
});
export const memberParams = z.strictObject({ id: z.uuid(), userId: z.uuid() });
export const health = z.strictObject({ ok: z.boolean() });

// Offers (POLY-174 R3, A1). A time goes out as an ISO string.
const time = z.iso.datetime();
/** Trimmed and lowercased, then an address of at most 254 characters. */
const invitedEmail = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const inviteBody = z.strictObject({ email: invitedEmail, role });
/** An offer is a raise, so viewer is not a value here. */
export const offerBody = z.strictObject({ userId: z.uuid(), role: z.enum(['manager', 'owner']) });
/** A token's shape alone: whether it names anything is the database's answer. */
export const lookupBody = z.strictObject({ token: z.string().length(43).regex(/^[A-Za-z0-9_-]+$/) });
export const emptyBody = z.strictObject({});
export const noticesReadBody = z.strictObject({ ids: z.array(z.uuid()).min(1).max(20) });
export const idParams = z.strictObject({ id: z.uuid() });

/** The owner's row as the route sends it: the entity is the one in the path. */
export const pendingInvitation = z.strictObject({
  id: z.uuid(),
  email: z.string(),
  role,
  offerUserId: z.uuid().nullable(),
  sentAt: time,
  expiresAt: time,
  status: z.enum(['sent', 'waiting_mfa', 'cap_reached', 'declined', 'expired', 'cancelled']),
  statusAt: time,
}) satisfies z.ZodType<Omit<PendingInvitation, 'entityId'>>;

export const myOffer = z.strictObject({
  id: z.uuid(),
  entityId: z.uuid(),
  entityName: z.string(),
  inviterName: z.string(),
  role,
  currentRole: role.nullable(),
  expiresAt: time,
  waiting: z.boolean(),
}) satisfies z.ZodType<MyOffer>;

export const offerLookup = z.union([z.strictObject({ id: z.uuid() }), z.strictObject({ joinedEntity: z.uuid() })]);
export const accepted = z.strictObject({ result: z.enum(['joined', 'raised', 'no_change', 'setup']), entityId: z.uuid() });

export const notice = z.strictObject({
  id: z.uuid(),
  kind: z.enum(['joined', 'declined', 'cap_reached', 'cancelled', 'offer_accepted', 'offer_declined', 'offer_cancelled']),
  entityId: z.uuid(),
  entityName: z.string(),
  subject: z.string().nullable(),
  role,
  createdAt: time,
  read: z.boolean(),
}) satisfies z.ZodType<Notice>;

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
  'already_member',
  'not_higher',
  'send_limit',
  'too_many',
  'link_unavailable',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
/** Every error body: a code and nothing else. */
export const errorBody = z.strictObject({ code: z.enum(ERROR_CODES) });
