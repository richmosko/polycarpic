import { expect, test } from 'vitest';
import * as ledger from './index.ts';

// F4 (POLY-189): the package's public surface, exactly. A dropped or renamed export fails here, and so does an export nobody ruled.
test('the export list is exactly the ruled one', () => {
  expect(Object.keys(ledger).sort()).toEqual(
    [
      'ACCOUNT_TYPES',
      // POLY-206: the General Ledger reads and their bounds
      'CATEGORY_PERIOD',
      'JOURNAL_SORTS',
      'LEDGER_MAX_PAGE',
      'LEDGER_PAGE_SIZES',
      'accountRegister',
      'journalEntries',
      'ledgerEntry',
      // POLY-191 ruling §4 (three reads) and addendum 9 (two)
      'accountPaths',
      'entrySummaries',
      'journalRefusalGate',
      'lockedLegAccounts',
      'postableAccounts',
      // POLY-262 K3: the picker's in-between parents
      'pickerParents',
      'LedgerInputError',
      'LedgerRefused',
      'NATURE_CLASSES',
      'TYPE_GROUP_LABELS',
      'balances',
      'correctEntry',
      'createCustodialAccount',
      'createOtherAsset',
      'custodialSummary',
      'formatJournalId',
      // POLY-216: the linked-account facts the cards read (feed start, feed presence)
      'linkedInfo',
      // POLY-216: the two review-side reads moved out of @poly/posting (journal SQL stays in the ledger, POLY-108 U5)
      'adjustmentMatches',
      'openingsBefore',
      // POLY-109 ruling §6
      'head',
      'name',
      'natureTotals',
      'postEntries',
      'postEntry',
      'rollUp',
      'subAccountFor',
      // POLY-65 ruling §8: categories (add, rename, list), their name rule and the four group keys
      'GROUP_KEYS',
      'chartTree',
      'cleanAccountName',
      'createAccount',
      'renameAccount',
      'setAccountInactive',
      'removeAccount',
      'inactiveAccounts', // POLY-210 ruling §8: accounts anywhere (replaces createCategory and renameCategory)
      'editAccount', // POLY-215 ruling §3: Edit account's name and contra flag together
      // POLY-110 ruling R10 (architect, the surface): the export module's nine
      'buildExport',
      'completeExport',
      'EXPORT_CONTENT_TYPE',
      'ExportDeadline',
      'ExportRefused',
      'exportPage',
      'exportTables',
      'lastExport',
      'recheckExport',
      // POLY-211 ruling §2: hand entries (three writers, four reads, the 403 error and the line cap)
      'postManualEntry',
      'postOpeningBalance',
      'correctManualEntry',
      // POLY-216 ruling §4: the adjustment writer and the possible-duplicate read
      'postAdjustment',
      'duplicateCandidates',
      'entryAccounts',
      'manualEntries',
      'manualEntryCount',
      'correctionOf',
      'LedgerForbidden',
      'MANUAL_MAX_LINES',
      // POLY-220 ruling §4 (feeds module): the map and move writers, the preview and the held rows
      'mapProviderAccount',
      // POLY-221 C1: the connect window's create and map in one command
      'createAndMapProviderAccount',
      'moveFeedStart',
      'feedPreview',
      'heldRows',
      'heldInfo',
      // POLY-219 ruling §3, §5: the import correction and the two Posted reads it needs
      'correctImportEntry',
      'entryTrails',
      'bankLinesOf',
      // POLY-222 ruling §3.1, §3.4: the one pairing function and the ungroup writer
      'pairBankLines',
      'ungroupImportEntry',
      // POLY-223 ruling §3.2: the combine writer
      'combineImportEntries',
      // POLY-63 reads seam (reads-seam.md, adopted in contract.md): the dashboard reads; monthsBefore stays internal to dashboard.ts
      'netWorth',
      'netWorthSeries',
      'balanceSheet',
      'accountGroups',
      'liabilityAccounts',
      'recentHandEntries',
      // POLY-226 seam.md: the dashboard rows' sparklines and last fed
      'rowSeries',
      'lastFed',
      // POLY-209 ruling §2, §4 and Addendum 1: the cap, the copy_row reasons, the copy, the chooser's reads and the copy's Preview
      'COPY_ROW_CAP',
      'COPY_ROW_REASONS',
      'copyChart',
      'chartTemplates',
      'templateRows',
      'copySources',
      'copyPreview',
      // POLY-212 §6 and Addendum 1: the move preview, the move, the picker's hint, the cap and the codes
      'moveAccountPreview',
      'moveAccount',
      'moveTargets',
      'MOVE_MAX_ACCOUNTS',
      'MOVE_REASONS',
      'MOVE_REFUSALS',
      // POLY-212, the Principal's: the reserved equity names and their key
      'RESERVED_EQUITY_NAMES',
      'isReservedEquityName',
      'reservedNameKey',
      // POLY-225 ruling §6: header search's ledger statements
      'searchAccounts',
      'searchPosted',
      'searchJournal',
    ].sort(),
  );
});

test('the package name', () => {
  expect(ledger.name).toBe('@poly/ledger');
});

test('formatJournalId pads to six digits and never truncates', () => {
  expect(ledger.formatJournalId('1')).toBe('JE-000001');
  expect(ledger.formatJournalId('214')).toBe('JE-000214');
  expect(ledger.formatJournalId('999999')).toBe('JE-999999');
  expect(ledger.formatJournalId('1234567')).toBe('JE-1234567');
});
