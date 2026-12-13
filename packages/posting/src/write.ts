// Save, post and remove-rule (POLY-191 ruling §4, §5, Addendum 5). Each runs on the caller's transaction, from withSession, and writes only
// there: a refusal is thrown, so nothing of the action commits (D34, D37, D50). The entry goes through @poly/ledger; the raw row flips and
// the draft's lines go by the database's triggers, never by a statement here (D4, D60).
import { sql, type Tx } from '@poly/db';
import { heldInfo, lockedLegAccounts, postableAccounts, postEntry, type LineInput } from '@poly/ledger';
import {
  decimalOf,
  evaluate,
  lineProblem,
  MAX_GROUP_ROWS,
  memoProblem,
  scaled,
  shortDate,
  type Gate,
  type AccountType,
  signedLine,
  type ManagerLine,
} from './checks.ts';
import { BANK_TEXT_MAX, blockedOf, impliedLine, savedLines } from './list.ts';
import { categoryMapsOf, roleOf, rulesOf, UUID } from './reads.ts';
import { PostingRefused } from './refusals.ts';
import { suggestAccount } from './rules.ts';
import { cleanBankText, rulePattern } from './text.ts';

export interface RowRef {
  rawTransactionId: string;
  /** 0 when the list showed no draft. */
  draftVersion: number;
  amount: string;
  postedDate: string;
}
export type Basis =
  | { kind: 'rule'; ruleId: string; ruleVersion: number; accountId: string }
  | { kind: 'provider_category'; mapId: string; mapVersion: number; accountId: string }
  | { kind: 'saved'; line: ManagerLine };
/** A row of Post selected: it posts only what was shown. */
export type SelectedRow = RowRef & { basis: Basis };

/** `drafts/post`: one entry, one bank line per row, then the manager's lines. A `basis` on the one row marks an inline Post. */
export interface DialogEntry {
  rows: (RowRef & { basis?: Basis | undefined })[];
  lines: ManagerLine[];
  memo?: string | null | undefined;
  createRule?: boolean | undefined;
}
export interface SaveInput {
  draftVersion: number;
  lines: ManagerLine[] | null;
  memo: string | null;
  createRule?: boolean | undefined;
}
export interface Posted {
  status: 'posted';
  journalNumber: string;
}

const refuse = (...args: ConstructorParameters<typeof PostingRefused>): never => {
  throw new PostingRefused(...args);
};

const ids = (list: readonly string[]) => sql.join(list.map((id) => sql`${id}::uuid`), sql`, `);

/** Manager or owner, or the same answers the routes give: not_found for a non-member, forbidden below manager. */
export async function requireManager(tx: Tx, entityId: string): Promise<void> {
  if (!UUID.test(entityId)) refuse('not_found');
  const role = await roleOf(tx, entityId);
  if (!role.member) refuse('not_found');
  if (!role.manager) refuse('forbidden');
}

type Raw = {
  id: string;
  posted_date: string;
  amount: string;
  currency: string;
  payee: string;
  provider: string;
  provider_category: string | null;
  custodial_account_id: string | null;
  account_type: AccountType | null;
};

/** The rows, in the order asked for. Any one not visible in this entity is not_found (D39). */
export async function readRaws(tx: Tx, entityId: string, rawIds: readonly string[]): Promise<Raw[]> {
  if (rawIds.some((id) => !UUID.test(id))) refuse('not_found');
  const res = await tx.execute<Raw>(sql`
    SELECT r.id, r.posted_date::text, r.amount::text, r.currency, r.payee, n.provider, r.provider_category, p.custodial_account_id, c.account_type
      FROM public.raw_transaction r
      JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
      JOIN public.provider_connection n ON n.entity_id = r.entity_id AND n.id = r.connection_id
      LEFT JOIN public.custodial_account c ON c.entity_id = r.entity_id AND c.id = p.custodial_account_id
     WHERE r.entity_id = ${entityId}::uuid AND r.id IN (${ids(rawIds)})`);
  const byId = new Map(res.rows.map((r) => [r.id, r]));
  return rawIds.map((id) => byId.get(id.toLowerCase()) ?? refuse('not_found'));
}

type Locked = { id: string; version: number; entryId: string | null; memo: string | null };

/**
 * D34: insert the missing drafts (never DO UPDATE), then lock all of them in id order. A draft this call made counts as version 0, which is
 * what a page showing no draft carries. The map is keyed by raw transaction id.
 */
