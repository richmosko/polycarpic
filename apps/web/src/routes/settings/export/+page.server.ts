import { listMyEntities, mySecondStep } from '@poly/auth/web';
import { withSession } from '@poly/db';
import { exportCounts, head, lastExport } from '@poly/ledger';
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
    withSession(handle, async (tx) => ({ counts: await exportCounts(tx, id), receipt: await lastExport(tx, id), head: await head(tx, id) })),
  ]);
  const name = own.find((e) => e.id === id)?.name ?? entry.name;
  const { secondStep: s } = step;
  const by = (table: string) => reads.counts.byTable[table] ?? 0;
  return {
    entity: { id, label: entry.name, name },
    counts: { accounts: by('public.ledger_account'), journalEntries: by('public.journal_entry'), rawImports: by('public.raw_transaction'), drafts: by('public.draft'), total: reads.counts.total },
    receipt: reads.receipt
      ? {
          at: reads.receipt.at,
          actorUserId: reads.receipt.actorUserId,
          fileName: reads.receipt.fileName,
          sha256: reads.receipt.sha256,
          bytes: reads.receipt.bytes,
          head: reads.receipt.head ? { number: reads.receipt.head.journalNumber, hash: reads.receipt.head.entryHash, alg: reads.receipt.head.algVersion } : null,
        }
      : null,
    /** The ledger's current entry number, for "entries posted since"; null with nothing posted. */
    headNumber: reads.head ? Number(reads.head.journalNumber) : null,
    /** What Export asks of the user: no method set up opens set-up first (#no-mfa); otherwise Confirm it's you when the server asks. */
    secondStep: { on: s.secondStepAt !== null, resume: s.step, hasPassword: s.hasPassword, hasApp: s.totpAddedAt !== null, hasPasskey: s.passkeys.length > 0 },
  };
};
