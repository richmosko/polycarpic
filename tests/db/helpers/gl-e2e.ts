// POLY-206d: the journal statements apps/web/tests/e2e/gl-fixtures.ts needs and the app refuses, kept here because journal SQL is lint-barred
// from apps/web (POLY-108 U5). Both take the superuser `must` of tests/db/helpers/pg.ts; neither imports vitest (serve.ts loads this file).
type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };

/** A reversal of `original` dated `date`, written as poly_app in `asUser`'s session (the app reverses on the original's date only). Returns its id. */
export function reverseDated(o: { db: string; must: Must; asUser: string; entity: string; original: string; date: string; description: string }): string {
  o.must(`BEGIN; ${o.asUser}
    WITH r AS (INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref, reverses_entry_id) VALUES ('${o.entity}', '${o.date}', '${o.description}', NULL, '${o.original}') RETURNING id)
    INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount)
    SELECT r.id, l.entity_id, l.line_no, l.account_id, l.currency, -l.native_amount, -l.base_amount FROM r, public.journal_line l WHERE l.entry_id = '${o.original}';
    COMMIT;`, o.db, { role: 'poly_app' });
  return o.must(`SELECT id FROM public.journal_entry WHERE reverses_entry_id = '${o.original}'`, o.db).rows[0]![0]!;
}

/** G12's planted text: an account name, an entry description and one leg's memo, stored as given (superuser, triggers off for these rows). */
export function plantText(o: { db: string; must: Must; account: string; name: string; entry: string; descriptionUescape: string; memoAccount: string; memoUescape: string }): void {
  o.must(`SET session_replication_role = replica;
    UPDATE public.ledger_account SET name = '${o.name}' WHERE id = '${o.account}';
    UPDATE public.journal_entry SET description = U&'${o.descriptionUescape}' WHERE id = '${o.entry}';
    UPDATE public.journal_line SET memo = U&'${o.memoUescape}' WHERE entry_id = '${o.entry}' AND account_id = '${o.memoAccount}';
    SET session_replication_role = DEFAULT;`, o.db);
}

/** Each entry's journal number as stored (digits, no padding). */
export function journalNumbers(o: { db: string; must: Must; ids: string[] }): Record<string, string> {
  if (o.ids.length === 0) return {};
  const rows = o.must(`SELECT id::text, journal_number::text FROM public.journal_entry WHERE id IN (${o.ids.map((i) => `'${i}'`).join(', ')})`, o.db).rows;
  return Object.fromEntries(rows.map(([id, n]) => [id!, n!]));
}
