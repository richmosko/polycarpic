// POLY-194 ruling §6 (b018af35): the requests the connect dialog's map step sends, apart from the component so a test can run them. Save sends one PATCH
// per account with the chosen custodial account (or none); Skip for now sends one per account with none, so nothing imports; closing the step sends nothing.
import { mapProviderAccount } from './api';

/** Save: every account is sent, the choice or Not tracked. True when every request was accepted. */
export async function saveChoices(entity: string, accountIds: string[], choice: Record<string, string>, fetcher?: typeof fetch, feedStarts: Record<string, string> = {}): Promise<boolean> {
  let ok = true;
  for (const id of accountIds) if ((await mapProviderAccount(entity, id, choice[id] || null, choice[id] ? feedStarts[id] || undefined : undefined, fetcher)).status !== 200) ok = false;
  return ok;
}

/** Skip for now: every account saved as Not tracked. True when every request was accepted. */
export const skipAll = (entity: string, accountIds: string[], fetcher?: typeof fetch): Promise<boolean> => saveChoices(entity, accountIds, {}, fetcher);
