import { mySecondStep } from '@poly/auth/web';
import { withSession } from '@poly/db';
import { custodialSummary } from '@poly/ledger';
import { error } from '@sveltejs/kit';
import { readConnections } from '../../../lib/connections/api';
import type { Target } from '../../../lib/connections/types';
import type { PageServerLoad } from './$types';

// POLY-194 ruling §6: the connections of the current entity, read from the one GET (the page draws controls from `canLink` and `canUnlink`; the
// database refuses regardless). The custodial accounts a provider account can be mapped to are read only for a member who can map.
export const load: PageServerLoad = async ({ locals, parent, fetch }) => {
  if (!locals.handle) error(401);
  const handle = locals.handle;
  const { current, switcher } = await parent();
  const entry = current ? switcher?.find((e) => e.id === current) : undefined;
  if (!current || !entry) return { entity: null, view: null, targets: [] as Target[], secondStep: null };
  const view = await readConnections(current, fetch);
  // A non-member's or unknown entity's GET answers 404; anything else unreadable is an error page, never an empty list.
  if (!view) error(404);
  let targets: Target[] = [];
  let secondStep: { on: boolean; resume: unknown; hasPassword: boolean; hasApp: boolean; hasPasskey: boolean } | null = null;
  if (view.canLink) {
    const s = (await mySecondStep(handle)).secondStep;
    secondStep = { on: s.secondStepAt !== null, resume: s.step, hasPassword: s.hasPassword, hasApp: s.totpAddedAt !== null, hasPasskey: s.passkeys.length > 0 };
    const asOf = new Date().toISOString().slice(0, 10);
    const items = await withSession(handle, (tx) => custodialSummary(tx, current, asOf));
    targets = items.map((i) => ({ id: i.id, name: i.name, mask: i.numberLast4 ? `··${i.numberLast4}` : null }));
  }
  return { entity: { id: current, name: entry.name }, view, targets, secondStep };
};
