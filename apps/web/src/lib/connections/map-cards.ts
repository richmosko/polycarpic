// One card per provider account in New connection and Change accounts… (DESIGN 5.19, connections.html #map-attach … #change-create). Pure: the
// preselection, each card's Feed start, the created account's fields, the counts and the words; the dialogs and MapCard draw what this decides.
import { ACCOUNT_TYPE_OPTIONS, CREATE_COPY, validateCreate, type Values } from '../custodial/create';
import { longDate } from '../transactions/format';
import { journalId } from '../transactions/requests';
import { feedStartHelp, feedStartMin, feedStartProblem, NO_FEED_TARGET, type FeedTarget } from './feed-start';
import { maskOf } from './copy';
import type { MappedAccount, Target } from './types';

/** The select's value for Create new account; every other value is '' (Not tracked) or a custodial account id. */
export const CREATE = 'new';

/** The types a created account may take: the New custodial account dialog's, less the tax authority (it never comes from a bank feed). */
export const MAP_TYPE_OPTIONS = ACCOUNT_TYPE_OPTIONS.filter(([k]) => k !== 'tax_authority');
export const typeLabel = (k: string | null | undefined): string | null => MAP_TYPE_OPTIONS.find(([v]) => v === k)?.[1] ?? null;
/** A provider-sent type is untrusted: kept only when it is one of the offered keys, else the field starts on "Choose a type". */
export const sentType = (k: string | null | undefined): string => (typeLabel(k) ? k! : '');

/** A days-back date, from a YYYY-MM-DD today. */
export const daysBack = (today: string, days: number): string => new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/** The days a provider without a declared depth starts back (the lead's call, POLY-253 plan item 10). */
export const NO_DEPTH_DAYS = 30;

/**
 * The card a provider account starts on: the one custodial account with the same last four; else Create new account. Two or more with the same
 * last four, or the one match already fed (or already taken by an earlier card here), start on Not tracked, so nothing imports into an account
 * the user didn't choose.
 */
export function preselect(accounts: Pick<MappedAccount, 'id' | 'numberMask'>[], targets: Pick<Target, 'id' | 'mask' | 'feed'>[]): Record<string, string> {
  const taken = new Set<string>();
  const out: Record<string, string> = {};
  for (const a of accounts) {
    const same = a.numberMask === null ? [] : targets.filter((t) => t.mask === maskOf(a.numberMask));
    if (same.length === 0) out[a.id] = CREATE;
    else if (same.length > 1 || same[0]!.feed?.openStart || taken.has(same[0]!.id)) out[a.id] = '';
    else {
      out[a.id] = same[0]!.id;
      taken.add(same[0]!.id);
    }
  }
  return out;
}

/** What a custodial account holds, for its Feed start: entries by hand or an ended feed mean a date only. */
export const hasEntries = (f: FeedTarget | undefined): boolean => !!f && (f.latestHand !== null || f.lastEnd !== null);

export type FeedStart = {
  /** The Earliest available date checkbox may be used: the account holds nothing and the provider declares its depth. */
  earliestOffered: boolean;
  /** Its starting value. */
  earliest: boolean;
  /** The date the field shows to start. */
  date: string;
  /** The field's floor, for an account with entries. */
  min: string | null;
};

/** A card's Feed start to begin with (DESIGN 5.19 Feed start, per account). `feed` undefined for a created account. */
export function feedStartOf(feed: FeedTarget | undefined, historyDays: number | null, today: string): FeedStart {
  if (hasEntries(feed)) {
    const min = feedStartMin(feed!);
    return { earliestOffered: false, earliest: false, date: min && min <= today ? min : today, min };
  }
  if (historyDays === null) return { earliestOffered: false, earliest: false, date: daysBack(today, NO_DEPTH_DAYS), min: null };
  return { earliestOffered: true, earliest: true, date: daysBack(today, historyDays), min: null };
}

/** "24 months" for a depth in days; under two months it stays in days. */
export function depthWords(days: number): string {
  if (days < 60) return `${days} ${days === 1 ? 'day' : 'days'}`;
  return `${Math.round(days / 30.4375)} months`;
}

const KEPT = 'Bank transactions dated before the feed start are kept but not offered for posting.';

