// R1.7: fixed strings with placeholders. No user-supplied string appears in any mail, with one exception (POLY-174 R1.2, seceng C8):
// the invitation and the role offer name the inviter and the entity, as plain text, stripped and capped.
import type { Mail } from './index.ts';

export type Method = 'totp' | 'passkey';
type Body = Pick<Mail, 'subject' | 'text'>;

/** `2026-11-21 18:04 UTC` */
export function utc(d: Date | string): string {
  const x = typeof d === 'string' ? new Date(d) : d;
  return `${x.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

const one = (m: Method): string => (m === 'totp' ? 'An authenticator app' : 'A passkey');
const was = (ms: readonly Method[], verb: 'added' | 'removed'): string =>
  ms.length === 1 ? `${one(ms[0]!)} was ${verb}` : `${ms.length} sign-in methods were ${verb}`;

export const magicLinkMail = (o: { url: string }): Body => ({
  subject: 'Your Polycarpic sign-in link',
  text: `Use this link to sign in to Polycarpic. It works once, for 5 minutes:\n\n${o.url}\n\nIf you did not ask for it, ignore this email. Nobody can sign in without the link.`,
});

export const secondStepCodeMail = (o: { code: string }): Body => ({
  subject: 'Your Polycarpic confirmation code',
  text: `Your code is ${o.code}. It works once, for 10 minutes, to set up multi-factor authentication on your Polycarpic account.\n\nNobody from Polycarpic will ask you for this code. If you did not ask for it, someone may know your password: change it.`,
});

export const resetPasswordMail = (o: { origin: string; token: string }): Body => ({
  subject: 'Reset your Polycarpic password',
  text: `Use this link to choose a new password. It works once, for 15 minutes:\n\n${o.origin}/sign-in/reset#${o.token}\n\nChoosing a new password signs your account out on every device. If you did not ask for this, ignore this email: your password has not changed.`,
});

const ADDED_SUBJECT = 'A sign-in method was added to your Polycarpic account';

/** A held add. `cancelToken` null = the link is not armed (after a cancel). */
export const methodAddedHeldMail = (o: { methods: readonly Method[]; at: Date | string; until: Date | string; origin: string; cancelToken: string | null }): Body => {
  const head = `${was(o.methods, 'added')} for multi-factor authentication on your Polycarpic account on ${utc(o.at)}.\n\nIt will not work until ${utc(o.until)}, at least 24 hours from this email.\n\nIf you added it, you need do nothing.\n\n`;
  const tail = o.cancelToken === null
    ? 'If you did not add it, someone else may be signed in as you. Sign in, remove it under Settings, Sign-in and multi-factor authentication, change your password, and tell your operator.'
    : `If you did not add it, someone else may be signed in as you. Cancel it before ${utc(o.until)}:\n\n${o.origin}/sign-in/cancel-method#${o.cancelToken}\n\nCancelling removes the new method and signs your account out on every device. Then change your password.`;
  return { subject: ADDED_SUBJECT, text: head + tail };
};

export const methodAddedFirstMail = (o: { methods: readonly Method[]; at: Date | string }): Body => ({
  subject: ADDED_SUBJECT,
  text: `${was(o.methods, 'added')} for multi-factor authentication on your Polycarpic account on ${utc(o.at)}. It is your first method, so it works now.\n\nIf you did not add it, someone else may be signed in as you: change your password at once and ask your operator to reset your multi-factor authentication.`,
});

export const methodRemovedMail = (o: { methods: readonly Method[]; at: Date | string }): Body => ({
  subject: 'A sign-in method was removed from your Polycarpic account',
  text: `${was(o.methods, 'removed')} from multi-factor authentication on your Polycarpic account on ${utc(o.at)}.\n\nIf you did not remove ${o.methods.length === 1 ? 'it' : 'them'}, someone else may be signed in as you: change your password and tell your operator.`,
});

