// Header search, the browser half (POLY-225 ruling §4, §5; DESIGN § Search). Pure: what the dialog shows for an answer, and where a row opens.
// The query text lives only in the dialog's memory and the request body: nothing here builds a URL, a title or a stored value from it (SC4).
import { TYPE_LABEL } from '../dashboard/compose';
import { formatMoney } from '../format/money';
import { plainName } from '../shell/entity-switcher';
import { longDate } from '../transactions/format';
import { cents, money as plainMoney, signed as signedCents } from '../transactions/money';

export type SearchGroup = 'accounts' | 'posted' | 'unposted';

export type AccountHit = {
  entityId: string;
  accountId: string;
  number: string;
  name: string;
  inactive: boolean;
  custodial: { accountType: string; last4: string | null; institution: string | null } | null;
  path: string;
};
export type PostedHit = {
  entityId: string;
  /** 'bank': `id` is the raw transaction; 'hand': `id` is the entry (test-seam.md §2). */
  kind: 'bank' | 'hand';
  id: string;
  entryId: string;
  postedDate: string;
  journalNumber: string;
  label: string | null;
  categories: string[];
  memoMatch: string | null;
  amount: string;
  currency: string;
  bankAccount: string | null;
  /** A hand row's linked-leg amount, signed, when the entry has exactly one bank or card leg (as Posted's manualView); else null. */
  signedAmount: string | null;
};
export type UnpostedHit = {
  entityId: string;
  rawTransactionId: string;
  postedDate: string;
  payee: string | null;
  bankCategory: string | null;
  amount: string;
  currency: string;
  bankAccount: string | null;
};
/** A Journal ID's entry: a posted row; `live: false` for a reversal or a replaced entry, which opens on the General Ledger. */
export type JournalHit = PostedHit & { live: boolean };

export type SearchAnswer = {
  entities: { id: string; name: string }[];
  accounts: AccountHit[];
  posted: PostedHit[];
  unposted: UnpostedHit[];
  /** A Journal ID query: one row per searched entity holding that number, by entity name then id; [] when none (architect-225). */
  journalEntry: JournalHit[];
  totals: { accounts: number; posted: number; unposted: number };
};

/** The query as the server reads it (ruling §4): trimmed, NFKC. */
export const normalise = (text: string): string => text.normalize('NFKC').trim();

/** Two to 100 characters after trim and NFKC: anything else sends nothing. */
export const sendable = (text: string): boolean => {
  const n = normalise(text).length;
  return n >= 2 && n <= 100;
};

/** SC8's split: runs of letters and digits, at most 8, each cut to 32 and lower-cased. Used here only to mark matched text. */
export function tokens(text: string): string[] {
  return normalise(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8)
    .map((t) => t.slice(0, 32).toLowerCase());
}

const JOURNAL_ID = /^je-?0*([0-9]{1,18})$/i;
/** The number of a query that is a Journal ID ("JE-000212", "je-212"), else null. */
export const journalQuery = (text: string): string | null => JOURNAL_ID.exec(normalise(text))?.[1] ?? null;

/** "JE-000212". */
export const journalId = (n: string): string => `JE-${String(n).padStart(6, '0')}`;

export type Piece = { text: string; mark: boolean };
/** The text with each word that starts with a token marked on that prefix (the longest token that fits). */
export function marked(text: string, toks: readonly string[]): Piece[] {
  if (toks.length === 0) return [{ text, mark: false }];
  const out: Piece[] = [];
  let at = 0;
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const word = m[0].toLowerCase();
    const hit = toks.filter((t) => word.startsWith(t)).reduce((a, t) => (t.length > a ? t.length : a), 0);
    if (!hit) continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index), mark: false });
    out.push({ text: text.slice(m.index, m.index + hit), mark: true });
    at = m.index + hit;
  }
  if (at < text.length) out.push({ text: text.slice(at), mark: false });
  return out;
}

const q = (entity: string, extra: Record<string, string>) => new URLSearchParams({ entity, ...extra }).toString();

/** Where a row opens. Every link names its entity, so opening a row in another entity switches to it as the selector would. */
export const accountHref = (a: AccountHit): string => `/general-ledger/accounts/${encodeURIComponent(a.accountId)}?${q(a.entityId, {})}`;
export const postedHref = (p: PostedHit): string =>
  `/transactions?${q(p.entityId, p.kind === 'bank' ? { posted: p.id } : { entry: p.id })}`;
export const unpostedHref = (u: UnpostedHit): string => `/transactions?${q(u.entityId, { review: u.rawTransactionId })}`;
export const journalHref = (j: JournalHit): string =>
  j.live ? postedHref(j) : `/general-ledger?${q(j.entityId, {})}#je-${j.journalNumber.padStart(6, '0')}`;

/** An account's second line after its number: the custodial type, mask and institution, or its path. */
export function accountSub(a: AccountHit): { kind: 'custodial'; type: string; last4: string | null; institution: string | null } | { kind: 'path'; path: string } {
  return a.custodial ? { kind: 'custodial', type: (TYPE_LABEL as Record<string, string>)[a.custodial.accountType] ?? a.custodial.accountType, last4: a.custodial.last4, institution: a.custodial.institution } : { kind: 'path', path: a.path };
}

