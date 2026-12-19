// POLY-194 ruling §6 (b018af35): the requests the connect dialog's map step sends, apart from the component so a test can run them. Save sends one PATCH
// per account with the chosen custodial account (or none); Skip for now sends one per account with none, so nothing imports; closing the step sends nothing.
import { bodyOf, type Values } from '../custodial/create';
import { createAndMap, mapProviderAccount, needsStepUp } from './api';
import { CREATE, type Refusal } from './map-cards';

/** Save: every account is sent, the choice or Not tracked. True when every request was accepted. */
export async function saveChoices(entity: string, accountIds: string[], choice: Record<string, string>, fetcher?: typeof fetch, feedStarts: Record<string, string> = {}): Promise<boolean> {
  let ok = true;
  for (const id of accountIds) if ((await mapProviderAccount(entity, id, choice[id] || null, choice[id] ? feedStarts[id] || undefined : undefined, fetcher)).status !== 200) ok = false;
  return ok;
}

/** Skip for now: every account saved as Not tracked. True when every request was accepted. */
export const skipAll = (entity: string, accountIds: string[], fetcher?: typeof fetch): Promise<boolean> => saveChoices(entity, accountIds, {}, fetcher);

/** One card's save (POLY-253): a card that adds an account and has none added yet sends one create-and-map (POLY-221 C1); any other sends its map with the feed start it opens. */
export type CardPlan = {
  id: string;
  /** The custodial account it goes to, '' for Not tracked, or CREATE. */
  choice: string;
  /** The created account's fields, when choice is CREATE. */
  create?: Values;
  /** An account this window already added for the card: it is linked, never added again. */
  createdId?: string;
  /** Sent only when the map opens a feed. */
  feedStart?: string;
  /** The custodial account's name, for the card's words. */
  name: string;
};
export type CardOutcome =
  | { status: 'saved'; custodialId: string | null; added: boolean; feedStart: string | null; /** POLY-221 C1: added and linked by an earlier Save whose answer was lost; `feedStart` is the stored one. */ already?: true }
  | { status: 'refused'; refusal: Refusal; createdId?: string };
export type SaveRun = { outcomes: Record<string, CardOutcome>; /** Added before the check was asked; kept and linked after it. */ created: Record<string, string>; stepUp: boolean };

/** Writes card by card and stops at the first `step_up_required`, so one Confirm it's you covers the rest; the dialog calls it again after the check. */
export async function saveCards(entity: string, entityName: string, plans: CardPlan[], fetcher: typeof fetch = fetch): Promise<SaveRun> {
  const outcomes: Record<string, CardOutcome> = {};
  const created: Record<string, string> = {};
  // A 429 ends the Save there: the card it hit and every card not yet sent say so, and nothing more is sent until the next press.
  const tooMany = (from: number) => {
    for (const q of plans.slice(from)) outcomes[q.id] = { status: 'refused', refusal: { kind: 'too_many', name: q.name }, ...(created[q.id] ?? q.createdId ? { createdId: created[q.id] ?? q.createdId! } : {}) };
    return { outcomes, created, stepUp: false };
  };
  for (const [i, p] of plans.entries()) {
    if (p.choice === CREATE && !p.createdId) {
      // POLY-221 C1: one transaction adds and links the account, so a refusal adds nothing and a Save after a lost answer finds the account it added.
      const m = await createAndMap(entity, p.id, bodyOf(p.create!), p.feedStart, fetcher);
      if (m.status === 200 && m.custodialId) {
        created[p.id] = m.custodialId;
        outcomes[p.id] = { status: 'saved', custodialId: m.custodialId, added: true, feedStart: p.feedStart ?? null };
        continue;
      }
      // POLY-221 C1 (design.md § C1): the account is already added and linked, with the feed start stored then; a saved outcome, never a second account.
      if (m.status === 409 && m.code === 'already_linked' && m.custodialId) {
        created[p.id] = m.custodialId;
        outcomes[p.id] = { status: 'saved', custodialId: m.custodialId, added: true, feedStart: m.storedStart, already: true };
        continue;
      }
      if (needsStepUp(m)) return { outcomes, created, stepUp: true };
      if (m.status === 429) return tooMany(i);
      if (m.status === 409 && m.code === 'hand_entry_after' && m.body?.date) outcomes[p.id] = { status: 'refused', refusal: { kind: 'hand_entry_after', name: p.name, date: m.body.date } };
      else if (m.status === 409 && m.code === 'feed_open') outcomes[p.id] = { status: 'refused', refusal: { kind: 'feed_open', name: p.name } };
      else outcomes[p.id] = { status: 'refused', refusal: m.status === 404 ? { kind: 'create_refused', entity: entityName } : { kind: 'create_failed', name: p.name } };
      continue;
    }
    const custodialId: string | null = p.choice === CREATE ? p.createdId! : p.choice === '' ? null : p.choice;
    const m = await mapProviderAccount(entity, p.id, custodialId, custodialId ? p.feedStart : undefined, fetcher);
    if (m.status === 200) {
      outcomes[p.id] = { status: 'saved', custodialId, added: !!p.createdId, feedStart: custodialId ? (p.feedStart ?? null) : null };
      continue;
    }
    const createdId = p.createdId;
    if (needsStepUp(m)) return { outcomes, created, stepUp: true };
    if (m.status === 429) return tooMany(i);
    const keep = createdId ? { createdId } : {};
    if (m.status === 409 && m.code === 'hand_entry_after' && m.body?.date) outcomes[p.id] = { status: 'refused', refusal: { kind: 'hand_entry_after', name: p.name, date: m.body.date }, ...keep };
    else if (m.status === 409 && m.code === 'feed_open') outcomes[p.id] = { status: 'refused', refusal: { kind: 'feed_open', name: p.name }, ...keep };
    else outcomes[p.id] = { status: 'refused', refusal: createdId ? { kind: 'added_not_linked', name: p.name } : custodialId === null ? { kind: 'untrack_failed', name: p.name } : { kind: 'failed', name: p.name }, ...keep };
  }
  return { outcomes, created, stepUp: false };
}

