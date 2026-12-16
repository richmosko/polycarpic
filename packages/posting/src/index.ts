// The posting package (ARCH §3.2a; POLY-191). Server only: a browser loads `@poly/posting/checks` and nothing else (D56). Every function runs
// on a transaction the caller got from withSession; this package opens no connection and sets nothing.
export const name = '@poly/posting';

export * from './checks.ts';
export { reviewList, memberNames } from './list.ts';
export { PostingRefused, refusalOf, type RefusalCode } from './refusals.ts';
export { suggest, suggestAccount, type CategoryMap, type Rule, type Suggestion } from './rules.ts';
export { bankCategories, setBankCategory, BankCategoryBadAccount, BankCategoryRefused, BankCategoryStale, type BankCategoryItem, type BankCategoryList, type SetBankCategoryInput } from './bank-categories.ts';
export { postSelected, BUDGET_MS, type RowResult, type RowStatus, type Run, type SelectedOptions } from './selected.ts';
export { cleanBankText, rulePattern } from './text.ts';
export { confirm, confirmRow, removeRule, save, type Basis, type DialogEntry, type Posted, type RowRef, type SaveInput, type SelectedRow } from './write.ts';
export { ungroupEntry } from './ungroup.ts';
export { combineEntries } from './combine.ts';
export { recentActivity, RECENT_DEFAULT, RECENT_MAX, type RecentRow } from './recent.ts';
// POLY-225: header search, the composer and its query rules.
export { search, searchQuery, searchTokens, tsqueryOf, normalizeQuery, JOURNAL_ID, SEARCH_LIMITS, SEARCH_TIMEOUT_MS, SEARCH_TRANSACTION_TIMEOUT_MS, type SearchGroup, type SearchInput, type SearchQuery, type SearchAnswer, type SearchAccountRow, type SearchPostedRow, type SearchUnpostedRow, type SearchJournalRow } from './search.ts';