/** The operator's reset of a second step. No link, name or address: the time is the only thing that varies. */
export const secondStepResetMail = (o: { at: Date | string }): Body => ({
  subject: 'Your multi-factor authentication was reset',
  text: `The person who runs this Polycarpic reset multi-factor authentication on this account at ${utc(o.at)}. Every passkey, authenticator app and backup code on it was removed, and every device was signed out.\n\nIf you asked for this, sign in and set up multi-factor authentication again.\n\nIf you did not ask for it, contact the person who runs Polycarpic at once, by a phone number or in person, not by replying to this email.`,
});

export const backupCodesReplacedMail = (o: { at: Date | string }): Body => ({
  subject: 'New backup codes were made for your Polycarpic account',
  text: `New backup codes were made for your Polycarpic account on ${utc(o.at)}. Your old backup codes no longer work.\n\nIf you did not make them, someone else may be signed in as you: change your password and tell your operator.`,
});

export const backupCodeUsedMail = (o: { at: Date | string }): Body => ({
  subject: 'A backup code was used on your Polycarpic account',
  text: `A backup code was used to sign in to your Polycarpic account on ${utc(o.at)}.\n\nIf it was not you, someone has your password and one of your backup codes: change your password and make new codes.`,
});

export const passwordChangedMail = (o: { at: Date | string; origin: string }): Body => ({
  subject: 'Your Polycarpic password was changed',
  text: `The password for your Polycarpic account was changed on ${utc(o.at)}.\n\nIf you did not change it, someone else may be signed in as you: reset your password at ${o.origin}/sign-in/forgot and tell your operator.`,
});

export type LinkedProvider = 'google' | 'github';
const PROVIDER_NAMES: Record<LinkedProvider, string> = { google: 'Google', github: 'GitHub' };
// The provider's name only, never the address it knows the user by. Several in one transaction are one mail.
const named = (ps: readonly LinkedProvider[]): string => ps.map((p) => PROVIDER_NAMES[p]).join(' and ');

export const providerLinkedMail = (o: { providers: readonly LinkedProvider[]; at: Date | string }): Body => ({
  subject: 'A way to sign in was added to your Polycarpic account',
  text: `Sign-in with ${named(o.providers)} was added to your Polycarpic account on ${utc(o.at)}. It keeps working if you change your password.\n\nIf you did not add it, someone else may be signed in as you: remove it under Settings, Sign-in and multi-factor authentication, change your password, and tell your operator.`,
});

export const providerUnlinkedMail = (o: { providers: readonly LinkedProvider[]; at: Date | string }): Body => ({
  subject: 'A way to sign in was removed from your Polycarpic account',
  text: `Sign-in with ${named(o.providers)} was removed from your Polycarpic account on ${utc(o.at)}.\n\nIf you did not remove it, someone else may be signed in as you: change your password and tell your operator.`,
});

export type OfferedRole = 'viewer' | 'manager' | 'owner';

/** A name as an offer mail shows it: no control or bidirectional control character (so no line break), at most 80 characters. */
const shownName = (s: string): string =>
  Array.from(s.replace(/[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]/gu, ''))
    .slice(0, 80)
    .join('');

/**
 * M1 (C8, C9: exactly one link): a name a mail client could turn into a link is left out, whole. A scheme, "www.", an "@", or a
 * dot (or an ideographic full stop) followed by two or more letters. No look-alike defanging; the app's pages keep the real name.
 */
const LINK_SHAPED = /:\/\/|www\.|@|[\p{L}\p{N}\p{M}_-][.\u3002\uFF0E\uFF61][\p{L}\p{M}]{2,}|\d{1,3}(?:[.\u3002\uFF0E\uFF61]\d{1,3}){3}/iu;
const mailedName = (s: string, fallback: 'Someone' | 'an entity'): { name: string; left: boolean } => {
  const name = shownName(s);
  return LINK_SHAPED.test(name) ? { name: fallback, left: true } : { name, left: false };
};
const leftOut = (what: 'invitation' | 'offer'): string => `A name was left out of this email to keep it safe. You\u2019ll see the full ${what} after you sign in.`;

