import { myShell } from '@poly/auth/web';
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
  return myShell(locals.handle).then(({ entities, members }) => {
    const current = resolveEntity(entities, url.searchParams.get('entity'), readEntityHint(cookies.get(ENTITY_HINT), entities));
    const switcher: SwitcherEntry[] = entities.map((e) => ({ id: e.id, name: entityLabel(e), type: e.type, role: e.role }));
    return { ...shell, switcher, current, cluster: clusterOf(members, current) };
  });
};
