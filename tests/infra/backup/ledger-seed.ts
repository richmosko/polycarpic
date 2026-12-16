// POLY-107e: a seeded ledger for the restore drill (R15). It goes in through the real stamp, as a signed-in user would post it: a user with a verified second
// step, an identity marker of kind 'session' for the transaction, an entity per transaction (the creator trigger seats the owner and the counter trigger creates
// the counter), accounts, entries, and one correction. Nothing is planted: the faults of R15 are planted by `plantFault` below, with the named trigger disabled.
//
//   entity A: 3 plain entries, then one correction of entry 3 (a reversal and a replacement): 5 entries, 12 lines, numbers 1..5
//   entity B: 2 entries, numbers 1..2, 4 lines
//   entity T: posted to once, then tombstoned the way the purge leaves it: the rows and the counter deleted by poly_purge, purged_at set
// Counts for the PASS text: 2 live entities, 7 entries, 16 lines (T has none).
import type { Stack } from './stack.ts';

export const SEED = { entities: 2, entries: 7, lines: 16 } as const;
const U = '5eed0000-0000-4000-8000-000000000001';

// POLY-216 (architect-points.md §7): every entry carries the 'manual' marker except a reversal, whose marker is NULL (the CHECK's reversal branch).
const marker = (extra: string): boolean => !extra.startsWith('reverses_entry_id');
const post = (var_: string, lines: Array<[string, string]>, extra = '') => `
  INSERT INTO public.journal_entry (entity_id, posting_date, description${extra ? ', ' + extra.split('=')[0] : ''}${marker(extra) ? ", source_ref" : ''})
    VALUES (e, '2026-03-02', 'seed'${extra ? ', ' + extra.split('=')[1] : ''}${marker(extra) ? ", 'manual'" : ''}) RETURNING id INTO ${var_};
  ${lines.map(([acct, amt], i) => `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES (${var_}, e, ${i + 1}, ${acct}, 'USD', ${amt}, ${amt});`).join('\n  ')}`;

function entitySql(name: string, body: string): string {
  return `DO $seed$ DECLARE e uuid; cash uuid; sales uuid; fees uuid; en uuid; rv uuid; rp uuid; BEGIN
  INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');
  -- POLY-209: bare keeps this fixture's chart as before 0060
  INSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), '${name}', 'business_pass_through', 'bare') RETURNING id INTO e;
  -- the entity trigger seeds the base chart; cash is its Suspense (an asset that takes postings), Sales and Fees are categories under the income and
  -- investment-expense groups (a group root takes no postings), each with a tag valid for its group
  SELECT id INTO cash FROM public.ledger_account WHERE entity_id = e AND system_key = 'suspense';
  INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
    VALUES (e, '4050', 'Sales', 'income', 'credit', 'USD', (SELECT id FROM public.ledger_account WHERE entity_id = e AND system_key = 'income'), 'ordinary_income') RETURNING id INTO sales;
  INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
    VALUES (e, '5050', 'Fees', 'expense', 'debit', 'USD', (SELECT id FROM public.ledger_account WHERE entity_id = e AND system_key = 'investment_expense'), 'business_expense') RETURNING id INTO fees;
  ${body}
END $seed$`;
}

/** `sql` (DML only) behind the guards of the tables it edits: every armed trigger on them, read from the catalog, is disabled and then put back to
 *  ENABLE ALWAYS, in one statement, so a trigger added later cannot be left disarmed by a fault. */
export function chainFault(sql: string, tables: string[] = ['journal_entry', 'entity_journal_counter']): string {
  return `DO $fault$ DECLARE r record; armed text[]; BEGIN
  SELECT array_agg(format('%s %I', tgrelid::regclass, tgname)) INTO armed FROM pg_trigger
   WHERE tgrelid IN (${tables.map((t) => `'public.${t}'::regclass`).join(', ')}) AND NOT tgisinternal AND tgenabled = 'A';
  FOR r IN SELECT split_part(x, ' ', 1) AS t, split_part(x, ' ', 2) AS g FROM unnest(armed) x LOOP EXECUTE format('ALTER TABLE %s DISABLE TRIGGER %s', r.t, r.g); END LOOP;
  ${sql};
  FOR r IN SELECT split_part(x, ' ', 1) AS t, split_part(x, ' ', 2) AS g FROM unnest(armed) x LOOP EXECUTE format('ALTER TABLE %s ENABLE ALWAYS TRIGGER %s', r.t, r.g); END LOOP;
END $fault$`;
}

/** Seed the ledger on the stack's source database. Call once, before the first backup; the last entry is stamped by the database's clock at that moment. */
export function seedLedger(s: Stack): void {
  s.superSql(`INSERT INTO public."user" (id, name, email) VALUES ('${U}', 'ledger-seed', 'ledger-seed@example.test')`);
  // creating a Business needs a second step: a verified factor and the flag in one transaction (the sync trigger sets second_step_at)
  s.superSql(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${U}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${U}'; COMMIT`);
  s.superSql(entitySql('seed-A', `${post('en', [['cash', '10.0000'], ['sales', '-10.0000']])}
  ${post('en', [['cash', '5.0000'], ['sales', '-5.0000']])}
  ${post('en', [['cash', '7.0000'], ['sales', '-4.0000'], ['fees', '-3.0000']])}
  ${post('rv', [['cash', '-7.0000'], ['sales', '4.0000'], ['fees', '3.0000']], 'reverses_entry_id=en')}
  ${post('rp', [['cash', '6.0000'], ['sales', '-6.0000']], 'replaces_entry_id=en')}`));
  s.superSql(entitySql('seed-B', `${post('en', [['cash', '2.0000'], ['sales', '-2.0000']])}
  ${post('en', [['cash', '3.0000'], ['sales', '-3.0000']])}`));
  // T: one entry, then the purge's end state: tombstoned, no rows, no counter
  s.superSql(entitySql('seed-T', post('en', [['cash', '1.0000'], ['sales', '-1.0000']])));
  s.superSql(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE name = 'seed-T'`);
  s.superSql(`SET ROLE poly_purge; DELETE FROM public.journal_chain WHERE entity_id IN (SELECT id FROM public.entity WHERE purged_at IS NOT NULL);
    DELETE FROM public.journal_line WHERE entity_id IN (SELECT id FROM public.entity WHERE purged_at IS NOT NULL);
    DELETE FROM public.journal_entry WHERE entity_id IN (SELECT id FROM public.entity WHERE purged_at IS NOT NULL);
    DELETE FROM public.entity_journal_counter WHERE entity_id IN (SELECT id FROM public.entity WHERE purged_at IS NOT NULL);
    DELETE FROM public.ledger_account WHERE entity_id IN (SELECT id FROM public.entity WHERE purged_at IS NOT NULL)`);
}
