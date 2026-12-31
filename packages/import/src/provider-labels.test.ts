// POLY-253d (seams § 1): the account type and institution a provider sends are untrusted text. providerAccountLabels keeps a type only when it is one of the five
// custodial types a feed may carry, never guessed from a near spelling, and cleans an institution to what the New custodial account form accepts (custodialText,
// apps/web/src/lib/api/schemas.ts): no hidden character, trimmed, at most 80 code points, empty is null. Also: every persona declares 730 days, `fake` none, and the
// persona accounts send their type. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import type { ProviderAccountInfo } from './adapter.ts';
import { discoveredAccounts, LINKABLE_PROVIDERS, PERSONAS, providerHistoryDays } from './adapters.ts';
import { providerAccountLabels } from './link.ts';

// custodialText's refused characters, one point from each range and both ends (schemas.ts line 99).
const REFUSED = [0x00, 0x09, 0x1f, 0x7f, 0x85, 0x9f, 0xad, 0x061c, 0x180e, 0x200b, 0x200e, 0x200f, 0x202a, 0x202e, 0x2060, 0x2066, 0x2069, 0xfeff,
  0x034f, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x180b, 0x180f, 0x2061, 0x2064, 0x206a, 0x206f, 0x2800, 0x3164, 0xfe00, 0xfe0e, 0xffa0, 0xfff9, 0xfffb, 0x1bca0, 0x1bca3, 0x1d173, 0x1d17a, 0xe0000, 0xe007f, 0xe0100, 0xe01ef].map((n) => String.fromCodePoint(n));
const CUSTODIAL_TEXT = /^[^\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180d\u180e\u180f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff9-\ufffb\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]*$/u; // custodialText's class, as schemas.ts writes it (POLY-313)
const info = (extra: Record<string, unknown>): ProviderAccountInfo => ({ ref: 'r', name: 'n', numberMask: '1234', ...extra }) as ProviderAccountInfo;
const TYPES = ['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card'] as const;

describe('providerAccountLabels: the account type', () => {
  it('keeps each of the five types  [red if: a valid type is dropped]', () => {
    for (const t of TYPES) expect(providerAccountLabels(info({ accountType: t })).accountType, t).toBe(t);
  });
  it('anything else is null, never guessed: tax_authority, a capitalised or spaced spelling, a near word, a non-string  [red if: the type is passed through or mapped by likeness]', () => {
    for (const bad of ['tax_authority', 'Checking', ' savings', 'savings ', 'credit card', 'card', 'investment', '', 'checking\u202e', 42, null, {}, ['checking']])
      expect(providerAccountLabels(info({ accountType: bad })).accountType, JSON.stringify(bad)).toBeNull();
    expect(providerAccountLabels(info({})).accountType).toBeNull();
  });
});

describe('providerAccountLabels: the institution name', () => {
  it('removes every character the New custodial account form refuses, so the stored value always passes it  [red if: one hidden character survives]', () => {
    for (const c of REFUSED) {
      const out = providerAccountLabels(info({ institutionName: `Bank${c}Y` })).institutionName;
      expect(out, `U+${c.codePointAt(0)!.toString(16)}`).toBe('BankY');
      expect(CUSTODIAL_TEXT.test(out!)).toBe(true);
    }
  });
  // POLY-313: the emoji mark is dropped where the custodial create body refuses it, and kept where that body keeps it.
  it.each([
    ['after a letter', 'Bank\ufe0f', 'Bank'], ['at the start', '\ufe0fBank', 'Bank'], ['after an emoji that draws as one', '\u{1f3e6}\ufe0f Bank', '\u{1f3e6} Bank'],
    ['doubled', '\u2708\ufe0f\ufe0f Air', '\u2708\ufe0f Air'], ['a run of marks', `A${'\ufe0f'.repeat(7)}B`, 'AB'], ['after a digit with no keycap', 'Bank 1\ufe0f', 'Bank 1'],
    ['a keycap cut at 80', `${'x'.repeat(78)}1\ufe0f\u20e3`, `${'x'.repeat(78)}1`],
  ])('the mark %s is dropped  [red if: a provider institution is stored that the create body refuses]', (_, sent, kept) => {
    expect(providerAccountLabels(info({ institutionName: sent })).institutionName).toBe(kept);
  });
  it.each(['\u2708\ufe0f Air Bank', 'Bank \u2764\ufe0f', '1\ufe0f\u20e3 Bank'])('the mark is kept where it changes what is drawn: %j  [red if: every mark is dropped]', (sent) => {
    expect(providerAccountLabels(info({ institutionName: sent })).institutionName).toBe(sent);
  });
  it('trims, normalises to NFC and cuts to 80 code points without splitting a pair  [red if: an institution longer than the form allows is stored]', () => {
    expect(providerAccountLabels(info({ institutionName: '  Cafe\u0301 Bank  ' })).institutionName).toBe('Caf\xe9 Bank');
    const long = providerAccountLabels(info({ institutionName: '𝔅'.repeat(100) })).institutionName!;
    expect([...long].length).toBe(80);
    expect(long).toBe('𝔅'.repeat(80));
  });
  it('empty, blank, only hidden characters, or not a string is null  [red if: an empty institution is stored as text]', () => {
    for (const bad of ['', '   ', '\u200b\u202e', 7, null, {}]) expect(providerAccountLabels(info({ institutionName: bad })).institutionName, JSON.stringify(bad)).toBeNull();
    expect(providerAccountLabels(info({})).institutionName).toBeNull();
  });
  it('a formula or markup prefix is kept as text (escaping is the export’s and the page’s job)', () => {
    expect(providerAccountLabels(info({ institutionName: '=HYPERLINK("x")' })).institutionName).toBe('=HYPERLINK("x")');
  });
});

describe('the sample providers (seams § 1)', () => {
  it('every persona declares 730 days; fake declares none; an unknown id is null  [red if: a depth is missing or invented]', () => {
    for (const id of Object.keys(PERSONAS)) expect(providerHistoryDays(id), id).toBe(730);
    expect(providerHistoryDays('fake')).toBeNull();
    expect(providerHistoryDays('fake-persona-999')).toBeNull();
    for (const p of LINKABLE_PROVIDERS) expect(p.historyDays, p.id).toBe(providerHistoryDays(p.id));
  });
  it('persona accounts send their type from the profile (card is credit_card) and no institution; fake sends neither  [red if: a sample provider sends no type]', () => {
    const KIND: Record<string, string> = { checking: 'checking', savings: 'savings', card: 'credit_card', brokerage: 'brokerage' };
    for (const [id, profile] of Object.entries(PERSONAS)) {
      const got = discoveredAccounts(id as keyof typeof PERSONAS);
      expect(got.map((a) => a.accountType), id).toEqual(profile.accounts.map((a) => KIND[a.kind]));
      for (const a of got) expect(a.institutionName, id).toBeUndefined();
    }
    for (const a of discoveredAccounts('fake')) {
      expect(a.accountType).toBeUndefined();
      expect(a.institutionName).toBeUndefined();
    }
  });
});