async function lockDrafts(tx: Tx, entityId: string, rawIds: readonly string[]): Promise<Map<string, Locked>> {
  const sorted = rawIds.map((id) => id.toLowerCase()).sort();
  const made = await tx.execute<{ raw_transaction_id: string }>(sql`
    INSERT INTO public.draft (entity_id, raw_transaction_id)
    VALUES ${sql.join(sorted.map((id) => sql`(${entityId}::uuid, ${id}::uuid)`), sql`, `)}
    ON CONFLICT (raw_transaction_id) DO NOTHING RETURNING raw_transaction_id`);
  const fresh = new Set(made.rows.map((r) => r.raw_transaction_id));
  const res = await tx.execute<{ id: string; raw_transaction_id: string; version: number; entry_id: string | null; memo: string | null }>(sql`
    SELECT d.id, d.raw_transaction_id, d.version, d.entry_id, d.memo FROM public.draft d
     WHERE d.entity_id = ${entityId}::uuid AND d.raw_transaction_id IN (${ids(sorted)})
     ORDER BY d.id FOR UPDATE`);
  return new Map(res.rows.map((d) => [d.raw_transaction_id, { id: d.id, version: fresh.has(d.raw_transaction_id) ? 0 : d.version, entryId: d.entry_id, memo: d.memo }]));
}

/** The row is still waiting, and still what the caller was shown. */
function stillShown(row: RowRef, raw: Raw, draft: Locked | undefined): void {
  if (!draft) return refuse('forbidden');
  if (draft.entryId !== null) refuse('already_posted', 'G4', 'already_posted');
  if (draft.version !== row.draftVersion) refuse('stale');
  if (scaled(row.amount) !== scaled(raw.amount) || row.postedDate !== raw.posted_date) refuse('stale');
}

const postableIds = async (tx: Tx, entityId: string): Promise<Set<string>> => new Set((await postableAccounts(tx, entityId)).map((a) => a.id));

/** D49, D51: derived from the row itself, never from the request. A clash or the 201st rule is refused by the database. */
async function createRule(tx: Tx, entityId: string, raw: Raw, accountId: string): Promise<void> {
  const pattern = rulePattern(raw.payee);
  if (pattern === '') refuse('rule_not_possible');
  await tx.execute(sql`
    INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id)
    VALUES (${entityId}::uuid, 'equals', ${pattern}, ${accountId}::uuid, ${raw.id}::uuid)`);
}

const badMemo = (memo: string | null | undefined): boolean => typeof memo === 'string' && memoProblem(memo) !== null;

/** Run the gates over what is about to post, then post it and link the drafts. */
async function post(tx: Tx, entityId: string, raws: Raw[], drafts: Locked[], lines: ManagerLine[], memo: string | null, rule: boolean): Promise<Posted> {
  // POLY-220 G3: a row held on a day its account is kept by hand is refused before anything is written (the database's H4 says the same at commit).
  const held = await heldInfo(tx, entityId, raws.map((r) => r.id));
  const first = raws.find((r) => held.has(r.id));
  if (first) throw new PostingRefused('in_hand_range', 'G3', 'in_hand_range', held.get(first.id));
  const legs = await lockedLegAccounts(tx, entityId, [...new Set(raws.flatMap((r) => r.custodial_account_id ?? []))]);
  const bank = raws.map((r) => (r.custodial_account_id === null ? null : (legs.get(r.custodial_account_id) ?? null)));
  const result = evaluate({
    rows: raws.map((r, i) => ({ amount: r.amount, currency: r.currency, postedDate: r.posted_date, posted: false, blocked: blockedOf(r.account_type, bank[i]!), bankAccountId: bank[i]! })),
    lines,
    postableAccountIds: await postableIds(tx, entityId),
    canPost: true,
  });
  // RR1: an account that may not be used answers the same as one that does not exist.
  if (result.checks.some((c) => c.code === 'invalid_account')) refuse('invalid_account', 'G2', 'invalid_account');
  const failed = result.checks.find((c) => !c.pass);
  if (failed) refuse('gate_failed', failed.gate, failed.code!);
  if (rule) await createRule(tx, entityId, raws[0]!, lines[0]!.accountId!);

  const bankLines: LineInput[] = raws.map((r, i) => {
    const amount = decimalOf(scaled(r.amount)!);
    return { accountId: bank[i]!, currency: r.currency, nativeAmount: amount, baseAmount: amount, memo: cleanBankText(r.payee, BANK_TEXT_MAX) };
  });
  const managerLines: LineInput[] = lines.map((l) => {
    const amount = decimalOf(signedLine(l));
    return { accountId: l.accountId!, currency: 'USD', nativeAmount: amount, baseAmount: amount, ...(l.memo ? { memo: l.memo } : {}) };
  });
  // With no memo the entry takes the payee every row shares, else the group's default text.
  const payees = new Set(raws.map((r) => cleanBankText(r.payee, BANK_TEXT_MAX)));
  const entry = await postEntry(tx, {
    entityId,
    postingDate: raws[0]!.posted_date,
    description: memo || (payees.size === 1 ? [...payees][0]! : `${raws.length} transactions, ${shortDate(raws[0]!.posted_date)}`),
    sourceRef: 'import',
    lines: [...bankLines, ...managerLines],
  });
  const linked = await tx.execute<{ id: string }>(sql`
    UPDATE public.draft SET entry_id = ${entry.id}::uuid
     WHERE entity_id = ${entityId}::uuid AND id IN (${ids(drafts.map((d) => d.id))}) RETURNING id`);
  if (linked.rows.length !== drafts.length) refuse('gate_failed', 'G6', 'not_manager');
  return { status: 'posted', journalNumber: entry.journalNumber };
}

