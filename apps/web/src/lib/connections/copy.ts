// The Connections page's words and their small decisions, from DESIGN flow 5.19 and styled-screens/connections.html. Pure, so each sentence is
// pinned by a unit test. A date is read in the viewer's own zone; `now` is a parameter so a test fixes the day.
import type { Batch, Connection, MappedAccount } from './types';

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "today", or "Nov 2" (with the year when it is not this one). */
export function dayOf(iso: string, now: Date): string {
  const d = new Date(iso);
  if (sameDay(d, now)) return 'today';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

/** "9:41 AM". */
export const timeOf = (iso: string): string => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** "Linked Nov 2 by you", "Linked Dec 1 by another member", "… · unlinked Nov 30". */
export function metaLine(c: Pick<Connection, 'linkedAt' | 'unlinkedAt' | 'linkedByMe'>, now: Date): string {
  const by = c.linkedByMe ? 'by you' : 'by another member';
  const tail = c.unlinkedAt ? ` · unlinked ${dayOf(c.unlinkedAt, now)}` : '';
  return `Linked ${dayOf(c.linkedAt, now)} ${by}${tail}`;
}

/** The small word after the name. Only test data is known from the row; a provider's own subtitle waits for its adapter. */
export const kindOf = (c: Pick<Connection, 'provider'>): string | null => (c.provider === 'fake' || c.provider.startsWith('fake-') ? 'test data' : null);

export type Badge = { label: 'Connected' | 'Syncing' | 'Needs attention' | 'Last sync failed' | 'Unlinking' | 'Unlinked'; tone: 'positive' | 'muted' | 'caution' | 'bad' | 'outline' };

export function badgeOf(c: Pick<Connection, 'state' | 'linkHealth' | 'running' | 'lastBatch'>): Badge {
  if (c.state === 'unlinked') return { label: 'Unlinked', tone: 'outline' };
  if (c.state === 'unlinking') return { label: 'Unlinking', tone: 'muted' };
  if (c.linkHealth !== 'ok') return { label: 'Needs attention', tone: 'caution' };
  if (c.running) return { label: 'Syncing', tone: 'muted' };
  if (c.lastBatch?.status === 'failed') return { label: 'Last sync failed', tone: 'bad' };
  return { label: 'Connected', tone: 'positive' };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The result of a finished batch, as the design's last-sync line: the new count is bold in the page, so it comes apart. */
export function resultParts(b: Pick<Batch, 'inserted' | 'duplicate'>): { strong: string | null; rest: string } {
  if (b.inserted === 0) return { strong: null, rest: 'no new transactions' };
  return { strong: `${b.inserted} new`, rest: b.duplicate > 0 ? `, ${plural(b.duplicate, 'duplicate', 'duplicates')} skipped` : '' };
}

export const waitingLine = (n: number): string => `${n} waiting in For review`;
export const stillWaitingLine = (n: number): string => `${n} still waiting in For review`;

/** "Last sync today, 9:41 AM", from the newest finished batch. Null when there is none. */
export function lastSyncHead(b: Batch | null, now: Date): string | null {
  if (!b || b.status !== 'done' || !b.finishedAt) return null;
  return `Last sync ${dayOf(b.finishedAt, now)}, ${timeOf(b.finishedAt)}`;
}

export const syncingLine = (b: Batch | null): string => `Syncing now${b ? `, started ${timeOf(b.startedAt)}` : ''}. New transactions land in For review.`;
export const unlinkingLine = (name: string): string => `Revoking access at ${name}. Imports have stopped. This usually takes under a minute; you can leave this page.`;
export const unlinkingSlowLine = (name: string): string =>
  `Still revoking access at ${name}. Imports have stopped. The provider hasn’t confirmed yet; Polycarpic keeps trying on its own, and nothing more is needed from you.`;
export const unlinkingOffLine = (name: string): string =>
  `Revoking access at ${name}. Imports have stopped. This may wait until connecting is switched back on, then finishes on its own; nothing more is needed from you.`;
export const unlinkedHead = 'Access was revoked at the provider. What it imported stays in the books';

/** The caution box of a connection that needs attention (DESIGN 5.19): the words are keyed by link health, the closing sentence by canUnlink. */
export function attention(
  c: { providerName: string; linkHealth: string; canUnlink: boolean },
  entity: string,
  lastImport: string | null,
  now: Date,
): { title: string; body: string } {
  const p = c.providerName;
  // "<stem>; the last import was Dec 3." with a finished import, "<stem>." without one.
  const ended = (stem: string) => `${stem}${lastImport ? `; the last import was ${dayOf(lastImport, now)}` : ''}.`;
  const action = c.canUnlink ? 'Unlink it and connect again; what is already imported stays.' : `An owner or manager of ${entity} can unlink it and connect again; what is already imported stays.`;
  if (c.linkHealth === 'token_expired')
    return { title: `${p} sign-in expired`, body: `${p} asks you to sign in again from time to time. ${ended('Until then nothing new is imported')} ${action}` };
  if (c.linkHealth === 'principal_invalid')
    return {
      title: `The member who linked ${p} can no longer import`,
      body: `Imports run as the member who linked it, and that member is no longer a manager or owner of ${entity}. ${ended('Nothing new is imported')} ${action}`,
    };
  if (c.linkHealth === 'key_unavailable')
    return {
      title: `${p} can’t import right now`,
      body: `The encryption key that protects this connection’s sign-in is no longer on the server, so Polycarpic can’t use the sign-in. ${ended('Nothing new is imported')} If the person who runs Polycarpic puts the same key back, this clears on its own. Otherwise, ${action.charAt(0).toLowerCase()}${action.slice(1)}\n\nUntil the key is back, Polycarpic can’t revoke its own access at ${p}, so an unlink stays at Unlinking. To end that access now, remove Polycarpic in the ${p} account’s own settings.`,
    };
  if (c.linkHealth === 'stale')
    return {
      title: `No new data from ${p}`,
      body: `${p} hasn’t sent anything new${lastImport ? ` since ${dayOf(lastImport, now)}` : ''}. It may be a delay at the provider; imports keep trying on their own. If it stays like this for days, ${action.charAt(0).toLowerCase()}${action.slice(1)}`,
    };
  return { title: `${p} needs attention`, body: `${ended(`Imports from ${p} have stopped`)} ${action}` };
}

export const NOT_SYNCED = 'Not synced yet. The first import runs on its own; new transactions arrive in For review.';
export const failedSync = (startedAt: string): { title: string; body: string } => ({
  title: `The sync at ${timeOf(startedAt)} didn’t finish`,
  body: 'Nothing from that sync was imported, and what was already imported is unchanged. The next import tries again on its own.',
});
export const unlinkedBanner = (name: string, tracked: number): string =>
  `${name} unlinked. Its access was revoked at the provider. What it imported stays in the books${tracked > 0 ? `, and its ${plural(tracked, 'tracked account', 'tracked accounts')} stay in Custodial Accounts` : ''}.`;
export const SAVE_FAILED = {
  connect: { title: 'Couldn’t save every choice', body: 'The connection is made. An account whose choice wasn’t saved stays Not tracked, so nothing imports into it. Try again, or close this and use Change accounts… later.' },
  change: { title: 'Couldn’t save every change', body: 'An account whose change wasn’t saved keeps its earlier choice. Try again.' },
} as const;
export const unlinkError = (status: number, name: string, entity: string): { title: string; body: string } =>
  status === 429
    ? { title: 'Too many tries', body: 'Wait a minute, then unlink again. Nothing changed.' }
    : status === 404
      ? { title: 'You can’t unlink this connection now', body: `It may have been unlinked already, or your role on ${entity} changed. Close this; the page shows it as it is now.` }
      : { title: `Couldn’t unlink ${name}`, body: 'Nothing changed: the connection still imports. Try again.' };

export const OTHERS_UNLINK = 'Only the member who linked it, or an owner, can unlink it.';

/** A tracked account with no custodial account yet (DESIGN `#unmapped`): the row's words and the line under the rows. */
export const NO_CUSTODIAL = 'No custodial account yet';
/** The same row on a read-only card (Unlinking, Unlinked): nothing is waiting to be chosen. */
export const NO_CUSTODIAL_RECORD = 'No custodial account';
export const countLine = (n: number): string => `${n} ${n === 1 ? 'account' : 'accounts'}`;
export const unmappedHead = (n: number): string => `${n} tracked ${n === 1 ? 'account has' : 'accounts have'} no custodial account yet.`;
export const UNMAPPED_REST = ' Tracked means an account’s transactions import; a custodial account is where they go.';
export const UNMAPPED_ACT = ' Choose one for each with Change accounts…';
export function trackedLine(accounts: Pick<MappedAccount, 'tracked'>[]): string {
  return `${accounts.filter((a) => a.tracked).length} of ${accounts.length} tracked`;
}

export const maskOf = (m: string | null): string | null => (m === null ? null : `··${m}`);

/** The last four of a custodial account picked as default for a provider account with the same last four, else Not tracked. */
export function defaultTarget(mask: string | null, targets: { id: string; mask: string | null }[]): string | null {
  if (mask === null) return null;
  const same = targets.filter((t) => t.mask === maskOf(mask));
  return same.length === 1 ? same[0]!.id : null;
}

export const PAGE_INTRO = (entity: string): string =>
  `A connection links ${entity} to a bank or other provider, so transactions import on their own. They arrive in For review as drafts until a manager or owner posts them.`;
export const EMPTY_TITLE = 'No connections yet';
export const EMPTY_BODY = (entity: string): string => `Connect ${entity} to its bank, card or brokerage provider and transactions import on their own, into For review.`;
export const NO_PROVIDERS = 'No provider is set up on this server yet, so no connection can be made. The person who runs Polycarpic sets them up.';
export const EMPTY_VIEWER = (entity: string): string => `An owner or manager of ${entity} makes connections.`;

export const CONNECT_LEAD = (entity: string): string => `Choose where ${entity}’s transactions come from.`;
export const CONNECT_MFA = 'Connecting asks for multi-factor authentication (MFA) first, a quick check that it’s really you.';
export const MAP_HELP_LEAD = 'A tracked account’s transactions import into the custodial account you choose. ';
export const MAP_HELP_TAIL = ' means nothing is imported from it; you can change this later.';
export const CHANGE_LEAD = 'Changes apply to the next import. What was already imported stays where it is.';

export const stepUpAction = (provider: string, entity: string): string => `Connecting ${provider} to ${entity}`;
export const unlinkStepUpAction = (provider: string): string => `Unlinking ${provider}`;

export const LINK_OFF_TITLE = 'Connecting is switched off on this server';
export const linkOffBody = (entity: string): string =>
  `No new connection can be made until the person who runs Polycarpic sets up the encryption key that protects provider sign-ins. Nothing is wrong with your account or with ${entity}.`;
export const LINK_OFF_EXISTING =
  'Connections already made stay as they are, and Change accounts… works as usual. Unlink… stops that connection’s imports at once; it may show Unlinking until connecting is switched back on, then finishes on its own.';

export const CONNECT_ERRORS = {
  failed: { title: (p: string) => `Couldn’t connect to ${p}`, body: 'Nothing was saved. Try again.' },
  unavailable: {
    title: () => 'Connecting is switched off on this server',
    body: 'The person who runs Polycarpic hasn’t set up the encryption key that protects provider sign-ins, so no connection can be made yet. Nothing was saved.',
  },
  too_many: { title: () => 'Too many tries', body: 'You’ve started several connections in a short time. Wait a minute, then continue.' },
} as const;
export type ConnectError = keyof typeof CONNECT_ERRORS;

/** The answer to a link request, as the dialog's error; null for a pass or a step-up. */
export function linkErrorOf(status: number): ConnectError {
  if (status === 429) return 'too_many';
  if (status === 503) return 'unavailable';
  return 'failed';
}

export const unlinkConsequences = (tracked: number, keyUnavailable = false, provider = 'the provider'): { lead: string; rest: string }[] => [
  keyUnavailable
    ? {
        lead: 'Access may not be revoked at the provider.',
        rest: ` Polycarpic can’t use the sign-in until the key is back; to end its access now, remove Polycarpic in the ${provider} account’s own settings.`,
      }
    : {
        lead: 'Access is revoked at the provider.',
        rest: ' Polycarpic asks the provider to cancel the access it was given, the same as removing an app at your bank, and deletes its copy of the connection’s sign-in.',
      },
  { lead: 'What was imported stays in the books.', rest: ' Posted entries keep their Journal IDs, and drafts stay in For review for you to post or leave.' },
  {
    lead: 'Future imports stop.',
    rest: ` Its ${plural(tracked, 'tracked account', 'tracked accounts')} stay in Custodial Accounts with no connection; to import into them again, make a new connection.`,
  },
];

/** The server's group keys, as the dialog's eyebrow labels, in the design's order (bank, file, test). An unknown key keeps its own text, last but one. */
const GROUPS: Record<string, string> = { bank: 'Banks, cards and brokerages', file: 'Files', test: 'Test data' };
export const groupLabel = (g: string | undefined): string => (g === undefined ? '' : (GROUPS[g] ?? g));
export const groupOrder = (g: string | undefined): number => (g === 'bank' ? 0 : g === 'file' ? 1 : g === 'test' ? 3 : 2);
export const markOf = (g: string | undefined): 'landmark' | 'file' | 'flask-conical' => (g === 'test' ? 'flask-conical' : g === 'file' ? 'file' : 'landmark');

/** The entity has no custodial account (POLY-192; DESIGN connections `#connect-map-none`, `#no-custodial`, `#no-custodial-viewer`). */
export const noCustodialTitle = (entity: string): string => `${entity} has no custodial account yet`;
export const NO_CUSTODIAL_MAP_1 = 'A custodial account is where an account’s transactions import, so for now each account is Not tracked and nothing imports. The connection is kept either way.';
export const NO_CUSTODIAL_MAP_2_LEAD = 'Add accounts in ';
export const NO_CUSTODIAL_MAP_2_TAIL = ', then choose them with Change accounts… on this connection’s card.';
export const noCustodialCardLead = (entity: string, provider: string): string => `${entity} has no custodial account yet, so nothing from ${provider} can be tracked.`;
export const NO_CUSTODIAL_CARD_ACT = ' Add accounts in ';
export const NO_CUSTODIAL_CARD_ACT_TAIL = ', then choose them here with Change accounts…';
export const NO_CUSTODIAL_CARD_VIEWER_LEAD = ' An owner or manager adds accounts in ';
export const NO_CUSTODIAL_LINK = 'Custodial Accounts';
