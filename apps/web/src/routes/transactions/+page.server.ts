import { entityReadSettings, withSession } from '@poly/db';
import { reviewList } from '@poly/posting';
import { error } from '@sveltejs/kit';
import { plainName } from '../../lib/shell/entity-switcher';
import type { PageServerLoad } from './$types';

// POLY-191 ruling §5 and §6: one read of the current entity's drafts and posted rows, streamed so the page can draw its loading
// state. `?posted=<id>` asks for that row too, whatever its age (P1). The load writes nothing.
export const load: PageServerLoad = async ({ locals, parent, url }) => {
  const handle = locals.handle;
  if (!handle) error(401);
  const { current, switcher } = await parent();
  const member = switcher?.find((e) => e.id === current);
  if (!current || !member) return { entityId: null, entityName: '', role: 'viewer' as const, review: null, entry: null };
  const posted = url.searchParams.get('posted') ?? undefined;
  // `?entry=<entryId>` asks for that hand entry the same way (POLY-211 ruling §2.3).
  const entry = url.searchParams.get('entry') ?? undefined;
  // POLY-238: the planner settings (SECURITY C-97) before the read's first table read.
  const review = withSession(handle, async (tx) => { await entityReadSettings(tx); return reviewList(tx, current, { posted, entry }); });
  // A read that fails before the response is being streamed must not count as an unhandled rejection.
  review.catch(() => {});
  return { entityId: current, entityName: plainName(member.name), role: member.role, review, entry: entry ?? null };
};
