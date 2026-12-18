import { mySecondStep } from '@poly/auth/web';
import { withEntityRead } from '@poly/db';
import { custodialSummary, linkedInfo } from '@poly/ledger';
import { error } from '@sveltejs/kit';
import { readConnections, readSchedule } from '../../../lib/connections/api';
import type { Target } from '../../../lib/connections/types';
import type { PageServerLoad } from './$types';

// POLY-194 ruling §6: the connections of the current entity, read from the one GET (the page draws controls from `canLink` and `canUnlink`; the
// database refuses regardless). The custodial accounts are read for every member (names of mapped accounts); the second-step state only for a member who can link.
export const load: PageServerLoad = async ({ locals, parent, fetch }) => {
  if (!locals.handle) error(401);
  const handle = locals.handle;
  const { current, switcher } = await parent();
  const entry = current ? switcher?.find((e) => e.id === current) : undefined;
  if (!current || !entry) return { entity: null, view: null, targets: [] as Target[], secondStep: null, importSchedule: null, canSchedule: false };
  // POLY-204 D11: every member reads the schedule (the line under the cards, the Off wording); only a manager or owner is pointed at changing it.
  const [view, importSchedule] = await Promise.all([readConnections(current, fetch), readSchedule(current, fetch)]);
  // A non-member's or unknown entity's GET answers 404; anything else unreadable is an error page, never an empty list.
  if (!view) error(404);
  let targets: Target[] = [];
  let secondStep: { on: boolean; resume: unknown; hasPassword: boolean; hasApp: boolean; hasPasskey: boolean } | null = null;
  // The custodial accounts' names are read for every member: a mapped account's row names its destination, viewer or not.
  const asOf = new Date().toISOString().slice(0, 10);
  // A manager's map needs each account's feed: the open feed's start, the latest entry by hand and where the last feed ended (POLY-220 §4).
  const manager = entry.role === 'owner' || entry.role === 'manager';
  const { items, infos } = await withEntityRead(handle, async (tx) => ({ items: await custodialSummary(tx, current, asOf), infos: manager ? await linkedInfo(tx, current, true) : [] }));
  const feedOf = new Map(infos.map((f) => [f.custodialId, f]));
  targets = items.map((i) => {
    const f = feedOf.get(i.id);
    const last = f?.ranges.at(-1);
    return {
      id: i.id,
      name: i.name,
      mask: i.numberLast4 ? `··${i.numberLast4}` : null,
      ...(f ? { feed: { openStart: f.ranges.find((r) => r.end === null)?.start ?? null, latestHand: f.latestHand, lastEnd: last?.end ?? null, lastFeed: last?.end ? { start: last.start, end: last.end } : null } } : {}),
    };
  });
  // KP21: with linking off nothing on the page starts a link, so the state is read only when an Unlink can ask for a step-up (the unlink route still does).
  if (view.canLink && (view.linkOn || view.connections.some((c) => c.canUnlink || c.canAskAgain))) {
    const s = (await mySecondStep(handle)).secondStep;
    secondStep = { on: s.secondStepAt !== null, resume: s.step, hasPassword: s.hasPassword, hasApp: s.totpAddedAt !== null, hasPasskey: s.passkeys.length > 0 };
  }
  return { entity: { id: current, name: entry.name }, view, targets, secondStep, importSchedule, canSchedule: manager };
};
