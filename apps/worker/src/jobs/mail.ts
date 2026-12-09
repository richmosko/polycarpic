// mail.drain (POLY-137 R5.2, R3.6, R3.7): claims up to `limit` outbox rows, one mail per row. A held method_added row mints a 32-byte token,
// arms its sha256 with the database, then mails the cancel link in the URL fragment. The worker has no recipient cap: notices are never counted.
// An invitation or role offer (POLY-174 R1.2) works the same way: the token is drawn per attempt, only its sha256 goes to the database,
// and the token lives in this process for that one attempt. A row whose invitation has ended sends nothing and is closed.
import { createHash, randomBytes } from 'node:crypto';
import { armHoldCancel, armInvitation, claimMail, exportMailActor, mailFailed, mailSent, type ClaimedMail } from '@poly/db/jobs';
import {
  backupCodeUsedMail, backupCodesReplacedMail, methodAddedFirstMail, methodAddedHeldMail, methodRemovedMail, passwordChangedMail,
  providerLinkedMail, providerUnlinkedMail, secondStepResetMail, invitationMail, roleOfferMail, ledgerChainBreakMail, exportCompletedMail,
  type LinkedProvider, type Mail, type Mailer, type Method, type OfferedRole,
} from '@poly/mail';
import { invitationPageLink } from '@poly/tenancy';

const LIMIT = 20;

const ROLES: readonly OfferedRole[] = ['viewer', 'manager', 'owner'];
const roleOf = (v: unknown): OfferedRole => {
  const role = ROLES.find((r) => r === v);
  if (!role) throw new Error('an offer mail names no role');
  return role;
};

/** The invitation or offer mail, armed before it is rendered; null when the invitation has ended. */
async function offerMail(row: ClaimedMail, origin: string): Promise<Pick<Mail, 'subject' | 'text'> | null> {
  const p = row.payload as { inviter_name?: unknown; entity_name?: unknown; role?: unknown; current_role?: unknown };
  const token = randomBytes(32);
  if (!(await armInvitation(row.id, createHash('sha256').update(token).digest()))) return null;
  const common = {
    inviterName: String(p.inviter_name ?? ''),
    entityName: String(p.entity_name ?? ''),
    role: roleOf(p.role),
    link: invitationPageLink(origin, token.toString('base64url')),
  };
  return row.kind === 'role_offer' ? roleOfferMail({ ...common, currentRole: roleOf(p.current_role) }) : invitationMail(common);
}

async function render(row: ClaimedMail, origin: string): Promise<Pick<Mail, 'subject' | 'text'> | null> {
  const p = row.payload as { methods?: unknown; providers?: unknown; at?: unknown; usable_at?: unknown };
  const at = typeof p.at === 'string' ? p.at : new Date();
  const providers = (Array.isArray(p.providers) ? p.providers : []).filter((x): x is LinkedProvider => x === 'google' || x === 'github');
  const methods = (Array.isArray(p.methods) ? p.methods : []).filter((m): m is Method => m === 'totp' || m === 'passkey');
  switch (row.kind) {
    case 'method_added': {
      if (typeof p.usable_at !== 'string') return methodAddedFirstMail({ methods, at });
      const token = randomBytes(32);
      const until = await armHoldCancel(row.id, createHash('sha256').update(token).digest());
      // NULL: no hold of this mail is held any more (after a cancel). The mail carries no link.
      return methodAddedHeldMail({ methods, at, until: until ?? p.usable_at, origin, cancelToken: until ? token.toString('base64url') : null });
    }
    case 'method_removed': return methodRemovedMail({ methods, at });
    case 'backup_codes_replaced': return backupCodesReplacedMail({ at });
    case 'backup_code_used': return backupCodeUsedMail({ at });
    case 'password_changed': return passwordChangedMail({ at, origin });
    case 'provider_linked': return providerLinkedMail({ providers, at });
    case 'provider_unlinked': return providerUnlinkedMail({ providers, at });
    case 'second_step_reset': return secondStepResetMail({ at });
    case 'invitation':
    case 'role_offer': return offerMail(row, origin);
    case 'ledger_chain_break': {
      const l = row.payload as { entity_name?: unknown; code?: unknown; journal_number?: unknown };
      const journalNumber = typeof l.journal_number === 'number' || typeof l.journal_number === 'string' ? l.journal_number : null;
      return ledgerChainBreakMail({ entityName: String(l.entity_name ?? ''), code: String(l.code ?? ''), journalNumber });
    }
    case 'export_completed': {
      // The exporter's name and the "you" flag come from the database at send time, never from the payload (POLY-110 C1, RV5).
      const x = row.payload as { entity_name?: unknown; at?: unknown; head?: { journal_number?: unknown; entry_hash?: unknown; alg_version?: unknown } | null; sha256?: unknown };
      const actor = await exportMailActor(row.id);
      if (!actor) throw new Error('an export mail names no exporter');
      const h = x.head ?? null;
      return exportCompletedMail({
        entityName: String(x.entity_name ?? ''),
        at,
        head: h ? { journalNumber: String(h.journal_number), entryHash: String(h.entry_hash), algVersion: Number(h.alg_version) } : null,
        sha256: String(x.sha256 ?? ''),
        isExporter: actor.isExporter,
        exporterName: actor.name,
      });
    }
    default: throw new Error('unknown outbox kind');
  }
}

export async function drainMail(o: { mailer: Mailer; origin: string; limit?: number }): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < (o.limit ?? LIMIT); i++) {
    const row = await claimMail();
    if (!row) break;
    try {
      const body = await render(row, o.origin);
      if (body) await o.mailer.send({ to: row.toAddress, ...body, idempotencyKey: `mail-${row.id}-${row.attempts}` });
      await mailSent(row.id);
      if (body) sent++;
    } catch (e) {
      const status = (e as { status?: unknown } | null)?.status;
      failed++;
      await mailFailed(row.id, typeof status === 'number' ? status : null).catch(() => {});
    }
  }
  return { sent, failed };
}
