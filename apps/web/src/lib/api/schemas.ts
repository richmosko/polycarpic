// The /api/v1 request and response shapes (POLY-129 R3): the routes validate with them and openapi.ts publishes them. Server only:
// it reads the creatable types from @poly/tenancy. Zod stays in apps/web. Imports carry .ts so scripts/openapi.ts runs under node.
import { LINKABLE_PROVIDERS, type LinkableProviderId } from '@poly/import';
import { ACCOUNT_TYPES, COPY_ROW_REASONS, MANUAL_MAX_LINES } from '@poly/ledger';
import { CHECK_CODES, GATES, MAX_GROUP_ROWS, MAX_MANAGER_LINES, MAX_SELECTED_ROWS, hasControls, lineAmountOk, MAX_MEMO } from '@poly/posting/checks';
import {
  CHART_TEMPLATES,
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

/** POLY-209 §2: the chart a new entity starts with. Any type may name any of the four; absent, the type's template. */
export const chartTemplateKey = z.enum(CHART_TEMPLATES);
const createOf = <T extends CreatableType>(type: T) =>
  z.strictObject({
    name: entityName,
    type: z.literal(type),
    taxClassification: z.enum(TAX_BY_TYPE[type]),
    chartTemplate: chartTemplateKey.optional(),
    copyFrom: z.uuid().optional(),
  });
const [first, ...rest] = CREATABLE_TYPES;
/** One shape per creatable type, each with its own tax classifications; any other key is refused. A template or a copy, never both. */
export const createEntityBody = z
  .discriminatedUnion('type', [createOf(first), ...rest.map(createOf)])
  .refine((b) => b.chartTemplate === undefined || b.copyFrom === undefined, { message: 'chartTemplate or copyFrom, not both' });

/** POLY-209 §2 reads: the chooser's options (each with the types it preselects for) and the entities whose chart the caller may copy. */
const chartCounts = { categories: z.int().min(0), others: z.int().min(0) };
export const chartChoices = z.strictObject({
  templates: z.array(z.strictObject({ key: chartTemplateKey, ...chartCounts, suggests: z.array(z.string()), othersEquity: z.boolean() })),
  sources: z.array(z.strictObject({ id: z.uuid(), name: z.string(), type: z.string().nullable(), ...chartCounts })),
});
export const chartTemplateParams = z.strictObject({ key: chartTemplateKey });
/** A Preview: the chart the choice gives, flat in number order. `system` rows are every chart's own; the counts are the rest. */
export const chartPreview = z.strictObject({
  rows: z.array(
    z.strictObject({
      number: z.string(),
      name: z.string(),
      depth: z.int().min(0),
      class: z.enum(['asset', 'liability', 'equity', 'income', 'expense']),
      contra: z.boolean(),
      taxTag: z.string().nullable(),
      system: z.boolean(),
    }),
  ),
  ...chartCounts,
});
/** The copy's two refusals that carry more than a code (Addendum 1 §1). `copy_source` is a plain error body (404). */
/** The 201 of a copy (Addendum 5): the new id and the copied counts, for the created toast. */
export const copied = z.strictObject({ id: z.uuid(), categories: z.int().min(0), others: z.int().min(0) });
export const copyTooLarge = z.strictObject({ code: z.literal('copy_too_large'), cap: z.int().min(1) });
export const copyRowRefused = z.strictObject({ code: z.literal('copy_row'), number: z.string(), name: z.string(), reason: z.enum(COPY_ROW_REASONS) });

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
  userId: z.uuid().nullable(),
  name: z.string(),
  role,
  founder: z.boolean(),
  me: z.boolean(),
}) satisfies z.ZodType<Omit<EntityMember, 'entityId'>>;

export const created = z.strictObject({ id: z.uuid() });