/** The Feed start's (i): a lead in bold and the rest, as paragraphs. */
export function feedStartInfo(o: { provider: string; name: string; feed: FeedTarget | undefined; historyDays: number | null; today: string }): { strong: string; rest: string; more: string } {
  const f = o.feed ?? NO_FEED_TARGET;
  if (f.lastFeed && f.lastEnd) return { strong: 'Only a date here.', rest: ` ${feedStartHelp(o.name, f)}`, more: '' };
  if (f.latestHand) {
    const jid = f.latestHand.journalNumber ? ` (${journalId(f.latestHand.journalNumber)})` : '';
    return { strong: 'Only a date here.', rest: ` ${o.name} has entries by hand up to ${longDate(f.latestHand.date)}${jid}, so its feed starts after them, not at the earliest available date.`, more: KEPT };
  }
  if (o.historyDays === null)
    return {
      strong: `${o.provider} doesn’t say how far back it goes,`,
      rest: ` so Earliest available date isn’t offered. The date starts ${NO_DEPTH_DAYS} days back; choose any day up to today.`,
      more: KEPT,
    };
  return {
    strong: 'Earliest available date',
    rest: ` is ${longDate(daysBack(o.today, o.historyDays))}: ${o.provider} shares ${depthWords(o.historyDays)} of history, so the feed brings in everything it has.`,
    more: `Uncheck it to choose a later day. ${KEPT}`,
  };
}

/** The created account's fields, filled from the feed. Institution: the name the provider sent for the account, else the provider's name. */
export function createValues(a: Pick<MappedAccount, 'name' | 'numberMask' | 'accountType' | 'institutionName'>, provider: string): Values {
  const inst = (a.institutionName ?? '').trim();
  return { name: a.name, institution: inst || provider, accountType: sentType(a.accountType), numberLast4: a.numberMask && /^[0-9A-Za-z]{4}$/.test(a.numberMask) ? a.numberMask : '' };
}

/** The folded box's line: "Savings · Persona 1 · named High-Yield Savings". */
export const createSummary = (v: Values): string => `${typeLabel(v.accountType) ?? ''} · ${v.institution.trim()} · named ${v.name.trim()}`;

/** A created account's fields fail the New custodial account dialog's own rules: the box stays open. */
export const createProblems = validateCreate;

/** The line under the provider account's name: the provider, and the type it sent. */
export const sourceLine = (provider: string, type: string | null | undefined): string => (typeLabel(type) ? `${provider} · ${typeLabel(type)}` : provider);

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The line above the footer: what Save will do. */
export function saveNote(added: number, feeds: number): { strong: string; rest: string } {
  const parts = [...(added > 0 ? [plural(added, 'new account', 'new accounts')] : []), ...(feeds > 0 ? [plural(feeds, 'feed', 'feeds')] : [])];
  return { strong: 'Nothing is added or linked until you press Save.', rest: parts.length ? ` Then: ${parts.join(', ')}.` : '' };
}

/** The footer count: "4 of 4 tracked · 2 new", or after a refused save "· 2 still to save". */
export const footerCount = (tracked: number, total: number, added: number, toSave: number | null): string =>
  `${tracked} of ${total} tracked${toSave !== null ? ` · ${toSave} still to save` : added > 0 ? ` · ${added} new` : ''}`;

/** Confirm it's you names the whole save. */
export function saveCheckAction(added: number, feeds: number): string {
  if (added > 0 && feeds > 0) return `Adding ${plural(added, 'custodial account', 'custodial accounts')} and starting ${plural(feeds, 'feed', 'feeds')}`;
  if (feeds > 0) return `Starting ${plural(feeds, 'feed', 'feeds')}`;
  return 'Saving these changes';
}

export const MAP_MFA = 'Starting a feed asks for MFA if you haven’t confirmed it’s you in the last 5 minutes.';

export const typeHint = (name: string): string => `Choose an account type for ${name} to save.`;
export const fixHint = (name: string): string => `Fix the new account ${name} to save.`;

export const partialBox = (saved: number, total: number): { title: string; body: string } => ({
  title: `${saved} of ${total} saved`,
  body: `The other ${total - saved} say${total - saved === 1 ? 's' : ''} why on ${total - saved === 1 ? 'its row' : 'their rows'}. Fix ${total - saved === 1 ? 'it' : 'them'}, then press Save again; what was saved stays saved.`,
});

export const connectedToast = (provider: string, tracked: number, added: number): string =>
  `${provider} connected: ${plural(tracked, 'account', 'accounts')} tracked${added > 0 ? `, ${added} added to Custodial Accounts` : ''}.`;