const INVITED_TO: Record<OfferedRole, readonly [verb: string, article: string]> = {
  viewer: ['see', 'a viewer'],
  manager: ['help manage', 'a manager'],
  owner: ['own', 'an owner'],
};
const ROLE_SENTENCE: Record<OfferedRole, string> = {
  viewer: 'Viewers see balances, activity and reports, and cannot change anything.',
  manager: 'Managers record and edit transactions and accounts, and cannot change who has access.',
  owner: 'Owners do everything a manager does, plus inviting and removing members and closing the entity.',
};

/** The one email an invitation sends: the same for every address, with one link (C8-C10). */
export const invitationMail = (o: { inviterName: string; entityName: string; role: OfferedRole; link: string }): Body => {
  const from = mailedName(o.inviterName, 'Someone');
  const to = mailedName(o.entityName, 'an entity');
  const [inviter, entity] = [from.name, to.name];
  const [verb, article] = INVITED_TO[o.role];
  return {
    subject: `${inviter} invited you to ${entity} on Polycarpic`,
    text: [
      `${inviter} invited you to ${verb} ${entity} on Polycarpic as ${article}. ${ROLE_SENTENCE[o.role]}`,
      ...(from.left || to.left ? [leftOut('invitation')] : []),
      'Open this link to accept. If you don’t have an account yet, you’ll create one.',
      `Open the invitation:\n${o.link}`,
      'Before you can open what’s shared with you, Polycarpic asks you to set up multi-factor authentication: a quick check each time you sign in that it’s really you, usually Face ID or your fingerprint on your phone. It takes about two minutes.',
      'The invitation expires after 7 days. If you weren’t expecting this, you can ignore this email.',
    ].join('\n\n'),
  };
};

/** The email a role offer sends a seated member, with one link. */
export const roleOfferMail = (o: { inviterName: string; entityName: string; role: OfferedRole; currentRole: OfferedRole; link: string }): Body => {
  const from = mailedName(o.inviterName, 'Someone');
  const to = mailedName(o.entityName, 'an entity');
  const [inviter, entity] = [from.name, to.name];
  const now = INVITED_TO[o.currentRole][1];
  return {
    subject: `${inviter} offered you the ${o.role} role on ${entity}`,
    text: [
      `${inviter} offered you the ${o.role} role on ${entity}, where you’re ${now} now. ${ROLE_SENTENCE[o.role]}`,
      ...(from.left || to.left ? [leftOut('offer')] : []),
      'Open this link to see the offer and accept or decline it. You’ll also find it in Polycarpic, under Notifications.',
      `Open the offer:\n${o.link}`,
      'Accepting asks you to confirm it’s you: your password and code, or a passkey.',
      `The offer expires after 7 days. If you weren’t expecting this, you can ignore this email; you stay ${now}.`,
    ].join('\n\n'),
  };
};

/**
 * POLY-109: the owners' notice that a ledger's hash chain no longer matches (SEV1). The entity's name goes through the offer mails' rule;
 * otherwise only the fixed break code and a journal number, never anything from the books.
 */