// Custodial accounts (POLY-108 ruling §4, §5; seceng S2). The full account number has no field anywhere: only its last four.
// POLY-190 C8: a custodial name becomes a sub-account name, so it refuses every character the account-name CHECK refuses.
/** A name or an institution: the entity-name rule, free text with digits allowed (Principal P1 A). */
const custodialText = z.string().trim().min(1).max(80)
  .regex(/^[^\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180d\u180e\u180f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff9-\ufffb\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]*$/u)
  // POLY-313: the emoji presentation mark where it changes nothing drawn, as the account-name CHECK refuses it.
  .refine((v) => !/(?:^|[^0-9#*\u00a9\u00ae\u203c\u2049\u2122\u2139\u2194-\u2199\u21a9-\u21aa\u2328\u23cf\u23ed-\u23ef\u23f1-\u23f2\u23f8-\u23fa\u24c2\u25aa-\u25ab\u25b6\u25c0\u25fb-\u25fc\u2600-\u2604\u260e\u2611\u2618\u261d\u2620\u2622-\u2623\u2626\u262a\u262e-\u262f\u2638-\u263a\u2640\u2642\u265f-\u2660\u2663\u2665-\u2666\u2668\u267b\u267e\u2692\u2694-\u2697\u2699\u269b-\u269c\u26a0\u26a7\u26b0-\u26b1\u26c8\u26cf\u26d1\u26d3\u26e9\u26f0-\u26f1\u26f4\u26f7-\u26f9\u2702\u2708-\u2709\u270c-\u270d\u270f\u2712\u2714\u2716\u271d\u2721\u2733-\u2734\u2744\u2747\u2763-\u2764\u27a1\u2934-\u2935\u2b05-\u2b07\u3030\u303d\u3297\u3299\u{1f170}-\u{1f171}\u{1f17e}-\u{1f17f}\u{1f202}\u{1f237}\u{1f321}\u{1f324}-\u{1f32c}\u{1f336}\u{1f37d}\u{1f396}-\u{1f397}\u{1f399}-\u{1f39b}\u{1f39e}-\u{1f39f}\u{1f3cb}-\u{1f3ce}\u{1f3d4}-\u{1f3df}\u{1f3f3}\u{1f3f5}\u{1f3f7}\u{1f43f}\u{1f441}\u{1f4fd}\u{1f549}-\u{1f54a}\u{1f56f}-\u{1f570}\u{1f573}-\u{1f579}\u{1f587}\u{1f58a}-\u{1f58d}\u{1f590}\u{1f5a5}\u{1f5a8}\u{1f5b1}-\u{1f5b2}\u{1f5bc}\u{1f5c2}-\u{1f5c4}\u{1f5d1}-\u{1f5d3}\u{1f5dc}-\u{1f5de}\u{1f5e1}\u{1f5e3}\u{1f5e8}\u{1f5ef}\u{1f5f3}\u{1f5fa}\u{1f6cb}\u{1f6cd}-\u{1f6cf}\u{1f6e0}-\u{1f6e5}\u{1f6e9}\u{1f6f0}\u{1f6f3}])\ufe0f|[0-9#*]\ufe0f(?:$|[^\u20e3])/u.test(v));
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
export const linkBody = z.strictObject({ provider: z.enum(LINKABLE_PROVIDERS.map((p) => p.id) as [LinkableProviderId, ...LinkableProviderId[]]) });
/** POLY-220 §5: a map that opens a feed range names its start; `tracked` is no longer a field (the database sets it from the map). */
const mapToBody = z.strictObject({ custodialAccountId: z.uuid().nullable(), feedStart: z.iso.date().optional() }).refine((b) => b.custodialAccountId !== null || b.feedStart === undefined, { message: 'an unmap names no feed start' });
/** POLY-221 C1: the connect window's "Add a new account": the custodial account is created and mapped in one transaction, matched on the provider account. */
export const createAndMapBody = z.strictObject({ create: createCustodialBody, feedStart: z.iso.date().optional() });
export const mapBody = z.union([mapToBody, createAndMapBody]);
export const providerAccountParams = z.strictObject({ id: z.uuid(), pa: z.uuid() });
export const providerAccount = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  numberMask: z.string().regex(/^[0-9A-Z]{4}$/).nullable(),
  tracked: z.boolean(),
  custodialAccountId: z.uuid().nullable(),
  lastRow: z.iso.date().nullable().optional(),
  // POLY-253 seams §2: the provider's type and institution (untrusted, stored cleaned), and the feed start while the first import is pending.
  accountType: z.enum(['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card']).nullable(),
  institutionName: z.string().min(1).max(80).nullable(),
  historyFrom: z.iso.date().nullable(),
});
/** POLY-253: the history depth a provider declares, in whole days; null when it declares none. */
const historyDays = z.number().int().min(1).nullable();
export const linkedConnection = z.strictObject({
  connection: z.strictObject({ id: z.uuid(), provider: z.string(), sourceType: z.string(), linkHealth: z.string(), historyDays }),
  accounts: providerAccount.array(),
});
// POLY-194 §4. One connection as the page reads it. Nothing sealed, no grant, no user id: `linkedByMe` and `canUnlink` are the caller's own.
export const connectionView = z.strictObject({
  id: z.uuid(),
  provider: z.string(),
  providerName: z.string(),
  sourceType: z.string(),
  linkHealth: z.string(),
  historyDays,
  state: z.enum(['linked', 'unlinking', 'unlinked']),
  linkedAt: z.iso.datetime(),
  unlinkedAt: z.iso.datetime().nullable(),
  linkedByMe: z.boolean(),
  canUnlink: z.boolean(),
  canSync: z.boolean(),
  syncRequestedAt: z.iso.datetime().nullable(),
  syncFreeAt: z.iso.datetime().nullable(),
  canAskAgain: z.boolean(),
  accounts: providerAccount.array(),
  lastBatch: z.strictObject({ status: z.string(), startedAt: z.iso.datetime(), finishedAt: z.iso.datetime().nullable(), inserted: z.number().int(), duplicate: z.number().int(), failureCode: z.string().nullable(), failureRows: z.number().int().nullable() }).nullable(),
  /** POLY-221 C2: when the connection's data was last good, the newest finished `done` batch; null when it has none. */
  lastSyncedAt: z.iso.datetime().nullable(),
  forReview: z.number().int().min(0),
});
export const connectionsPageBody = z.strictObject({
  canLink: z.boolean(),
  canMap: z.boolean(),
  canSchedule: z.boolean(),
  importSchedule: z.strictObject({ schedule: z.enum(['6h', '12h', 'daily', 'off']), isDefault: z.boolean() }).nullable(),
  linkOn: z.boolean(),
  providers: z.strictObject({ id: z.string(), name: z.string(), description: z.string(), group: z.enum(['bank', 'file', 'test']), historyDays }).array(),
  connections: connectionView.array(),
});
export const unlinkedAnswer = z.strictObject({ id: z.uuid(), state: z.literal('unlinking') });
export const connectionParams = z.strictObject({ id: z.uuid(), cid: z.uuid() });
// POLY-204 ruling §3. Sync now answers 202 for a new or an already pending request; a spent provider allowance is 429 `provider_limit` with
// the time it frees (ISO-8601 UTC), distinct from the route's own 429 `too_many`.
export const syncAnswer = z.strictObject({ id: z.uuid(), state: z.literal('queued'), requestedAt: z.iso.datetime() });
/** `retryAt` null: the provider leaves Sync now no share of its allowance (SC5). */
export const providerLimitRefusal = z.strictObject({ code: z.literal('provider_limit'), retryAt: z.iso.datetime().nullable() });
/** The four choices, in the drawn order. */
export const importSchedule = z.enum(['6h', '12h', 'daily', 'off']);
export const importScheduleBody = z.strictObject({ schedule: importSchedule });
export const importScheduleView = z.strictObject({ schedule: importSchedule, isDefault: z.boolean() });
export const importScheduleAnswer = z.strictObject({ schedule: importSchedule });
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
  kind: z.enum(['joined', 'declined', 'cap_reached', 'cancelled', 'offer_accepted', 'offer_declined', 'offer_cancelled', 'member_joined', 'member_role_changed', 'member_removed', 'access_ended', 'own_role_changed', 'link_principal_invalid', 'link_token_expired', 'link_stale', 'import_failed']),
  entityId: z.uuid(),
  entityName: z.string(),
  subject: z.string().nullable(),
  role: role.nullable(),
  fromRole: role.nullable().optional(),
  since: time.nullable().optional(),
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
  'forbidden',
  'already_posted',
  'stale',
  'changed',
  'needs_review',
  'gate_failed',
  'before_opening',
  'invalid_account',
  'bad_account',
  'rule_not_possible',
  'rule_limit_reached',
  'rule_exists',
  'export_too_large',
  'too_large',
  'bad_parent',
  'bad_tag',
  'bad_name',
  'range_full',
  'duplicate',
  'not_editable',
  'has_children',
  'has_balance',
  'in_use',
  'unbalanced',
  'inactive_account',
  'not_postable',
  'future_date',
  'already_corrected',
  'opening_exists',
  'not_correctable',
  // POLY-290: a correction of an imported entry that names what the entry already has
  'unchanged',
  'not_adjustable',
  'before_feed',
  'in_feed_range',
  'hand_entry_after',
  'import_posted',
  'in_hand_range',
  'feed_overlap',
  'feed_open',
  // POLY-221 C1: a replayed create-and-map with another feed start
  'already_linked',
  // POLY-219 ruling §4: the import correction's commit-time refusal
  'import_check',
  // POLY-222 ruling §5: ungroup a posted imported entry
  'ungroup_groups',
  'ungroup_unmatched',
  // POLY-223 ruling §4: combine posted imported entries
  'combine_entries',
  // POLY-215 ruling §3: Edit's contra change
  'contra_has_entries',
  'contra_has_children',
  'contra_parent',
  // POLY-209 ruling §2: the copy of another entity's chart
  'copy_source',
  'copy_too_large',
  'copy_row',
  // POLY-212 §6 and Addendum 1: Move account
  'same_parent',
  'cycle',
  'wrong_class',
  'too_deep',
  'move_too_large',
  'preview_stale',
  'busy',
  // POLY-190 C9: Make active under an inactive account
  'parent_inactive',
  // POLY-212 (the Principal, from POLY-206): an equity account may not be named Retained earnings or Net income
  'reserved_name',
  // POLY-225 §4: header search's query outside 2 to 100 characters or a body off its shape, and its 3 s limit
  'bad_query',
  'search_timeout',
  // POLY-204 §3: Sync now on a connection whose link needs attention, and the provider's spent allowance (its body also carries retryAt)
  'link_unhealthy',
  'provider_limit',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
/** Every error body: a code and nothing else. */
export const errorBody = z.strictObject({ code: z.enum(ERROR_CODES) });

// The export (POLY-110 R2, R7). The re-check's body is the file's header line and nothing else of the file. Every field is bounded; `entity.name`
// is accepted and dropped (RV3.2): it is never passed to the database, logged or echoed.
const exportHash = z.string().regex(/^[0-9a-f]{64}$/);
const exportTableName = z.string().regex(/^[a-z_]{1,30}\.[a-z_]{1,50}$/);
export const recheckBody = z.strictObject({
  format: z.literal('polycarpic.export'),
  format_version: z.literal(1),
  entity: z.strictObject({ id: z.uuid(), type: z.string().max(40), name: z.string().max(1024).optional() }),
  exported_at: z.string().max(40),
  marker: z.string().regex(/^[0-9]{1,19}$/),
  head: z.strictObject({ journal_number: z.string().regex(/^[1-9][0-9]{0,18}$/), entry_hash: exportHash, alg_version: z.union([z.literal(1), z.literal(2)]) }).nullable(),
  head_reason: z.literal('no_posted_entries').nullable(),
  tables: z.array(exportTableName).max(64),
  counts: z.record(exportTableName, z.int().min(0)),
  rows: z.int().min(0),
});
export const recheckResult = z.strictObject({
  result: z.enum(['unchanged', 'changed', 'not_reached', 'no_head', 'not_this_entity']),
  journal_number: z.string().nullable(),
  code: z.enum(['entry_unchained', 'chain_orphan', 'number_gap', 'unknown_alg', 'downgrade', 'prev_mismatch', 'hash_mismatch', 'head_differs']).nullable(),
});

// Import review and posting (POLY-191 ruling §5, Addendum 5). Every body is strict: a rule is asked for by a flag alone (D48), a bank line is
// never sent, and the server checks the account, the version and the row again.
/** L1: a positive amount in dollars and cents, as text. */
const lineAmount = z.string().refine(lineAmountOk);
/** At most 500 characters, none a control or bidirectional character (D31): refused, never stripped. */
const draftMemo = z.string().refine((t) => [...t].length <= MAX_MEMO && !hasControls(t));
const draftVersion = z.int().min(0).max(2_147_483_647);
const postedDate = z.iso.date();
const rawAmount = z.string().regex(/^-?\d{1,16}(\.\d{1,4})?$/);
const managerLine = z.strictObject({ accountId: z.uuid().nullable(), side: z.enum(['debit', 'credit']), amount: lineAmount, memo: draftMemo.nullable() });
const rowShown = { rawTransactionId: z.uuid(), draftVersion, amount: rawAmount, postedDate };
const distinct = (rows: readonly { rawTransactionId: string }[]) => new Set(rows.map((r) => r.rawTransactionId.toLowerCase())).size === rows.length;
/** What an inline Post or a Post selected row showed (D36). */
const basis = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('rule'), ruleId: z.uuid(), ruleVersion: z.int().min(1), accountId: z.uuid() }),
  z.strictObject({ kind: z.literal('provider_category'), mapId: z.uuid(), mapVersion: z.int().min(1), accountId: z.uuid() }),
  z.strictObject({ kind: z.literal('saved'), line: managerLine }),
]);

