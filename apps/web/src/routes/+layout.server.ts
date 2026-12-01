import { listMyEntities } from '@poly/auth/web';
import { entityLabel } from '../lib/shell/entity-switcher';
import type { LayoutServerLoad } from './$types';

/** The projection carries no token (ARCH §3.1c): only these fields ever reach the page. */
export const load: LayoutServerLoad = ({ locals }) => {
  const s = locals.session;
  const shell = {
    session: s
      ? {
          user: { id: s.user.id, name: s.user.name, image: s.user.image },
          expiresAt: s.expiresAt,
        }
      : null,
  };
  // POLY-129 R4: the top-bar switcher's entities, ids and names only. A held user's page loads no entity data (POLY-150 R1.3).
  if (!s || !locals.handle || locals.secondStepRequired) return shell;
  // Its own key: a page's data wins over the layout's, and /entities has an `entities` of its own.
  return listMyEntities(locals.handle).then((all) => ({ ...shell, switcher: all.map((e) => ({ id: e.id, name: entityLabel(e) })) }));
};
