// POLY-216 (SC §4.1, §4.3): the one place that names the hand-entry guards a fixture may switch off. No imports, so a Playwright fixture can load it.
// The e2e lint keeps journal table names out of apps/; the names live here, in tests/.
export const HAND_GUARDS_OFF =
  'ALTER TABLE public.journal_line DISABLE TRIGGER journal_line_13_manual; ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_45_manual';
export const HAND_GUARDS_ON =
  'ALTER TABLE public.journal_line ENABLE ALWAYS TRIGGER journal_line_13_manual; ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_45_manual';
