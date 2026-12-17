import { listMyEntities, mySecondStep } from '@poly/auth/web';
import { withEntityRead } from '@poly/db';
import { exportPage } from '@poly/ledger';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// POLY-110 R8: Settings › Export. An owner of the entity only. The shell's own fallback (an `?entity=` that is not the caller's quietly becomes the first
// entity) is NOT used: the raw `?entity=` is read, and anything but one of the caller's entities held as owner is the shell's Page not found, the same for a
// viewer, a manager, a non-member, an unknown id and a locked owner (S1, S2, RV6). The list is `visible_entities`-backed, so a locked entity is absent.
export const load: PageServerLoad = async ({ locals, parent, url }) => {
  if (!locals.handle) error(401);
  const handle = locals.handle;
  const { current, switcher } = await parent();
  const asked = url.searchParams.get('entity');
  const id = asked ?? current ?? null;
  const entry = id === null ? undefined : switcher?.find((e) => e.id === id);
  if (!id || !entry || entry.role !== 'owner') error(404);

  const [own, step, reads] = await Promise.all([
    listMyEntities(handle),
    mySecondStep(handle),
    withEntityRead(handle, (tx) => exportPage(tx, id)),
  ]);
  const name = own.find((e) => e.id === id)?.name ?? entry.name;
  const { secondStep: s } = step;
  return {
    entity: { id, label: entry.name, name },
    counts: reads.card,
    receipt: reads.lastExport
      ? {
          at: reads.lastExport.at,
          actorUserId: reads.lastExport.actorUserId,
          fileName: reads.lastExport.fileName,
          sha256: reads.lastExport.sha256,
          bytes: reads.lastExport.bytes,
          head: reads.lastExport.head ? { number: reads.lastExport.head.journalNumber, hash: reads.lastExport.head.entryHash, alg: reads.lastExport.head.algVersion } : null,
        }
      : null,
    /** The ledger's current entry number, for "entries posted since"; null with nothing posted. */
    headNumber: reads.head ? Number(reads.head.journalNumber) : null,
    /** What Export asks of the user: no method set up opens set-up first (#no-mfa); otherwise Confirm it's you when the server asks. */
    secondStep: { on: s.secondStepAt !== null, resume: s.step, hasPassword: s.hasPassword, hasApp: s.totpAddedAt !== null, hasPasskey: s.passkeys.length > 0 },
  };
};
