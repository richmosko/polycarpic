import { withSession } from '@poly/db';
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
  const entry = switcher?.find((e) => e.id === current);
  if (!current || !entry) return { entityId: null, entityName: '', role: 'viewer' as const, review: null };
  const posted = url.searchParams.get('posted') ?? undefined;
  const review = withSession(handle, (tx) => reviewList(tx, current, { posted }));
  // A read that fails before the response is being streamed must not count as an unhandled rejection.
  review.catch(() => {});
  return { entityId: current, entityName: plainName(entry.name), role: entry.role, review };
};