/** The dialog's Post (one row or a group), or an inline Post: one row with its basis, which makes no rule (D48). */
export const postBody = z
  .strictObject({
    rows: z.array(z.strictObject({ ...rowShown, basis: basis.optional() })).min(1).max(MAX_GROUP_ROWS).refine(distinct),
    lines: z.array(managerLine).min(1).max(MAX_MANAGER_LINES),
    memo: draftMemo.nullable().optional(),
    createRule: z.boolean().optional(),
  })
  .refine((b) => b.rows.length === 1 || b.rows.every((r) => !r.basis))
  .refine((b) => !b.createRule || (b.rows.length === 1 && !b.rows[0]!.basis && b.lines.length === 1 && b.lines[0]!.accountId !== null));
export const postSelectedBody = z.strictObject({ rows: z.array(z.strictObject({ ...rowShown, basis })).min(1).max(MAX_SELECTED_ROWS).refine(distinct) });

export const saveBody = z
  .strictObject({ draftVersion, lines: z.array(managerLine).max(MAX_MANAGER_LINES).nullable(), memo: draftMemo.nullable(), createRule: z.boolean().optional() })
  .refine((b) => !b.createRule || (b.lines?.length === 1 && b.lines[0]!.accountId !== null));

export const draftParams = z.strictObject({ id: z.uuid(), rawTransactionId: z.uuid() });
// Accounts and bank categories (POLY-210 ruling §8, POLY-65 Addenda 1 to 3). Every body is strict; a name is cleaned and bounded by the ledger, so the
// route only caps its size.
export const accountParams = z.strictObject({ id: z.uuid(), accountId: z.uuid() });
const TAX_TAG_CODE = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);
// taxTag is required under a category group and refused elsewhere: the ledger decides, so the body only bounds its shape.
export const createAccountBody = z.strictObject({ parentId: z.uuid(), name: z.string().max(400), taxTag: TAX_TAG_CODE.optional(), contra: z.boolean().optional() });
// The ledger owns the length rule: an empty name is `bad_name` (422), not a shape error. Exactly one of a name, a state, or (POLY-215) Edit's
// name and contra flag together.
export const patchAccountBody = z.union([
  z.strictObject({ name: z.string().max(400) }),
  z.strictObject({ inactive: z.boolean() }),
  z.strictObject({ name: z.string().max(400), contra: z.boolean() }),
]);
const custodialType = z.enum(['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card', 'tax_authority']);
const chartGroup = z.enum(['income', 'investment_expense', 'deductible_expense', 'living_expense']);
/** POLY-206: a signed amount at two decimals, as the GL reads send every figure. */
const money2 = z.string().regex(/^-?[0-9]{1,16}\.[0-9]{2}$/);
const unsigned2 = z.string().regex(/^[0-9]{1,16}\.[0-9]{2}$/);
const chartRow = z.strictObject({
  id: z.uuid(),
  number: z.string(),
  name: z.string(),
  parentId: z.uuid().nullable(),
  depth: z.int().min(0),
  class: z.enum(['asset', 'liability', 'equity', 'income', 'expense']),
  group: chartGroup.nullable(),
  taxTag: z.string().nullable(),
  natureClass: z.string().nullable(),
  custodial: z.strictObject({ id: z.uuid(), name: z.string(), institution: z.string(), accountType: z.string(), numberLast4: z.string().nullable() }).nullable(),
  postable: z.boolean(),
  inactive: z.boolean(),
  add: z.strictObject({ ledger: z.boolean(), custodialTypes: z.array(custodialType), preselect: z.enum(['custodial', 'ledger']) }).nullable(),
  canRename: z.boolean(),
  canDeactivate: z.boolean(),
  canReactivate: z.boolean(),
  canRemove: z.boolean(),
  normalSide: z.enum(['debit', 'credit']),
  contra: z.boolean(),
  contraLock: z.enum(['parent', 'entries', 'children']).nullable(),
  canEnter: z.boolean(),
  opening: z.strictObject({ entryId: z.uuid(), journalNumber: z.string() }).nullable(),
  canOpen: z.boolean(),
  canAdjust: z.boolean(),
  feedRanges: z.array(z.strictObject({ start: z.iso.date(), end: z.iso.date().nullable() })),
  canMove: z.boolean(),
  systemKey: z.string().nullable(),
  balance: money2,
  total: money2,
});
export const chartTree = z.strictObject({
  accounts: z.array(chartRow),
  tags: z.array(z.strictObject({ code: z.string(), chartGroup: z.string() })),
  canEdit: z.boolean(),
  pageCustodialTypes: z.array(custodialType),
  asOf: z.iso.date(),
  period: z.strictObject({ from: z.iso.date(), to: z.iso.date() }),
  // G13: two decimals and nothing that names an account.
  equity: z.strictObject({ retainedEarnings: money2, netIncome: money2 }),
});

