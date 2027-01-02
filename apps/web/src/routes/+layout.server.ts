import { countMyUnreadNotices, myShell, mySecondStep } from '@poly/auth/web';
import { entityLabel } from '../lib/shell/entity-switcher';
import { clusterOf, ENTITY_HINT, readEntityHint, resolveEntity, type SwitcherEntry } from '../lib/shell/shell-data';
import type { LayoutServerLoad } from './$types';

/** The projection carries no token (ARCH §3.1c): only these fields ever reach the page. */
export const load: LayoutServerLoad = ({ locals, url, cookies }) => {
  const s = locals.session;
  const shell = {
    session: s
      ? {
          user: { id: s.user.id, name: s.user.name, image: s.user.image },
          expiresAt: s.expiresAt,
        }
      : null,
  };
  // A held user's page loads no entity data (POLY-150 R1.3).
  if (!s || !locals.handle || locals.secondStepRequired) return shell;
  // POLY-133 R3: the switcher, the resolved current entity and its cluster, each under its own key (a page's data wins over the
  // layout's, and /entities has an `entities` of its own). Nothing else of the member rows leaves the server (S14).
  // POLY-166: `locked` is the database's count of the entities it leaves out of the list below. Only while there are some does the page
  // also need what the set-up dialog starts from, since its button is then on every page.
  const locked = locals.lockedCount ?? 0;
  const start = locked > 0 ? mySecondStep(locals.handle).then(({ secondStep: s }) => ({ resume: s.step, hasPassword: s.hasPassword })) : null;
  // POLY-193: the number on the avatar. A count and nothing else of the notices.
  return Promise.all([myShell(locals.handle), start, countMyUnreadNotices(locals.handle)]).then(([{ entities, members }, setUp, unread]) => {
    const current = resolveEntity(entities, url.searchParams.get('entity'), readEntityHint(cookies.get(ENTITY_HINT), entities));
    const switcher: SwitcherEntry[] = entities.map((e) => ({ id: e.id, name: entityLabel(e), type: e.type, role: e.role }));
    return { ...shell, switcher, current, cluster: clusterOf(members, current), locked, unread, ...(setUp ? { setUp } : {}) };
  });
};
