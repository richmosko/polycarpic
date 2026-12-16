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

/** An entry written as poly_app in `asUser`'s session, its description and memos given as U& escapes (G12: text the app refuses at write;
 *  journal rows are append-only, so it is planted at insert). Lines: [accountId, base amount debit-positive, memo U& escape or null]. Returns its id. */
export function rawEntry(o: { db: string; must: Must; asUser: string; entity: string; date: string; descriptionUescape: string; lines: [string, string, string | null][] }): string {
  const vals = o.lines.map(([a, amt, memo], i) => `(${i + 1}, '${a}'::uuid, ${amt}::numeric, ${memo === null ? 'NULL' : `U&'${memo}'`})`).join(', ');
  o.must(`BEGIN; ${o.asUser}
    WITH e AS (INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ('${o.entity}', '${o.date}', U&'${o.descriptionUescape}', 'manual') RETURNING id)
    INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, memo)
    SELECT e.id, '${o.entity}', v.n, v.a, 'USD', v.amt, v.amt, v.memo FROM e, (VALUES ${vals}) AS v(n, a, amt, memo);
    COMMIT;`, o.db, { role: 'poly_app' });
  return o.must(`SELECT id FROM public.journal_entry WHERE entity_id = '${o.entity}' AND posting_date = '${o.date}' AND description = U&'${o.descriptionUescape}'`, o.db).rows[0]![0]!;
}

/** G12's canary account name, stored as given (superuser; an account name is not append-only). */
export function plantName(o: { db: string; must: Must; account: string; name: string }): void {
  o.must(`UPDATE public.ledger_account SET name = '${o.name}' WHERE id = '${o.account}'`, o.db);
}

/** Each entry's journal number as stored (digits, no padding). */
export function journalNumbers(o: { db: string; must: Must; ids: string[] }): Record<string, string> {
  if (o.ids.length === 0) return {};
  const rows = o.must(`SELECT id::text, journal_number::text FROM public.journal_entry WHERE id IN (${o.ids.map((i) => `'${i}'`).join(', ')})`, o.db).rows;
  return Object.fromEntries(rows.map(([id, n]) => [id!, n!]));
}