// ---- General Ledger reads (POLY-206; seceng G4, G6, G13). Every response is strict; a key the read adds that is not here is a 500. ------------
const accountClass = z.enum(['asset', 'liability', 'equity', 'income', 'expense']);
const side = z.enum(['debit', 'credit']);
const ledgerPostedBy = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('member'), name: z.string() }),
  z.strictObject({ kind: z.literal('former') }),
]);
const entryStatus = z.enum(['posted', 'corrected', 'reversed', 'reversal']);
const glJournalNumber = z.string().regex(/^[1-9][0-9]{0,18}$/);
const pageSize = z.union([z.literal(25), z.literal(50), z.literal(100)]);
const pageNo = z.int().min(1).max(100000);
export const ledgerAccountParams = accountParams;
/** The query strings, for the OpenAPI document; the ledger read checks each value after its entity gate (400 `invalid`, G8). */
export const registerQuery = z.strictObject({ page: z.string().optional(), size: z.enum(['25', '50', '100']).optional() });
export const journalQuery = z.strictObject({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  sort: z.enum(['date_desc', 'date_asc', 'amount_desc', 'amount_asc', 'jid_desc', 'jid_asc']).optional(),
  page: z.string().optional(),
  size: z.enum(['25', '50', '100']).optional(),
  focus: z.uuid().optional(),
});
export const ledgerEntryParams = z.strictObject({ id: z.uuid(), entryId: z.uuid() });
export const accountRegister = z.strictObject({
  account: z.strictObject({
    id: z.uuid(),
    number: z.string(),
    name: z.string(),
    path: z.string(),
    class: accountClass,
    normalSide: side,
    contra: z.boolean(),
    inactive: z.boolean(),
    custodial: z.strictObject({ id: z.uuid(), name: z.string(), institution: z.string(), accountType: z.string(), numberLast4: z.string().nullable() }).nullable(),
  }),
  asOf: z.iso.date(),
  balance: money2,
  rows: z.array(
    z.strictObject({
      entryId: z.uuid(),
      journalNumber: glJournalNumber,
      postingDate: z.iso.date(),
      description: z.string(),
      status: entryStatus,
      debit: unsigned2,
      credit: unsigned2,
      balance: money2,
      lastOfYear: z.boolean(),
      link: z.strictObject({ journalNumber: glJournalNumber, postingDate: z.iso.date() }).nullable(),
    }),
  ),
  page: pageNo,
  size: pageSize,
  total: z.int().min(0),
});
export const journalList = z.strictObject({
  rows: z.array(
    z.strictObject({
      entryId: z.uuid(),
      journalNumber: glJournalNumber,
      postingDate: z.iso.date(),
      description: z.string(),
      postedBy: ledgerPostedBy,
      status: entryStatus,
      amount: unsigned2,
      reverses: glJournalNumber.nullable(),
      reversedBy: glJournalNumber.nullable(),
      corrects: z.array(glJournalNumber),
    }),
  ),
  from: z.iso.date(),
  to: z.iso.date(),
  sort: z.enum(['date_desc', 'date_asc', 'amount_desc', 'amount_asc', 'jid_desc', 'jid_asc']),
  page: pageNo,
  size: pageSize,
  total: z.int().min(0),
  allTotal: z.int().min(0),
});
const entryLeg = z.strictObject({
  accountId: z.uuid(),
  number: z.string(),
  path: z.string(),
  side,
  amount: unsigned2,
  memo: z.string().nullable(),
  taxTag: z.string().nullable(),
  class: accountClass,
  normalSide: side,
  contra: z.boolean(),
  custodial: z.boolean(),
});
export const ledgerEntry = z.strictObject({
  entryId: z.uuid(),
  journalNumber: glJournalNumber,
  postingDate: z.iso.date(),
  description: z.string(),
  postedBy: ledgerPostedBy,
  postedAt: z.iso.datetime(),
  status: entryStatus,
  source: z.enum(['import', 'entry', 'opening', 'adjustment']),
  amount: unsigned2,
  lines: z.array(entryLeg),
  trail: z.array(
    z.strictObject({
      journalNumber: glJournalNumber,
      role: z.enum(['original', 'reversal']),
      depth: z.int().min(1),
      postingDate: z.iso.date(),
      postedBy: ledgerPostedBy,
      postedAt: z.iso.datetime(),
      lines: z.array(entryLeg),
      replacedBy: z.array(z.strictObject({ entryId: z.uuid(), journalNumber: glJournalNumber, rawTransactionId: z.uuid().nullable() })),
    }),
  ),
  reverses: glJournalNumber.nullable(),
  reversedBy: glJournalNumber.nullable(),
  canCorrect: z.boolean(),
});
export const accountMade = z.strictObject({ id: z.uuid(), number: z.string() });
export const providerCategoryParams = entityParams;
const providerId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
export const putProviderCategoryBody = z.strictObject({
  provider: providerId,
  providerCategory: z.string().min(1).max(100),
  accountId: z.uuid().nullable(),
  mapVersion: z.int().min(1).optional(),
});
export const providerCategoryList = z.strictObject({
  items: z.array(
    z.strictObject({
      provider: z.string(),
      providerCategory: z.string(),
      waiting: z.int().min(0),
      map: z
        .strictObject({
          mapId: z.uuid(),
          mapVersion: z.int(),
          account: z.strictObject({ id: z.uuid(), number: z.string(), path: z.string(), taxTag: z.string().nullable(), inactive: z.boolean() }).nullable(),
        })
        .nullable(),
    }),
  ),
  canEdit: z.boolean(),
});
/** A set answers `{ mapId, mapVersion }`; a clear answers `{}`. */
export const providerCategoryMapped = z.union([z.strictObject({ mapId: z.uuid(), mapVersion: z.int() }), z.strictObject({})]);
export const accountChanged = z.strictObject({ id: z.uuid() });
// Move account (POLY-212 §6). A parentId that is not a string, or an `expect` that is not an array of 1 to 500 strings of 1 to 20 characters, is
// `invalid`; a parentId that is a string but not a uuid is the one 404, as every malformed id is.
export const moveAccountBody = z.strictObject({ parentId: z.string(), expect: z.array(z.string().min(1).max(20)).min(1).max(500) });
export const movePreviewQuery = z.strictObject({ parentId: z.string() });
const natureClass = z.enum(['cash', 'fixed_income', 'marketable', 'alternative']);
const moveEnd = z.strictObject({ id: z.uuid(), number: z.string(), name: z.string() });
const moveRow = z.strictObject({ id: z.uuid(), name: z.string(), depth: z.int().min(0), from: z.string(), to: z.string() });
export const movePreview = z.strictObject({
  account: moveEnd,
  from: moveEnd,
  to: moveEnd,
  rows: z.array(moveRow).min(1),
  nature: z.strictObject({ from: natureClass.nullable(), to: natureClass.nullable() }).nullable(),
  expect: z.array(z.string()).min(1),
});
export const accountMoved = z.strictObject({ rows: z.array(moveRow).min(1) });