/** `drafts/post`: the review dialog's Post (one row or a group), or an inline Post, which names the basis it showed. */
export async function confirm(tx: Tx, entityId: string, entry: DialogEntry): Promise<Posted> {
  await requireManager(tx, entityId);
  const { rows, lines } = entry;
  if (rows.length < 1 || rows.length > MAX_GROUP_ROWS) refuse('invalid');
  if (new Set(rows.map((r) => r.rawTransactionId.toLowerCase())).size !== rows.length) refuse('invalid');
  if (lineProblem(lines) !== null || badMemo(entry.memo) || lines.some((l) => badMemo(l.memo))) refuse('invalid');
  if (entry.createRule && (rows.length !== 1 || lines.length !== 1 || lines[0]!.accountId === null)) refuse('invalid');

  const basis = rows.find((r) => r.basis)?.basis;
  if (basis) {
    // D48: an inline Post makes no rule.
    if (rows.length !== 1 || entry.createRule) refuse('invalid');
    return confirmRow(tx, entityId, { ...rows[0]!, basis }, { lines, memo: entry.memo });
  }

  const raws = await readRaws(tx, entityId, rows.map((r) => r.rawTransactionId));
  const drafts = await lockDrafts(tx, entityId, raws.map((r) => r.id));
  raws.forEach((raw, i) => stillShown(rows[i]!, raw, drafts.get(raw.id)));
  return post(tx, entityId, raws, raws.map((r) => drafts.get(r.id)!), lines, entry.memo ?? null, entry.createRule === true);
}

const sameLine = (a: ManagerLine, b: ManagerLine): boolean =>
  (a.accountId?.toLowerCase() ?? null) === (b.accountId?.toLowerCase() ?? null) && a.side === b.side && scaled(a.amount) === scaled(b.amount) && (a.memo || null) === (b.memo || null);

/**
 * One row of Post selected, or an inline Post: it posts only if what the page showed is still what the server would post (D36, D37). A rule
 * row's suggestion is computed again; a saved row posts the stored line, and only when there is exactly one that passes G1 and G2 (Q6 = A).
 * `shown` is what an inline Post also sends: its lines must be the line about to post.
 */
