// POLY-194 ruling §6 (b018af35): the requests the connect dialog's map step sends, apart from the component so a test can run them. Save sends one PATCH
// per account with the chosen custodial account (or none); Skip for now sends one per account with none, so nothing imports; closing the step sends nothing.
import { bodyOf, type Values } from '../custodial/create';
import { mapProviderAccount, needsStepUp } from './api';
import { CREATE, type Refusal } from './map-cards';

/** Save: every account is sent, the choice or Not tracked. True when every request was accepted. */
export async function saveChoices(entity: string, accountIds: string[], choice: Record<string, string>, fetcher?: typeof fetch, feedStarts: Record<string, string> = {}): Promise<boolean> {
  let ok = true;
  for (const id of accountIds) if ((await mapProviderAccount(entity, id, choice[id] || null, choice[id] ? feedStarts[id] || undefined : undefined, fetcher)).status !== 200) ok = false;
  return ok;
}

/** Skip for now: every account saved as Not tracked. True when every request was accepted. */
export const skipAll = (entity: string, accountIds: string[], fetcher?: typeof fetch): Promise<boolean> => saveChoices(entity, accountIds, {}, fetcher);

/** One card's save (POLY-253): its create first when it adds an account and none was added yet, then its map with the feed start it opens. */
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
  | { status: 'saved'; custodialId: string | null; added: boolean; feedStart: string | null }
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
    let custodialId: string | null = p.choice === '' ? null : p.choice;
    let added = false;
    if (p.choice === CREATE) {
      if (p.createdId) custodialId = p.createdId;
      else {
        const r = await createCustodial(entity, bodyOf(p.create!), fetcher);
        if (r.status === 429) return tooMany(i);
        if (r.status !== 201 || !r.id) {
          outcomes[p.id] = { status: 'refused', refusal: r.status === 404 ? { kind: 'create_refused', entity: entityName } : { kind: 'create_failed', name: p.name } };
          continue;
        }
        custodialId = r.id;
        created[p.id] = r.id;
        added = true;
      }
    }
    const m = await mapProviderAccount(entity, p.id, custodialId, custodialId ? p.feedStart : undefined, fetcher);
    if (m.status === 200) {
      outcomes[p.id] = { status: 'saved', custodialId, added: added || !!p.createdId, feedStart: custodialId ? (p.feedStart ?? null) : null };
      continue;
    }
    const createdId = created[p.id] ?? p.createdId;
    if (needsStepUp(m)) return { outcomes, created, stepUp: true };
    if (m.status === 429) return tooMany(i);
    const keep = createdId ? { createdId } : {};
    if (m.status === 409 && m.code === 'hand_entry_after' && m.body?.date) outcomes[p.id] = { status: 'refused', refusal: { kind: 'hand_entry_after', name: p.name, date: m.body.date }, ...keep };
    else if (m.status === 409 && m.code === 'feed_open') outcomes[p.id] = { status: 'refused', refusal: { kind: 'feed_open', name: p.name }, ...keep };
    else outcomes[p.id] = { status: 'refused', refusal: createdId ? { kind: 'added_not_linked', name: p.name } : custodialId === null ? { kind: 'untrack_failed', name: p.name } : { kind: 'failed', name: p.name }, ...keep };
  }
  return { outcomes, created, stepUp: false };
}

/** The existing create route (POLY-108): 201 with the new id; a refusal of standing is 404 and nothing more. */
async function createCustodial(entity: string, body: ReturnType<typeof bodyOf>, fetcher: typeof fetch): Promise<{ status: number; id: string | null }> {
  try {
    const r = await fetcher(`/api/v1/entities/${encodeURIComponent(entity)}/custodial-accounts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const d: unknown = await r.json().catch(() => null);
    const id = d && typeof d === 'object' ? (d as { id?: unknown }).id : null;
    return { status: r.status, id: typeof id === 'string' ? id : null };
  } catch {
    return { status: 0, id: null };
  }
}