export const ruleParams = z.strictObject({ id: z.uuid(), ruleId: z.uuid() });
/** The rule's version travels as `?version=` (D52). */
export const ruleVersion = z.string().regex(/^[1-9]\d{0,8}$/).transform(Number);

const journalNumber = z.string().regex(/^\d+$/);
export const postedEntry = z.strictObject({ status: z.literal('posted'), journalNumber });
export const savedDraft = z.strictObject({ draftVersion: z.int().min(1) });
export const postResults = z.strictObject({
  results: z.array(
    z.strictObject({
      rawTransactionId: z.uuid(),
      status: z.enum(['posted', 'changed', 'already_posted', 'needs_review', 'not_attempted', 'failed']),
      journalNumber: journalNumber.optional(),
      gate: z.enum(GATES).optional(),
      code: z.enum(CHECK_CODES).optional(),
      postedBy: z.union([z.strictObject({ kind: z.literal('member'), name: z.string() }), z.strictObject({ kind: z.literal('former') })]).optional(),
    }),
  ),
});
/** A posting refusal: the code, and the failed gate on a 422 `gate_failed`. */
export const postingError = z.strictObject({ code: z.enum(ERROR_CODES), gate: z.enum(GATES).optional(), feedStart: z.iso.date().optional(), feedEnd: z.iso.date().optional() });

