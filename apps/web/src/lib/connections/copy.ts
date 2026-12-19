// The Connections page's words and their small decisions, from DESIGN flow 5.19 and styled-screens/connections.html. Pure, so each sentence is
// pinned by a unit test. A date is read in the viewer's own zone; `now` is a parameter so a test fixes the day.
import type { Batch, Connection, MappedAccount } from './types';

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "today", "yesterday" (the viewer's local day before), or "Nov 2" (with the year when it is not this one). POLY-221 C4. */
export function dayOf(iso: string, now: Date): string {
  const d = new Date(iso);
  if (sameDay(d, now)) return 'today';
  const before = new Date(now);
  before.setDate(now.getDate() - 1);
  if (sameDay(d, before)) return 'yesterday';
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

/** A connection's health as the card shows it: `stale` is not shown while the entity's schedule is Off (POLY-204 D9), since nothing is due. */
export const shownHealth = (linkHealth: string, off: boolean): string => (off && linkHealth === 'stale' ? 'ok' : linkHealth);

/** POLY-204: Syncing is an open Sync now request (`syncRequestedAt`), not a batch flag. */
export function badgeOf(c: Pick<Connection, 'state' | 'linkHealth' | 'syncRequestedAt' | 'lastBatch'>, off = false): Badge {
  if (c.state === 'unlinked') return { label: 'Unlinked', tone: 'outline' };
  if (c.state === 'unlinking') return { label: 'Unlinking', tone: 'muted' };
  if (shownHealth(c.linkHealth, off) !== 'ok') return { label: 'Needs attention', tone: 'caution' };
  if (c.syncRequestedAt) return { label: 'Syncing', tone: 'muted' };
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

/** "Syncing now, started 9:52 AM. …"; the one who can press Sync now also reads that the page may be left. */
export const syncingLine = (startedAt: string, canLeave: boolean): string =>
  `Syncing now, started ${timeOf(startedAt)}. New transactions land in For review.${canLeave ? ' You can leave this page.' : ''}`;
export const unlinkingLine = (name: string): string => `Revoking access at ${name}. Imports have stopped. This usually takes under a minute; you can leave this page.`;
/** Still unlinking after the page stops re-reading. Whoever is not offered Retry unlink reads who can retry it (`entity` given). */
export const unlinkingSlowLine = (name: string, entity: string | null = null): string =>
  `Still revoking access at ${name}. Imports have stopped; the revoke isn’t confirmed yet.${entity ? ` If it stays like this, an owner of ${entity} can retry it.` : ''}`;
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

/** POLY-221 C2: a failed card's clock line, from `lastSyncedAt` (the newest finished sync), or the never-finished sentence. */
export const lastGoodLine = (lastSyncedAt: string | null, now: Date): string =>
  lastSyncedAt ? `Last successful sync ${dayOf(lastSyncedAt, now)}, ${timeOf(lastSyncedAt)}.` : 'No sync has finished yet, so nothing has been imported from this connection.';
/** POLY-221 C3: why Sync now is dimmed on a card with accounts and none tracked; the pointer is Change accounts… when the card has it. */
export const untrackedLine = (canChange: boolean, entity: string): string =>
  `Nothing to sync: none of these accounts is tracked (set to import). ${canChange ? 'Choose the ones to import with Change accounts…' : `An owner or manager of ${entity} chooses the ones to import.`}`;

export const NOT_SYNCED ='Not synced yet. The first import runs on its own; new transactions arrive in For review.';
/** Who presses Sync now, in the Off wording: "you" for a manager or owner, else "an owner or manager". */
const presser = (manager: boolean): string => (manager ? 'you press' : 'an owner or manager presses');
export const notSyncedOff = (manager: boolean): string => `Not synced yet. The first import runs on its own; after it, this connection imports only when ${presser(manager)} Sync now.`;
export const nextImportOff = (manager: boolean): string => `Next import: when ${presser(manager)} Sync now.`;
/** The Off card's "Next import" line: only on a linked card whose link is healthy, so it never promises a press that has no button (lead, POLY-204). */
export const showsNextImport = (c: Pick<Connection, 'state' | 'linkHealth'>, off: boolean): boolean => off && c.state === 'linked' && c.linkHealth === 'ok';
/** POLY-196: the six reason groups over the 15 recordable failure codes (DESIGN Connections, "A failed sync"). */
export type FailureGroup = 'refused' | 'read' | 'size' | 'slow' | 'busy' | 'ours';
export const FAILURE_GROUP: Readonly<Record<string, FailureGroup>> = {
  row_shape: 'refused', row_field: 'refused', row_range: 'refused', row_account: 'refused', row_duplicate: 'refused',
  parse_failed: 'read', answer_invalid: 'read',
  input_too_large: 'size', answer_too_large: 'size', too_many_rows: 'size',
  parser_timeout: 'slow', run_timeout: 'slow',
  parser_unavailable: 'busy',
  parser_crashed: 'ours', internal: 'ours',
};
const groupOf = (code: string | null | undefined): FailureGroup | null => (code != null && Object.hasOwn(FAILURE_GROUP, code) ? FAILURE_GROUP[code]! : null);

/** A failed sync's reason sentence; empty for no recorded reason (`unrecorded`, null) and for any code outside the 15. Never the code. */
export function failureReason(code: string | null | undefined, rows: number | null | undefined): string {
  switch (groupOf(code)) {
    case 'refused':
      if (rows === 1) return '1 transaction from one of this connection’s accounts didn’t pass Polycarpic’s checks.';
      return `${rows == null ? 'Transactions' : `${rows} transactions`} from one of this connection’s accounts didn’t pass Polycarpic’s checks.`;
    case 'read':
      return 'The data this connection sent wasn’t in a form Polycarpic can read.';
    case 'size':
      return 'This connection sent more data than Polycarpic takes in one import.';
    case 'slow':
      return 'The import took too long and was stopped.';
    case 'busy':
      return 'Polycarpic’s importer was busy or not running.';
    case 'ours':
      return 'Polycarpic hit a problem of its own while importing.';
    default:
      return '';
  }
}

/** The groups a retry can't fix (refused, can't be read, too large): a manager or owner is pointed at the server log. */
const RETRY_CANNOT_FIX: ReadonlySet<FailureGroup> = new Set<FailureGroup>(['refused', 'read', 'size']);
export const FAILED_SYNC_LOG = 'If it fails the same way again, your server administrator can find the details in the server log.';

export const failedSync = (
  startedAt: string,
  off: { manager: boolean } | null = null,
  failure: { failureCode?: string | null; failureRows?: number | null } = {},
  manager = false,
): { title: string; body: string } => {
  const reason = failureReason(failure.failureCode, failure.failureRows);
  const group = groupOf(failure.failureCode);
  const log = manager && group !== null && RETRY_CANNOT_FIX.has(group) ? ` ${FAILED_SYNC_LOG}` : '';
  return {
    title: `The sync at ${timeOf(startedAt)} didn’t finish`,
    body: `${reason === '' ? '' : `${reason} `}Nothing from that sync was imported, and what was already imported is unchanged. ${off ? `Scheduled imports are off, so it is tried again only when ${presser(off.manager)} Sync now.` : 'The next import tries again on its own.'}${log}`,
  };
};

/** POLY-204 Sync now's (i), three paragraphs. */
export const syncInfo = (provider: string): string[] => [
  `Sync now brings in what ${provider} has for this connection right now. A very recent transaction may not have reached ${provider} yet.`,
  `${provider} allows only so many syncs in a period. When they are used up, Sync now waits until they are free again, so ${provider} doesn’t shut the connection off.`,
  'It works whatever the import schedule is.',
];

/** "at 10:52 AM" today, "tomorrow at 6:00 AM", "Dec 21 at 6:00 AM" further out, in the viewer's zone. */
export function freeAtPhrase(iso: string, now: Date): string {
  const d = new Date(iso);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (sameDay(d, now) || d < now) return `at ${timeOf(iso)}`;
  if (sameDay(d, tomorrow)) return `tomorrow at ${timeOf(iso)}`;
  return `${dayOf(iso, now)} at ${timeOf(iso)}`;
}
/** One wording wherever `syncFreeAt` is set, the minimum gap after a batch or a spent allowance alike (DESIGN 4efda0e1e). */
export const allowanceLine = (provider: string, freeAt: string, now: Date): string =>
  `Sync now is available again ${freeAtPhrase(freeAt, now)}. ${provider} allows only so many syncs.`;

/** A refused press: one line above the actions (`provider_limit` is the allowance line instead). */
export function syncRefusal(status: number, code: string | null, provider: string): string {
  if (status === 429) return 'Wait a minute, then sync again.';
  if (status === 409 && code === 'link_unhealthy') return `${provider} can’t sync now. Reload the page to see why.`;
  if (status === 404) return 'You can’t sync this connection now. Reload the page to see it as it is now.';
  return `Couldn’t sync ${provider}. Nothing changed. Try again.`;
}

/** The result line of a sync pressed on this page, once its batch is done: the bold part, the rest, and whether For review is linked. */
export function syncResult(provider: string, b: Pick<Batch, 'finishedAt' | 'startedAt' | 'inserted' | 'duplicate'>): { strong: string; rest: string; review: boolean } {
  const at = timeOf(b.finishedAt ?? b.startedAt);
  if (b.inserted === 0)
    return { strong: `Synced ${provider} at ${at}: nothing new.`, rest: b.duplicate > 0 ? ` ${plural(b.duplicate, 'duplicate', 'duplicates')} skipped: transactions already imported.` : '', review: false };
  const dup = b.duplicate > 0 ? `, ${plural(b.duplicate, 'duplicate', 'duplicates')} skipped` : '';
  return { strong: `Synced ${provider} at ${at}: ${plural(b.inserted, 'new transaction', 'new transactions')}${dup}.`, rest: ` ${b.inserted} ${b.inserted === 1 ? 'is' : 'are'} waiting in For review.`, review: true };
}

/** POLY-204 Retry unlink: its (i), and the danger box when the retry fails for a reason the unlink confirmation has no words for. */
export const retryInfo = (provider: string, entity: string): string[] => [
  `An unlink normally finishes on its own within a minute or two. When it doesn’t, for example because the member who asked for it is no longer a manager of ${entity}, Retry unlink asks ${provider} again to revoke access.`,
  'Nothing else changes. It asks for Confirm it’s you if you haven’t checked in the last 5 minutes.',
];
export const retryError = (status: number, provider: string, entity: string): { title: string; body: string } =>
  status === 429 || status === 404 ? unlinkError(status, provider, entity) : { title: 'Couldn’t retry the unlink', body: `Nothing changed: ${provider} still shows Unlinking. Try again.` };

/** POLY-204 the import schedule's words (Settings and the Connections line). */
export const SCHEDULE_LABEL: Record<'6h' | '12h' | 'daily' | 'off', string> = { '6h': 'Every 6 hours', '12h': 'Every 12 hours', daily: 'Daily', off: 'Off' };
export const SCHEDULE_TITLE = 'Import schedule';
export const SCHEDULE_FIELD = 'Import new transactions';
export const SCHEDULE_HELP = 'For every connection of this entity. Saved on change.';
export const SCHEDULE_HELP_OFF = 'Off: no scheduled imports. Sync now and a new account’s first import still run. Saved on change.';
export const SCHEDULE_HELP_VIEWER = 'For every connection of this entity. An owner or manager changes it.';
export const scheduleSaveFailed = (label: string): string => `Couldn’t save. The schedule is still ${label}. Try again.`;
export const SCHEDULE_INFO_TAIL = 'Nothing more often than every 6 hours is offered, so each provider’s sync allowance keeps room for Sync now.';
/** The Connections line under the cards: the bold head, then the tail before the Settings link. */
export const scheduleLine = (label: string, entity: string, manager: boolean): { strong: string; rest: string } => ({
  strong: `Import schedule: ${label}`,
  rest: ` for every connection of ${entity}. ${manager ? 'Change it in ' : 'An owner or manager changes it in '}`,
});
export const SCHEDULE_LINK = 'Settings › Imports';
export const scheduleOffTitle = (entity: string): string => `Scheduled imports are off for ${entity}`;
export const scheduleOffBody = (manager: boolean): string =>
  `A connection imports only when ${presser(manager)} Sync now on it. A newly chosen account’s first import still runs on its own. ${manager ? 'Change it in ' : 'An owner or manager changes this in '}`;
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

export const PAGE_INTRO = (entity: string, off = false): string =>
  `A connection links ${entity} to a bank or other provider, so ${off ? 'its transactions can import' : 'transactions import on their own'}. They arrive in For review as drafts until a manager or owner posts them.`;
export const EMPTY_TITLE = 'No connections yet';
export const EMPTY_BODY = (entity: string): string => `Connect ${entity} to its bank, card or brokerage provider and transactions import on their own, into For review.`;
export const NO_PROVIDERS = 'No provider is set up on this server yet, so no connection can be made. The person who runs Polycarpic sets them up.';
export const EMPTY_VIEWER = (entity: string): string => `An owner or manager of ${entity} makes connections.`;

export const CONNECT_LEAD = (entity: string): string => `Choose where ${entity}’s transactions come from.`;
export const CONNECT_MFA = 'Connecting asks for multi-factor authentication (MFA) first, a quick check that it’s really you.';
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
export const noCustodialCardLead = (entity: string, provider: string): string => `${entity} has no custodial account yet, so nothing from ${provider} can be tracked.`;
export const NO_CUSTODIAL_CARD_ACT = ' Add accounts in ';
export const NO_CUSTODIAL_CARD_ACT_TAIL = ', then choose them here with Change accounts…';
export const NO_CUSTODIAL_CARD_VIEWER_LEAD = ' An owner or manager adds accounts in ';
export const NO_CUSTODIAL_LINK = 'Custodial Accounts';
