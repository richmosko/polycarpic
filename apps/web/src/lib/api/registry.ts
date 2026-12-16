// Every /api/v1 route (POLY-129 R3): scripts/openapi.ts builds apps/web/openapi/openapi.json from this list, and registry.test.ts fails when
// a +server.ts under routes/api/v1 has a method that is not here.
import { z } from 'zod';
import {
  accepted,
  accountChanged,
  chartTree,
  accountMade,
  accountParams,
  createAccountBody,
  providerCategoryList,
  providerCategoryMapped,
  putProviderCategoryBody,
  patchAccountBody,
  createEntityBody,
  copyRowRefused,
  copyTooLarge,
  created,
  createCustodialBody,
  custodialAccount,
  draftParams,
  emptyBody,
  postBody,
  postedEntry,
  postingError,
  postResults,
  postSelectedBody,
  ruleParams,
  savedDraft,
  saveBody,
  entityParams,
  entitySummary,
  errorBody,
  health,
  idParams,
  journalCorrected,
  journalUngroupBody,
  journalUngrouped,
  journalCombineBody,
  journalCombined,
  journalCorrectBody,
  journalCorrectParams,
  journalError,
  duplicatesAnswer,
  duplicatesParams,
  duplicatesQuery,
  feedPreviewAnswer,
  feedPreviewQuery,
  feedStartAnswer,
  feedStartBody,
  feedStartParams,
  heldAnswer,
  heldQuery,
  journalPosted,
  journalPostBody,
  inviteBody,
  linkBody,
  connectionParams,
  connectionsPageBody,
  linkedConnection,
  unlinkedAnswer,
  lookupBody,
  loweredMember,
  mapBody,
  lowerMemberBody,
  member,
  memberParams,
  myOffer,
  notice,
  noticesReadBody,
  offerBody,
  offerLookup,
  pendingInvitation,
  providerAccount,
  providerAccountParams,
  removedMember,
  recheckBody,
  recheckResult,
} from './schemas.ts';

export interface ApiResponse {
  description: string;
  schema?: z.ZodType;
}
export interface ApiRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** OpenAPI path: `{name}` for a route parameter. */
  path: string;
  summary: string;
  /** No session is needed. */
  public?: boolean;
  request?: { params?: z.ZodObject; query?: z.ZodObject; body?: z.ZodType };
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
/** The offer routes (POLY-174 R3). In order: the body, the rate limit, the step-up, the target. */
const sendRefusals = {
  400: refusal('invalid'),
  ...changing,
  403: refusal('cross_origin (a missing or foreign Origin), second_step_required, or step_up_required (no fresh confirmation)'),
  404: refusal('not_found: no such entity, or the caller does not own it'),
  415: notJson,
  429: refusal('too_many'),
};
const myRefusals = {
  400: refusal('invalid'),
  ...changing,
  404: refusal("not_found: no open offer to the caller's address has this id"),
  415: notJson,
  429: refusal('too_many'),
};
const memberRefusals = {
  ...changing,
  403: refusal('cross_origin (a missing or foreign Origin), second_step_required, or step_up_required (no fresh confirmation)'),
  404: refusal("not_found: no such member, the caller is not an owner, a raise, the same role, or the caller's own row"),
  409: refusal('multi_owner, founder or last_owner'),
};

/** The posting routes (POLY-191 ruling §5): managers and owners, no step-up. */
const postingRefusals = {
  400: refusal('invalid'),
  ...changing,
  403: refusal('cross_origin (a missing or foreign Origin), second_step_required, or forbidden (a member below manager)'),
  404: refusal('not_found: no such entity, row or rule, or the caller is not a member'),
  415: notJson,
  429: refusal('too_many'),
};

/** The category and bank-category routes (POLY-65 ruling §8, S22): a viewer, a non-member and an unknown id all answer 404 not_found. */
const categoryRefusals = {
  400: refusal('invalid'),
  422: refusal('bad_parent, bad_tag, bad_name, range_full, not_editable, has_balance or contra_parent'),
  ...changing,
  404: refusal('not_found: no such entity, parent or account, or the caller may not write here'),
  409: refusal('duplicate, stale, has_children, in_use, contra_has_entries or contra_has_children'),
  415: notJson,
  429: refusal('too_many'),
};