// Journal entries by hand (POLY-211 ruling §4, Addendum 1 SC8, SC9). Strict bodies; the ledger owns every text and amount rule (500 code points of the NFC
// form, cents), so a shape the schema lets through but the ledger refuses is the same 400 `invalid`. Both routes read at most 128 KiB.
export const JOURNAL_BODY_MAX_BYTES = 131072;
const handLine = z.strictObject({ accountId: z.uuid(), side: z.enum(['debit', 'credit']), amount: z.string().max(40), memo: z.string().max(4000).nullable() });
const handDate = z.string().max(10);
const handText = z.string().max(4000);
const adjustDirection = z.enum(['increase', 'decrease']);
const handLines = z.array(handLine).min(2).max(MANUAL_MAX_LINES);
export const journalPostBody = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('entry'), postingDate: handDate, description: handText, lines: handLines }),
  z.strictObject({ kind: z.literal('opening'), accountId: z.uuid(), postingDate: handDate, amount: z.string().max(40) }),
  z.strictObject({ kind: z.literal('adjustment'), custodialAccountId: z.uuid(), direction: adjustDirection, amount: z.string().max(40), postingDate: handDate, reason: handText, offsetAccountId: z.uuid().nullable() }),
]);
export const journalCorrectBody = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('entry'), postingDate: handDate, description: handText, lines: handLines }),
  z.strictObject({ kind: z.literal('opening'), postingDate: handDate, amount: z.string().max(40) }),
  z.strictObject({ kind: z.literal('adjustment'), direction: adjustDirection, amount: z.string().max(40), postingDate: handDate, reason: handText, offsetAccountId: z.uuid().nullable() }),
  // POLY-219 ruling §4: an imported entry's correction carries the description and the manager's lines only; the bank lines are the server's (M5).
  z.strictObject({ kind: z.literal('import'), description: handText, lines: z.array(handLine).min(1).max(MANUAL_MAX_LINES) }),
]);
/** `GET …/custodial-accounts/{ca}/duplicates` (POLY-216 R10): the query is read as text and checked by the ledger; the params are two uuids. */
export const duplicatesParams = z.strictObject({ id: z.uuid(), ca: z.uuid() });
export const duplicatesQuery = z.strictObject({ date: handDate, direction: adjustDirection, amount: z.string().max(40) });
export const duplicatesAnswer = z.strictObject({
  candidates: z.array(
    z.strictObject({
      rawTransactionId: z.uuid(),
      date: z.iso.date(),
      payee: z.string(),
      amount: z.string(),
      status: z.enum(['review', 'posted']),
      entryId: z.uuid().nullable(),
      journalNumber: journalNumber.nullable(),
    }),
  ),
});
export const journalCorrectParams = z.strictObject({ id: z.uuid(), entryId: z.uuid() });
const handPosted = z.strictObject({ entryId: z.uuid(), journalNumber });
export const journalPosted = handPosted;
export const journalCorrected = z.strictObject({ reversal: handPosted, replacement: handPosted });
/** `POST …/journal-entries/{entryId}/ungroup` (POLY-222 ruling §5): 2 to 200 groups that partition the entry's raw transactions. */
export const journalUngroupBody = z.strictObject({
  groups: z.array(z.strictObject({ rawTransactionIds: z.array(z.uuid()).min(1).max(MAX_GROUP_ROWS), description: handText.refine((t) => t.trim().length > 0), accountId: z.uuid() })).min(2).max(MAX_GROUP_ROWS),
});
export const journalUngrouped = z.strictObject({ reversal: handPosted, entries: z.array(handPosted).min(2) });
/** `POST …/journal-entries/combine` (POLY-223 ruling §4): 2 to 200 entries of one date, a description and 0 to 50 manager lines (O8). */
export const journalCombineBody = z.strictObject({
  entryIds: z.array(z.uuid()).min(2).max(MAX_GROUP_ROWS),
  description: handText,
  lines: z.array(handLine).min(0).max(MANUAL_MAX_LINES),
});
export const journalCombined = z.strictObject({ reversals: z.array(handPosted).min(2), entry: handPosted });
/** A refusal of the two journal routes: the code, and only these additions (`line`, `journalNumber`, `by` with `at`). */
export const journalError = z.strictObject({
  code: z.enum(ERROR_CODES),
  line: z.int().min(1).max(MANUAL_MAX_LINES).optional(),
  journalNumber: journalNumber.optional(),
  by: z.union([z.strictObject({ kind: z.literal('member'), name: z.string() }), z.strictObject({ kind: z.literal('former') })]).optional(),
  at: z.string().optional(),
  /** `before_feed` and `in_feed_range`: the first day of the account's feed, a date the manager already reads on the card (POLY-216 SC11). */
  feedStart: z.iso.date().optional(),
  /** `before_feed`: whether `feedStart` is the feed's start or the account's first hand line (POLY-220 Addendum 3). */
  bound: z.enum(['feed', 'entry']).optional(),
  /** `hand_entry_after`: the latest hand line's date; `import_posted`: the earliest blocking import or adjustment's date (POLY-220 SC10). Dates the card already shows. */
  date: z.iso.date().optional(),
  /** `ungroup_groups`, `inactive_account`, `not_postable` on an ungroup: the 1-based group the caller sent (POLY-222 §5). */
  group: z.int().min(1).max(MAX_GROUP_ROWS).optional(),
});
/** A refusal of the map route: the journal refusals, and on `already_linked` (POLY-221 C1) the custodial account it stays linked to; `feedStart` is then its stored open start, absent when none. */
export const mapError = journalError.extend({ custodialAccountId: z.uuid().optional() });

