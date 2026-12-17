// POLY-190 C11 (ruling §5 C11; POLY-189 "From POLY-210"): the ruled refusal messages are in the source of the guard functions (pg_proc.prosrc), so a later
// CREATE OR REPLACE cannot drop a branch unseen (the 0052 lesson). The texts are read by hand from the latest body of each function in the migrations
// (named beside each list). check_manual_line, ledger_account_lifecycle and ledger_account_shape are pinned in replaced-definers.test.ts (S7). Each pin
// is shown red on a copy with one RAISE removed, in a rolled-back transaction. Titles end [red if: <fault>].
import { describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must, psql } from './helpers/pg';

const PINS: [fn: string, from: string, texts: string[]][] = [
  ['app.refuse_journal_statement()', '0052:436', ['journal rows are append-only']],
  ['app.refuse_journal_row()', '0052:447', [
    'journal rows are append-only', 'journal chain seed is fixed', 'journal counter moves by one', 'journal chain head moves by one',
    'journal chain head hash moves with its number', 'journal chain head is past the last number',
  ]],
  ['app.journal_line_postable()', '0054', ['journal line posts to account %, which takes no postings']],
  ['app.check_import_entry()', '0052', [
    'journal entry % custodial leg does not match its raw transactions', 'journal entry % date differs from its raw transactions', 'journal entry % is linked to no draft',
    'journal entry % links drafts but is not marked imported', 'journal entry % posts to a custodial account its raw transactions do not touch',
    'journal line posts to account %, which takes no postings', 'raw transaction % has no card account', 'raw transaction % has no custodial account',
    'raw transaction % is posted without an entry',
  ]],
  ['app.check_manual_entry()', '0055:562', [
    'journal entry % does not keep the source of the entry it replaces', 'journal entry % is a reversal and carries a hand-entry marker', 'journal entry % is dated after today',
    'journal entry % is not a reconciliation adjustment', 'journal entry % is not an opening balance', 'journal entry % replaces an entry that is not reversed',
    'journal line posts to account % on a day its feed covers', 'journal line posts to account %, which takes no postings', 'ledger account % already has an opening balance',
    'ledger account % opening balance is not before its feed', "journal entry % has a line outside its account's currency", "journal entry % is dated before its account's feed",
  ]],
];
const norm = (s: string) => s.replace(/''/g, "'");

describe('C11: the ruled refusal messages are in the guards\' source', () => {
  it.each(PINS)('%s (latest body %s) carries every ruled text  [red if: a replaced body drops a refusal]', (fn, _from, texts) => {
    const src = norm(must(`SELECT prosrc FROM pg_proc WHERE oid = '${fn}'::regprocedure`, cloneMigrated()).rows.map((r) => r[0]).join('\n'));
    expect(texts.filter((t) => !src.includes(t))).toEqual([]);
  });
  it('shown red: refuse_journal_row with its "journal counter moves by one" branch removed, in a rolled-back copy, no longer carries the text  [red if: the pin reads anything but the live source]', () => {
    const db = cloneMigrated();
    const r = psql(`BEGIN;
      DO $d$ DECLARE s text; BEGIN
        SELECT prosrc INTO s FROM pg_proc WHERE oid = 'app.refuse_journal_row()'::regprocedure;
        s := replace(s, 'journal counter moves by one', 'qa removed');
        EXECUTE format('CREATE OR REPLACE FUNCTION app.refuse_journal_row() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '''' AS %L', s);
      END $d$;
      SELECT prosrc FROM pg_proc WHERE oid = 'app.refuse_journal_row()'::regprocedure;
      ROLLBACK;`, db);
    expect(r.ok, r.err).toBe(true);
    const texts = PINS.find(([f]) => f === 'app.refuse_journal_row()')![2];
    expect(texts.filter((t) => !norm(r.out).includes(t))).toEqual(['journal counter moves by one']);
  });
});