/** The two journal-entry routes (POLY-211 ruling §4, SC6, SC9): managers and owners, no step-up; the body is capped at 128 KiB. */
const journalRefusals = {
  400: refusal('invalid'),
  401: unauthenticated,
  403: refusal('cross_origin (a missing or foreign Origin), second_step_required, or forbidden (a member below manager)'),
  404: refusal('not_found: no such entity or entry, or the caller is not a member'),
  413: refusal('too_large: the body is over 128 KiB'),
  415: notJson,
  429: refusal('too_many'),
};

export const ROUTES: readonly ApiRoute[] = [
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/journal-entries',
    summary: 'New journal entry (kind `entry`, 2 to 50 lines), Set opening balance (kind `opening`) or Adjust balance (kind `adjustment`) by hand',
    request: { params: entityParams, body: journalPostBody },
    responses: {
      201: ok('Posted', journalPosted),
      ...journalRefusals,
      409: { description: 'opening_exists, with the live opening balance\'s journalNumber, before_feed or in_feed_range, with the feedStart date', schema: journalError },
      422: { description: 'unbalanced, inactive_account or not_postable (with the 1-based line), future_date or not_adjustable', schema: journalError },
    },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/journal-entries/{entryId}/correct',
    summary: 'Correct a hand entry, an opening balance, an adjustment or an imported entry: a reversal and a replacement, both or neither (never an edit)',
    request: { params: journalCorrectParams, body: journalCorrectBody },
    responses: {
      201: ok('Corrected', journalCorrected),
      ...journalRefusals,
      409: { description: 'already_corrected (with who corrected it and when, when visible), opening_exists, before_feed or in_feed_range (with the feedStart date), or import_check (an imported entry)', schema: journalError },
      422: { description: 'unbalanced, inactive_account or not_postable (with the 1-based line), future_date, not_correctable or not_adjustable', schema: journalError },
    },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/journal-entries/{entryId}/ungroup',
    summary: 'Ungroup an imported entry: a reversal and one entry per group of its bank transactions, each with its own bank lines and category (never an edit)',
    request: { params: journalCorrectParams, body: journalUngroupBody },
    responses: {
      201: ok('Ungrouped', journalUngrouped),
      ...journalRefusals,
      409: { description: 'already_corrected (with who corrected it and when, when visible), ungroup_unmatched (the bank lines do not pair exactly with the transactions), or import_check', schema: journalError },
      422: { description: 'ungroup_groups (not a split of the entry\'s transactions, or the 1-based group adds up to zero), inactive_account or not_postable (with the 1-based group), or not_correctable', schema: journalError },
    },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/journal-entries/combine',
    summary: 'Combine imported entries of one date: a reversal of each and one entry holding all their bank transactions and the manager\'s lines (never an edit)',
    request: { params: entityParams, body: journalCombineBody },
    responses: {
      201: ok('Combined', journalCombined),
      ...journalRefusals,
      409: { description: 'already_corrected (with the Journal ID of the original found corrected, and who corrected it and when, when visible), or import_check', schema: journalError },
      422: { description: 'combine_entries (an id that is not a live imported entry of this entity, two dates, an entry with no bank line, or more than 200 bank transactions), unbalanced, or inactive_account or not_postable (with the 1-based line)', schema: journalError },
    },
  },
  {
    method: 'GET',
    path: '/api/v1/entities/{id}/custodial-accounts/{ca}/duplicates',
    summary: 'Possible duplicates of an adjustment: bank rows of the account with the same amount and direction within a day (managers and owners; advice only)',
    request: { params: duplicatesParams, query: duplicatesQuery },
    responses: {
      200: ok('At most three candidates, nearest date first', duplicatesAnswer),
      400: refusal('invalid'),
      401: unauthenticated,
      403: refusal('cross_origin, second_step_required, or forbidden (a member below manager)'),
      404: refusal('not_found: no such entity or account, or the caller is not a member'),
      429: refusal('too_many'),
    },
  },
  {
    method: 'GET',
    path: '/api/v1/entities/{id}/chart',
    summary: "The entity's whole chart, flat in number order, with the system tax-tag list and whether the caller may edit (members)",
    request: { params: entityParams },
    responses: { 200: ok('The chart', chartTree), 401: unauthenticated, 403: gated, 404: refusal('not_found: no such entity, or the caller is not a member') },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/accounts',
    summary: 'Add an account anywhere the chart takes one; the server derives its class, side and number; a tax tag is required under a category group (managers and owners)',
    request: { params: entityParams, body: createAccountBody },
    responses: { 201: ok('Created', accountMade), ...categoryRefusals },
  },
  {
    method: 'PATCH',
    path: '/api/v1/entities/{id}/accounts/{accountId}',
    summary: 'Rename an account, make it inactive or active again, or edit its name and contra flag together; exactly one of name, inactive, or name with contra (managers and owners)',
    request: { params: accountParams, body: patchAccountBody },
    responses: { 200: ok('Changed', accountChanged), ...categoryRefusals },
  },
  {
    method: 'DELETE',
    path: '/api/v1/entities/{id}/accounts/{accountId}',
    summary: 'Remove an account nothing has used (managers and owners)',
    request: { params: accountParams },
    responses: { 204: ok('Removed'), ...categoryRefusals },
  },
  {
    method: 'GET',
    path: '/api/v1/entities/{id}/provider-categories',
    summary: "The bank's categories seen on the entity's transactions, each with the unposted count and its mapped account (members)",
    request: { params: entityParams },
    responses: { 200: ok('The bank categories, by provider then text', providerCategoryList), 401: unauthenticated, 403: gated, 404: refusal('not_found: the id is not a uuid, or the caller is not a member') },
  },
  {
    method: 'PUT',
    path: '/api/v1/entities/{id}/provider-categories',
    summary: "Map, remap or clear one bank category's account; a version that no longer matches is stale (managers and owners)",
    request: { params: entityParams, body: putProviderCategoryBody },
    responses: { 200: ok('The mapping as it stands', providerCategoryMapped), ...categoryRefusals },
  },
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
    summary: "Create an entity; the caller becomes its founder and owner. Its chart is a named template (chartTemplate), a copy of another entity's chart the caller manages (copyFrom), or with neither the type's template",
    request: { body: createEntityBody },
    responses: {
      201: ok('Created', created),
      400: refusal('invalid'),
      ...changing,
      404: refusal('copy_source: the copy source is unknown, purged, or not one the caller manages (one answer for all)'),
      409: refusal('name_taken'),
      415: notJson,
      422: ok('copy_too_large (with the cap) or copy_row (the source row that could not be copied, and why); nothing is created', z.union([copyTooLarge, copyRowRefused])),
    },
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
    responses: { 200: ok('The member with the new role, and the offered role the lower withdrew', loweredMember), 400: refusal('invalid'), ...memberRefusals, 415: notJson },
  },
  {
    method: 'DELETE',
    path: '/api/v1/entities/{id}/members/{userId}',
    summary: 'Remove another member (owners only)',
    request: { params: memberParams },
    responses: { 200: ok('Removed, with the offered role the removal withdrew', removedMember), ...memberRefusals, 415: notJson },
  },
  {
    method: 'GET',
    path: '/api/v1/entities/{id}/invitations',
    summary: 'The open and recently ended invitations and offers of an entity (owners only)',
    request: { params: entityParams },
    responses: {
      200: ok('The rows, newest first', pendingInvitation.array()),
      401: unauthenticated,
      403: gated,
      404: refusal('not_found: the caller does not own it, or there is no such entity'),
    },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/invitations',
    summary: 'Invite an address (the sole owner, with a fresh confirmation)',
    request: { params: entityParams, body: inviteBody },
    responses: {
      201: ok('Sent: the same answer with or without an account at the address', created),
      ...sendRefusals,
      409: refusal('already_member, multi_owner or send_limit'),
    },
  },
  {
    method: 'GET',
    path: '/api/v1/entities/{id}/custodial-accounts',
    summary: "The entity's custodial accounts, each with its book value and cash (members; tax authorities are not listed)",
    request: { params: entityParams },
    responses: { 200: ok('The accounts; an empty list for a caller who is not a member', custodialAccount.array()), 401: unauthenticated, 403: gated, 404: refusal('not_found: the id is not a uuid') },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/custodial-accounts',
    summary: 'Create a custodial account and its ledger sub-accounts (managers and owners)',
    request: { params: entityParams, body: createCustodialBody },
    responses: {
      201: ok('Created', created),
      400: refusal('invalid: the body is not that shape, or the number is not exactly four letters or digits'),
      ...changing,
      404: refusal('not_found: no such entity, or the caller may not create here'),
      415: notJson,
    },
  },
  {
    method: 'GET',
    path: '/api/v1/entities/{id}/connections',
    summary: "The entity's connections with their accounts and last import, and the providers the caller may link (any member)",
    request: { params: entityParams },
    responses: { 200: ok('The connections page', connectionsPageBody), 401: unauthenticated, 403: gated, 404: refusal('not_found: no such entity, or the caller is not a member') },
  },
  {
    method: 'DELETE',
    path: '/api/v1/entities/{id}/connections/{cid}',
    summary: 'Unlink a connection: stop its imports and ask the provider to revoke access; what was imported stays (owners, and managers on their own links, with a fresh confirmation)',
    request: { params: connectionParams },
    responses: {
      202: ok('Unlinking', unlinkedAnswer),
      ...changing,
      403: refusal('cross_origin (a missing or foreign Origin), second_step_required, or step_up_required (no fresh confirmation)'),
      404: refusal('not_found: no such connection, or the caller may not unlink it'),
      429: refusal('too_many'),
    },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/connections',
    summary: 'Link a provider from the registry: a connection and its provider accounts (managers and owners, with a fresh confirmation)',
    request: { params: entityParams, body: linkBody },
    responses: { 201: ok('Linked', linkedConnection), ...sendRefusals, 503: refusal('link_unavailable: no usable credential public key is configured') },
  },
  {
    method: 'PATCH',
    path: '/api/v1/entities/{id}/provider-accounts/{pa}',
    summary: 'Map a provider account to a custodial account, or unmap it (managers and owners). A map that opens a feed names its start; one that opens or ends a feed needs a fresh confirmation',
    request: { params: providerAccountParams, body: mapBody },
    responses: {
      200: ok('Updated', providerAccount),
      400: refusal('invalid'),
      401: unauthenticated,
      403: refusal('cross_origin (a missing or foreign Origin), second_step_required, or step_up_required (no fresh confirmation)'),
      404: refusal('not_found: no such account, or the caller may not map here'),
      409: { description: "hand_entry_after (with the latest hand line's date and journalNumber), feed_open, feed_overlap or link_unavailable", schema: journalError },
      415: notJson,
      422: refusal('future_date'),
      429: refusal('too_many'),
    },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/custodial-accounts/{ca}/feed-start',
    summary: "Move the open feed's start, with a reason (managers and owners, with a fresh confirmation)",
    request: { params: feedStartParams, body: feedStartBody },
    responses: {
      200: ok('Moved', feedStartAnswer),
      400: refusal('invalid'),
      401: unauthenticated,
      403: refusal('cross_origin, second_step_required, forbidden (a member below manager) or step_up_required (no fresh confirmation)'),
      404: refusal('not_found: no such entity or account, no open feed, or the caller is not a member'),
      409: { description: 'hand_entry_after (with date and journalNumber), import_posted (with date) or feed_overlap', schema: journalError },
      415: notJson,
      422: refusal('future_date'),
      429: refusal('too_many'),
    },
  },
  {
    method: 'GET',
    path: '/api/v1/entities/{id}/custodial-accounts/{ca}/feed-start',
    summary: 'What a move to `date` would offer and stop: counts of unposted bank rows (managers and owners; reads only)',
    request: { params: feedStartParams, query: feedPreviewQuery },
    responses: {
      200: ok('Counts', feedPreviewAnswer),
      400: refusal('invalid'),
      401: unauthenticated,
      403: refusal('cross_origin, second_step_required, or forbidden (a member below manager)'),
      404: refusal('not_found: no such entity or account, or the caller is not a member'),
      429: refusal('too_many'),
    },
  },
  {
    method: 'GET',
    path: '/api/v1/entities/{id}/custodial-accounts/{ca}/held',
    summary: 'Bank rows no feed covers, newest first, 25 a page (every member)',
    request: { params: feedStartParams, query: heldQuery },
    responses: {
      200: ok('A page of held rows', heldAnswer),
      400: refusal('invalid'),
      401: unauthenticated,
      403: gated,
      404: refusal('not_found: no such entity or account, or the caller is not a member'),
      429: refusal('too_many'),
    },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/drafts/post',
    summary: "Post one entry from imported rows: the review dialog's Post, or a row's own Post",
    request: { params: entityParams, body: postBody },
    responses: {
      200: ok('Posted', postedEntry),
      ...postingRefusals,
      409: { description: "already_posted, stale or rule_exists; for a row's own Post also changed or needs_review; in_hand_range (with feedStart or feedEnd) when the account is kept by hand on the row's day", schema: postingError },
      422: { description: 'gate_failed (with the gate), invalid_account, rule_not_possible or rule_limit_reached', schema: postingError },
    },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/drafts/post-selected',
    summary: 'Post each selected row as its own entry, one after another',
    request: { params: entityParams, body: postSelectedBody },
    responses: { 200: ok('One outcome per row', postResults), ...postingRefusals },
  },
  {
    method: 'PUT',
    path: '/api/v1/entities/{id}/drafts/{rawTransactionId}',
    summary: "Save a draft's lines and memo without posting, or follow the rule again",
    request: { params: draftParams, body: saveBody },
    responses: {
      200: ok('Saved', savedDraft),
      ...postingRefusals,
      409: refusal('already_posted, stale or rule_exists'),
      422: refusal('invalid_account, rule_not_possible or rule_limit_reached'),
    },
  },
  {
    method: 'DELETE',
    path: '/api/v1/entities/{id}/rules/{ruleId}',
    summary: 'Remove a rule; the query parameter `version` is the version shown',
    request: { params: ruleParams },
    responses: { 200: ok('Removed'), ...postingRefusals, 409: refusal('stale') },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/offers',
    summary: 'Offer a seated member a higher role (the sole owner, with a fresh confirmation)',
    request: { params: entityParams, body: offerBody },
    responses: { 201: ok('Sent', created), ...sendRefusals, 409: refusal('already_member, not_higher, multi_owner or send_limit') },
  },
  {
    method: 'DELETE',
    path: '/api/v1/invitations/{id}',
    summary: 'Withdraw an open invitation or offer (owners only)',
    request: { params: idParams },
    responses: { 204: ok('Withdrawn'), ...changing, 404: refusal('not_found: no such open row on an entity the caller owns'), 415: notJson },
  },
  {
    method: 'GET',
    path: '/api/v1/me/offers',
    summary: "The offers to the caller's own address",
    responses: { 200: ok('At most ten, newest first', myOffer.array()), 401: unauthenticated, 403: gated },
  },
  {
    method: 'POST',
    path: '/api/v1/me/offers/lookup',
    summary: "What an emailed link's token names for the caller",
    request: { body: lookupBody },
    responses: { 200: ok("The caller's offer, or the entity they joined through the link", offerLookup), ...myRefusals },
  },
  {
    method: 'POST',
    path: '/api/v1/me/offers/{id}/accept',
    summary: "Accept an offer (with multi-factor authentication, a fresh confirmation; without, consent until it is set up)",
    request: { params: idParams, body: emptyBody },
    responses: {
      200: ok('Joined, raised, no change, or waiting for set-up', accepted),
      ...myRefusals,
      403: refusal('cross_origin (a missing or foreign Origin), second_step_required, or step_up_required (no fresh confirmation)'),
    },
  },
  {
    method: 'POST',
    path: '/api/v1/me/offers/{id}/decline',
    summary: 'Decline an offer',
    request: { params: idParams, body: emptyBody },
    responses: { 204: ok('Declined'), ...myRefusals },
  },
  {
    method: 'GET',
    path: '/api/v1/me/notices',
    summary: "The caller's notices about the invitations and offers they sent",
    responses: { 200: ok('The twenty newest', notice.array()), 401: unauthenticated, 403: gated },
  },
  {
    method: 'POST',
    path: '/api/v1/me/notices/read',
    summary: "Mark the caller's own notices read",
    request: { body: noticesReadBody },
    responses: { 204: ok('Marked'), 400: refusal('invalid'), ...changing, 415: notJson },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/export',
    summary: "Export the entity's complete books as one JSON Lines file (owners, with a fresh confirmation); no body",
    request: { params: entityParams },
    responses: {
      200: ok(
        'The file, application/x-ndjson, sent chunked with no Content-Length: its first line is the header with the ledger head, and the stream ends only after the receipt is committed. An error or a cancel after the first byte means no receipt',
      ),
      401: unauthenticated,
      403: refusal('cross_origin (a missing or foreign Origin), second_step_required, or step_up_required (no fresh confirmation)'),
      404: refusal('not_found: the caller does not own it, the entity is locked for the caller, or there is no such entity (one answer for all)'),
      405: refusal('GET is not allowed'),
      422: refusal('export_too_large: the file would pass the cap; nothing was sent'),
      429: refusal('too_many: the rate limit, the per-process limit, or an export already running on the entity'),
    },
  },
  {
    method: 'POST',
    path: '/api/v1/entities/{id}/export/recheck',
    summary: "Re-check an export's ledger head against the current ledger (owners; the body is the file's first line)",
    request: { params: entityParams, body: recheckBody },
    responses: {
      200: ok('The answer; nothing from the file is echoed', recheckResult),
      400: refusal('invalid: not the header of a version 1 export'),
      ...changing,
      404: refusal('not_found: the caller does not own it, the entity is locked for the caller, or there is no such entity (one answer for all)'),
      413: refusal('too_large: the body is over 4 KiB'),
      415: notJson,
      429: refusal('too_many'),
    },
  },
];