export const savedLine = (added: boolean, start: string | null): string => `${added ? 'Added and linked' : 'Linked'}.${start ? ` Feed start ${longDate(start)}.` : ''}`;
/** POLY-221 C1 (`already_linked`): a Save again on an account the first, lost answer had already added and linked. A saved outcome, not a refusal. */
export const alreadyNote = (name: string, start: string | null): { strong: string; rest: string; act: string } => ({
  strong: `${name} was already added and linked.`,
  rest: ` An earlier Save went through, so nothing was added twice and nothing changed.${start ? ` Its feed start stays ${longDate(start)}.` : ''}`,
  act: ' To change it, use Move feed start… on its card in ',
});
/** The top box when every row is saved and at least one was already saved: the window stays open so its note is read. */
export const allSavedBox = (n: number, already: number): { title: string; body: string } => ({
  title: `All ${n} saved`,
  body: already === 1 ? 'One account was already saved, so it stays as it was; its row says what that means.' : `${already} accounts were already saved, so they stay as they were; their rows say what that means.`,
});
export const allSavedCount = (tracked: number, total: number): string => `${tracked} of ${total} tracked · all saved`;
export const arrivingLine = (from: string): string => `History is still arriving from ${longDate(from)}.`;
export const arrivingInfo = (provider: string, from: string): string =>
  `The first import from ${provider} is bringing in everything from ${longDate(from)}. It lands in For review as it comes; you can close this.`;

export type Refusal =
  | { kind: 'hand_entry_after'; name: string; date: string }
  | { kind: 'feed_open'; name: string }
  | { kind: 'create_failed'; name: string }
  | { kind: 'create_refused'; entity: string }
  | { kind: 'failed'; name: string }
  | { kind: 'untrack_failed'; name: string }
  | { kind: 'too_many'; name: string };

/** A refused card's note (DESIGN 5.19 A refused row), in POLY-220's words. */
export function refusalWords(r: Refusal): { strong: string; rest: string } {
  switch (r.kind) {
    case 'hand_entry_after':
      return { strong: `${r.name} was not linked.`, rest: ` An entry by hand dated ${longDate(r.date)} was posted on it after this opened, so its feed must start after that. Choose a later feed start, then save again.` };
    case 'feed_open':
      return { strong: `${r.name} was not linked.`, rest: ' It took a feed from another connection after this opened, and an account takes one feed at a time. Choose another account, or Create new account.' };
    case 'create_failed':
      // POLY-221 design.md C1 (1bfc5ec20): create and link are one request, so a failed or lost answer cannot say whether the account was added.
      return { strong: `${r.name} may not have been added.`, rest: ' The server didn’t confirm the save, so it may or may not have gone through. Press Save again: if it was added, it is kept as it is and not added twice.' };
    case 'create_refused':
      return { strong: `${CREATE_COPY.notFoundTitle(r.entity)}.`, rest: ` ${CREATE_COPY.notFound}` };
    case 'failed':
      return { strong: `${r.name} was not linked.`, rest: ' The server didn’t save it. Try again.' };
    case 'too_many':
      return { strong: `${r.name} wasn’t saved: too many changes in one minute.`, rest: ' Wait a minute, then press Save again.' };
    case 'untrack_failed':
      return { strong: `${r.name} wasn’t saved as Not tracked.`, rest: ' Try again.' };
  }
}

export const NO_CUSTODIAL_NOTE = { title: (entity: string) => `${entity} has no custodial account yet`, body: 'Each account starts on Create new account. Choose Not tracked for any you don’t want to import.' };

export const CHOICES_INFO = {
  label: 'About these choices',
  body: [
    'A tracked account’s transactions import into the custodial account you choose, from its feed start (the bank feed’s start date) on. Before that day its entries are kept by hand.',
    'Create new account adds a custodial account filled from the feed when you save. Not tracked means nothing is imported from it; you can change this later.',
  ],
} as const;

/** The account type's (i): the New custodial account dialog's help less its tax authority clause (that type is never offered here), then what the provider sent. */
export const typeInfo = (provider: string, sent: boolean): [string, string] => [
  'Sets where it sits in the General Ledger. A credit card is money owed.',
  sent ? `${provider} sent this type; change it if it’s wrong.` : `${provider} didn’t send a type, so choose one; it is never guessed.`,
];

/** One card's state in a dialog. */
export type CardState = {
  choice: string;
  create: Values;
  /** The created account's box is open (Edit) rather than folded to its line. */
  open: boolean;
  earliest: boolean;
  date: string;
  /** An account this window added for the card; linked on the next Save, never added again. */
  createdId?: string;
  /** The long-digit warning was shown for these fields (R-41, warn then Save again). */
  warned?: ('name' | 'institution')[];
};