/** A posted row's category text: the last segment of one category, "Split" for more, "Transfer" for none (as Recent activity). */
export function categoryText(categories: readonly string[]): string {
  if (categories.length === 0) return 'Transfer';
  if (categories.length > 1) return 'Split';
  return categories[0]!.split(' › ').at(-1)!;
}

/** A posted row's title: the payee, or the description when there is none (the server's `label`). */
export const postedTitle = (p: PostedHit): string => p.label ?? 'Entry by hand';

export const money = (amount: string): string => formatMoney(amount);
export const tone = (amount: string): 'positive' | 'negative' => (amount.startsWith('-') ? 'negative' : 'positive');
export const signed = (amount: string): string => (amount.startsWith('-') ? formatMoney(amount) : `+${formatMoney(amount)}`);
/** A posted row's amount as the Posted tab shows it: signed and coloured for a bank row or a hand entry with one linked leg; else the debit total in plain ink. */
export function postedAmount(p: PostedHit): { text: string; tone: 'positive' | 'negative' | 'neutral' } {
  const linked = p.kind === 'bank' ? p.amount : p.signedAmount;
  if (linked === null) return { text: plainMoney(cents(p.amount)), tone: 'neutral' };
  const c = cents(linked);
  return { text: signedCents(c), tone: c > 0n ? 'positive' : 'negative' };
}
export const dateText = (date: string): string => longDate(date);

/** "Searching Mosko (Person), Mosko household and Family Trust". */
export function scopeLine(entities: readonly { name: string }[]): string {
  const names = entities.map((e) => e.name);
  if (names.length === 0) return '';
  // One name is running text: the own-Person mark only tells two apart in a list (entity-switcher.ts plainName).
  if (names.length === 1) return `Searching ${plainName(names[0]!)}`;
  return `Searching ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

const KIND: Record<SearchGroup, string> = { accounts: 'accounts', posted: 'posted entries', unposted: 'transactions not posted yet' };
/** The Show row's words for a group with more than it shows: "Show all <n> <kind>" up to 50, "Show more <kind>" past it (DESIGN § Search). */
export const showLabel = (group: SearchGroup, total: number): string => (total <= 50 ? `Show all ${total} ${KIND[group]}` : `Show more ${KIND[group]}`);

/** The line under a group shown up to 50 when more match. */
export function capLine(group: SearchGroup, shown: number, total: number): string | null {
  if (total <= shown) return null;
  if (group === 'accounts') return `Showing the first ${shown} of ${total}. Add a word to narrow it.`;
  if (group === 'posted') return `Showing the newest ${shown} of ${total}. Add a word, or search by Journal ID, to narrow it.`;
  return `Showing the newest ${shown} of ${total}. Add a word to narrow it.`;
}

export const GROUP_HEAD: Record<SearchGroup, string> = { accounts: 'Accounts', posted: 'Posted entries', unposted: 'Not posted yet' };

/** A query with no token left (only punctuation) answers with no entities: the dialog shows the nothing-typed hint (ruling §6). */
export const noTokens = (a: SearchAnswer): boolean => a.entities.length === 0 && noMatch(a);

/** Every group empty and no Journal ID entry. */
export const noMatch = (a: SearchAnswer): boolean => a.journalEntry.length === 0 && a.accounts.length === 0 && a.posted.length === 0 && a.unposted.length === 0;

type Named = { id: string; name: string };
/** The searched entities by the shell's own labels and order ("Mosko (Person)" first, as the selector lists them), so the foot reads the
 *  same before and after an answer. An entity the shell does not list keeps the answer's name, after the rest. */
export function labelled(answered: readonly Named[], seats: readonly Named[]): Named[] {
  const at = (id: string) => {
    const i = seats.findIndex((s) => s.id === id);
    return i < 0 ? seats.length : i;
  };
  return answered.map((e) => ({ id: e.id, name: seats.find((s) => s.id === e.id)?.name ?? e.name })).sort((x, y) => at(x.id) - at(y.id));
}

/** The entity's name for a row, or null for a person with one seat. */
export function entityName(entities: readonly Named[], entityId: string): string | null {
  if (entities.length <= 1) return null;
  return entities.find((e) => e.id === entityId)?.name ?? null;
}

/** A failure the person sees (#error), or null for a request that was given up because the query changed (never an error). */
export function failureOf(e: unknown): 'error' | null {
  return e instanceof DOMException && e.name === 'AbortError' ? null : 'error';
}

/** The platform's shortcut: ⌘K on Apple platforms, Ctrl K elsewhere. */
export const isApple = (platform: string): boolean => /mac|iphone|ipad|ipod/i.test(platform);
export const shortcutHit = (e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }, apple: boolean): boolean =>
  (e.key === 'k' || e.key === 'K') && !e.altKey && !e.shiftKey && (apple ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