export async function confirmRow(
  tx: Tx,
  entityId: string,
  row: SelectedRow,
  shown?: { lines: ManagerLine[]; memo?: string | null | undefined },
): Promise<Posted> {
  await requireManager(tx, entityId);
  const [raw] = await readRaws(tx, entityId, [row.rawTransactionId]);
  const draft = (await lockDrafts(tx, entityId, [raw!.id])).get(raw!.id);
  stillShown(row, raw!, draft);
  const stored = (await savedLines(tx, entityId, [draft!.id])).get(draft!.id) ?? [];
  const basis = row.basis;
  let line: ManagerLine;
  if (basis.kind === 'saved') {
    if (stored.length === 0) refuse('changed');
    if (stored.length > 1) refuse('needs_review');
    line = stored[0]!;
    if (!sameLine(line, basis.line)) refuse('changed');
  } else {
    if (stored.length > 0) refuse('changed');
    // The suggestion is computed again, in the list's own order (rule, then the bank's category), and must be what was shown.
    const hit = suggestAccount(
      await rulesOf(tx, entityId),
      await categoryMapsOf(tx, entityId),
      { payee: raw!.payee, provider: raw!.provider, providerCategory: raw!.provider_category },
      await postableIds(tx, entityId),
    );
    const same =
      hit !== null &&
      hit.accountId === basis.accountId &&
      (basis.kind === 'rule' ? hit.source === 'rule' && hit.ruleId === basis.ruleId && hit.ruleVersion === basis.ruleVersion : hit.source === 'provider_category' && hit.mapId === basis.mapId && hit.mapVersion === basis.mapVersion);
    if (!same) return refuse('changed');
    line = impliedLine(raw!.amount, hit!.accountId);
  }
  if (shown && (shown.lines.length !== 1 || !sameLine(shown.lines[0]!, line))) refuse('changed');
  try {
    return await post(tx, entityId, [raw!], [draft!], [line], shown?.memo === undefined ? draft!.memo : shown.memo, false);
  } catch (e) {
    const gate: Gate | undefined = e instanceof PostingRefused ? e.gate : undefined;
    if (basis.kind === 'saved' && (gate === 'G1' || gate === 'G2')) refuse('needs_review', gate, (e as PostingRefused).check);
    throw e;
  }
}

/** D45, D46: store the manager's lines and memo. `null` or no lines follows the rule again; the draft row stays. */
export async function save(tx: Tx, entityId: string, rawTransactionId: string, input: SaveInput): Promise<{ draftVersion: number }> {
  await requireManager(tx, entityId);
  const lines = input.lines ?? [];
  const memo = input.memo || null;
  if (badMemo(memo) || lines.some((l) => badMemo(l.memo))) refuse('invalid');
  if (lineProblem(lines, 0) !== null) refuse('invalid');
  if (input.createRule && (lines.length !== 1 || lines[0]!.accountId === null)) refuse('invalid');

  const [raw] = await readRaws(tx, entityId, [rawTransactionId]);
  const draft = (await lockDrafts(tx, entityId, [raw!.id])).get(raw!.id) ?? refuse('forbidden');
  if (draft.entryId !== null) refuse('already_posted', 'G4', 'already_posted');
  if (draft.version !== input.draftVersion) refuse('stale');
  const postable = await postableIds(tx, entityId);
  if (lines.some((l) => l.accountId !== null && !postable.has(l.accountId.toLowerCase()))) refuse('invalid_account', 'G2', 'invalid_account');
  if (input.createRule) await createRule(tx, entityId, raw!, lines[0]!.accountId!);

  await tx.execute(sql`DELETE FROM public.draft_line WHERE entity_id = ${entityId}::uuid AND draft_id = ${draft.id}::uuid`);
  if (lines.length > 0) {
    const values = lines.map(
      (l, i) => sql`(${entityId}::uuid, ${draft.id}::uuid, ${i + 1}, ${l.accountId}::uuid, ${l.side}, ${l.amount}::numeric, ${l.memo || null})`,
    );
    await tx.execute(sql`INSERT INTO public.draft_line (entity_id, draft_id, line_no, account_id, side, amount, memo) VALUES ${sql.join(values, sql`, `)}`);
  }
  await tx.execute(sql`UPDATE public.draft SET memo = ${memo} WHERE entity_id = ${entityId}::uuid AND id = ${draft.id}::uuid`);
  const after = await tx.execute<{ version: number }>(sql`SELECT d.version FROM public.draft d WHERE d.id = ${draft.id}::uuid`);
  return { draftVersion: after.rows[0]!.version };
}

/** D52: remove the rule that filled a row, if it is still the version shown. */
export async function removeRule(tx: Tx, entityId: string, ruleId: string, ruleVersion: number): Promise<void> {
  await requireManager(tx, entityId);
  if (!UUID.test(ruleId)) refuse('not_found');
  const gone = await tx.execute<{ id: string }>(
    sql`DELETE FROM public.rule WHERE entity_id = ${entityId}::uuid AND id = ${ruleId}::uuid AND version = ${ruleVersion} RETURNING id`,
  );
  if (gone.rows.length > 0) return;
  const there = await tx.execute(sql`SELECT 1 FROM public.rule WHERE entity_id = ${entityId}::uuid AND id = ${ruleId}::uuid`);
  refuse(there.rows.length > 0 ? 'stale' : 'not_found');
}