/** A card's Feed start for its current choice: reset whenever the choice changes. */
export function startFor(choice: string, targets: Pick<Target, 'id' | 'feed'>[], historyDays: number | null, today: string): Pick<CardState, 'earliest' | 'date'> {
  const f = choice === CREATE ? feedStartOf(undefined, historyDays, today) : feedStartOf(targets.find((t) => t.id === choice)?.feed, historyDays, today);
  return { earliest: f.earliest, date: f.date };
}

/** The feed start a card sends. */
export const sentStart = (c: Pick<CardState, 'earliest' | 'date'>, historyDays: number | null, today: string): string => (c.earliest && historyDays !== null ? daysBack(today, historyDays) : c.date);

/** The cards a dialog opens on. `initial` is the saved choice (Change accounts…); a card with none, or tracked with no custodial account yet, is preselected. */
export function initCards(
  accounts: MappedAccount[],
  targets: Target[],
  historyDays: number | null,
  today: string,
  provider: string,
  initial: (a: MappedAccount) => string | null = () => null,
): Record<string, CardState> {
  const pre = preselect(
    accounts.filter((a) => initial(a) === null),
    targets,
  );
  return Object.fromEntries(
    accounts.map((a) => {
      const choice = initial(a) ?? pre[a.id] ?? '';
      const create = createValues(a, provider);
      return [a.id, { choice, create, open: validateCreate(create) !== null, ...startFor(choice, targets, historyDays, today) }];
    }),
  );
}

/** The floor a refused `hand_entry_after` day sets on a target's feed facts. */
export function floorOf(feed: FeedTarget | undefined, refusedDay: string | null): FeedTarget {
  const f = feed ?? NO_FEED_TARGET;
  return refusedDay && (!f.latestHand || refusedDay > f.latestHand.date) ? { ...f, latestHand: { date: refusedDay, journalNumber: f.latestHand?.journalNumber ?? '' } } : f;
}

/** A card's Feed start error, or null. `tried`: Save was pressed, so an empty date is an error from now on. */
export function startProblem(o: { card: CardState; feed: FeedTarget | undefined; name: string; historyDays: number | null; today: string; refusedDay: string | null; tried: boolean }): string | null {
  const offered = feedStartOf(o.card.choice === CREATE ? undefined : o.feed, o.historyDays, o.today).earliestOffered;
  if (o.card.earliest && offered) return null;
  if (o.card.date === '' && !o.tried) return null;
  if (o.refusedDay && o.card.date !== '' && o.card.date <= o.refusedDay) return `Choose a date after ${longDate(o.refusedDay)}.`;
  return feedStartProblem(o.name || 'this account', floorOf(o.feed, o.refusedDay), o.card.date, o.today);
}

/** What one card asks of Save. */
export type CardNeed = { id: string; adds: boolean; opens: boolean; name: string; feed: FeedTarget | undefined };

/** The card's need for its current choice; `stays` is the custodial account it already feeds, so nothing opens. `own` is the provider account's
 * name, which a Not tracked card's words use: it has no custodial account to name. */
export function needOf(id: string, card: CardState, targets: Target[], stays: boolean, own: string): CardNeed {
  if (card.choice === CREATE) return { id, adds: !card.createdId, opens: true, name: card.create.name.trim(), feed: undefined };
  const t = targets.find((x) => x.id === card.choice);
  return { id, adds: false, opens: !!t && !t.feed?.openStart && !stays, name: t?.name ?? own, feed: t?.feed };
}

/** The footer hint for the first card Save can't send, or ''. */
export function blockOf(needs: CardNeed[], cards: Record<string, CardState>, o: { historyDays: number | null; today: string; refusedDays: Record<string, string> }): string {
  for (const n of needs) {
    const c = cards[n.id]!;
    if (n.adds) {
      const p = validateCreate(c.create);
      if (p?.accountType && Object.keys(p).length === 1) return typeHint(c.create.name.trim() || 'the new account');
      if (p) return fixHint(c.create.name.trim() || 'account');
    }
    if (n.opens) {
      const e = startProblem({ card: c, feed: n.feed, name: n.name, historyDays: o.historyDays, today: o.today, refusedDay: o.refusedDays[n.id] ?? null, tried: true });
      if (e) return c.date === '' ? `Choose a feed start for ${n.name} to save.` : `Fix the feed start for ${n.name} to save.`;
    }
  }
  return '';
}