// Custodial feed ranges (POLY-220 ruling §5). The move's date and reason are checked by the ledger and the database; the schemas bound the shape only.
export const feedStartParams = z.strictObject({ id: z.uuid(), ca: z.uuid() });
export const feedStartBody = z.strictObject({ date: z.iso.date(), reason: z.string().max(4000) });
export const feedStartAnswer = z.strictObject({ feedStart: z.iso.date() });
export const feedPreviewQuery = z.strictObject({ date: z.iso.date() });
const previewSide = z.strictObject({ count: z.int().min(0), from: z.iso.date().nullable(), to: z.iso.date().nullable() });
export const feedPreviewAnswer = z.strictObject({ offered: previewSide, stopped: previewSide });
/** The cursor is `<date>_<rawTransactionId>` of the last row of the previous page. */
export const heldQuery = z.strictObject({ before: z.string().max(60).optional() });
export const heldAnswer = z.strictObject({
  rows: z.array(z.strictObject({ rawTransactionId: z.uuid(), date: z.iso.date(), payee: z.string(), amount: z.string() })),
  more: z.boolean(),
});

// POLY-225 ruling §4, §5: header search. The body is closed and at most 1 KB; `q` is 2 to 100 characters after NFKC and trim (checked in the
// route, answered 422 `bad_query` like any body off this shape or over the cap). The response carries no actor and nothing that differs by role.
export const SEARCH_GROUPS = ['accounts', 'posted', 'unposted'] as const;
export const SEARCH_BODY_MAX = 1024;
export const searchBody = z.strictObject({ q: z.string().max(SEARCH_BODY_MAX), group: z.enum(SEARCH_GROUPS).optional() });
const searchPostedFields = {
  entityId: z.uuid(),
  id: z.uuid(),
  entryId: z.uuid(),
  postedDate: z.iso.date(),
  journalNumber: z.string(),
  label: z.string(),
  categories: z.array(z.string()),
  memoMatch: z.string().nullable(),
  amount: z.string(),
  signedAmount: z.string().nullable(),
  currency: z.string(),
  bankAccount: z.string().nullable(),
};
export const searchResult = z.strictObject({
  entities: z.array(z.strictObject({ id: z.uuid(), name: z.string() })),
  accounts: z.array(
    z.strictObject({
      entityId: z.uuid(),
      accountId: z.uuid(),
      number: z.string(),
      name: z.string(),
      inactive: z.boolean(),
      custodial: z.strictObject({ accountType: z.string(), last4: z.string().nullable(), institution: z.string() }).nullable(),
      path: z.string(),
    }),
  ),
  posted: z.array(z.strictObject({ kind: z.enum(['bank', 'hand']), ...searchPostedFields })),
  unposted: z.array(
    z.strictObject({
      entityId: z.uuid(),
      rawTransactionId: z.uuid(),
      postedDate: z.iso.date(),
      payee: z.string(),
      bankCategory: z.string().nullable(),
      amount: z.string(),
      currency: z.string(),
      bankAccount: z.string().nullable(),
    }),
  ),
  journalEntry: z.array(z.strictObject({ kind: z.enum(['bank', 'hand']), live: z.boolean(), ...searchPostedFields })),
  totals: z.strictObject({ accounts: z.int().min(0), posted: z.int().min(0), unposted: z.int().min(0) }),
});