export const ledgerChainBreakMail = (o: { entityName: string; code: string; journalNumber: string | number | null }): Body => {
  const entity = mailedName(o.entityName, 'an entity').name;
  const where = o.journalNumber === null ? '' : `, journal entry number ${o.journalNumber}`;
  return {
    subject: 'A ledger check failed on your Polycarpic books',
    text: [
      `Polycarpic checked the posted history of ${entity} and it no longer matches the record kept of it (code ${o.code}${where}).`,
      'The books may have been changed outside Polycarpic, or the database may be damaged. Do not rely on them until this is explained.',
      'Contact the person who runs Polycarpic at once, by a phone number or in person, not by replying to this email.',
    ].join('\n\n'),
  };
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
/** `Dec 8, 2026 at 22:03 UTC` */
const exportedAt = (d: Date | string): string => {
  const x = typeof d === 'string' ? new Date(d) : d;
  return `${MONTHS[x.getUTCMonth()]} ${x.getUTCDate()}, ${x.getUTCFullYear()} at ${x.toISOString().slice(11, 16)} UTC`;
};
/** The exporter's display name, which the database has already stripped and cut (POLY-110 C1). The mail escapes it again and leaves out a name a client could link. */
const escaped = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const exporterLabel = (o: { isExporter: boolean; exporterName: string | null }): string => {
  if (o.isExporter) return 'You';
  if (o.exporterName === null) return 'An owner';
  const shown = mailedName(o.exporterName, 'Someone');
  return shown.left || shown.name === '' ? 'An owner' : escaped(shown.name);
};

/**
 * POLY-110 (R8a, A4, C1): the owners' email when an export of the books is recorded, the exporter's own copy included. It is a copy of the ledger
 * fingerprint held outside the server, so it carries the time, the entity, the Journal ID, the fingerprint version and the full hash, and the file's
 * SHA-256; nothing else of the books. The exporter's name is in the body only, never the Subject.
 */
export const exportCompletedMail = (o: {
  entityName: string;
  at: Date | string;
  head: { journalNumber: string; entryHash: string; algVersion: number } | null;
  sha256: string;
  isExporter: boolean;
  exporterName: string | null;
}): Body => {
  const entity = mailedName(o.entityName, 'an entity').name;
  const who = exporterLabel(o);
  const anon = who === 'An owner';
  const opening = `${who} exported the complete books of ${entity} from Polycarpic on ${exportedAt(o.at)}. Every owner of ${entity} gets this email.`;
  const checksum = `File checksum (SHA-256), which identifies the exact file exported:\n${o.sha256}`;
  const whose = o.isExporter ? 'your' : anon ? 'the exporting owner’s' : `${who}’s`;
  const left = `The file went only to ${whose} browser; it is not attached here and not kept on the server.`;
  if (!o.head) {
    return {
      subject: `${entity} was exported`,
      text: [
        opening,
        `${entity} had no posted entries, so this export carries no ledger fingerprint. The first export after an entry is posted carries one.`,
        checksum,
        left,
      ].join('\n\n'),
    };
  }
  const journalId = `JE-${o.head.journalNumber.padStart(6, '0')}`;
  const ask = o.isExporter || anon ? 'the other owners' : who;
  return {
    subject: `${entity} was exported: keep this ledger fingerprint`,
    text: [
      opening,
      'Keep this email. It is a copy of the ledger fingerprint held outside the Polycarpic server. The ledger fingerprint is a code computed from every posted entry up to the Journal ID below, in order (a SHA-256 hash chain); if any of those entries is changed later, the fingerprint no longer matches, even if the server itself was changed.',
      `Ledger fingerprint (version ${o.head.algVersion}) at ${journalId}:\n${o.head.entryHash}`,
      checksum,
      `${left} If you didn’t expect this export, ask ${ask} about it.`,
    ].join('\n\n'),
  };
};

export interface ChainFailure {
  entityId: string;
  /** A break code, or 'unreadable'. */
  verdict: string;
  journalNumber: string | null;
}
/** POLY-109: the operator's alert. Entity ids, codes, journal numbers and counts only: no name, no address. `counts` null: no list of entities. */
export const ledgerVerifyAlertMail = (o: { counts: { live: number; ok: number; broken: number; unreadable: number } | null; failures: readonly ChainFailure[] }): Body => ({
  subject: 'Polycarpic SEV1: ledger chain check failed',
  text: o.counts === null
    ? 'The ledger chain check could not read the list of entities. Nothing was verified.'
    : [
        `Live entities: ${o.counts.live}. Verified: ${o.counts.ok}. Broken: ${o.counts.broken}. Could not be checked: ${o.counts.unreadable}.`,
        o.failures.map((f) => `${f.entityId} ${f.verdict} journal ${f.journalNumber ?? '-'}`).join('\n'),
      ].join('\n\n'),
});
