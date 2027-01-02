// POLY-109c (architect-ruling.md §7, seceng H32, lead O6): the restore drill's trigger list is every ENABLE ALWAYS trigger of the schemas
// public and app, as `<schema>.<table>:<trigger>`. Set equality with the catalog in both directions, with no exclusion list: a count alone
// would pass a list that swaps one trigger for another (§14.8).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { ROOT, psql } from './helpers/pg';
/** POLY-204 0065: entity_import_settings' ENABLE ALWAYS triggers. */
const SCHEDULE_TRIGGERS = ['10_stamp', '50_audit_ins', '50_audit_upd', '91_no_truncate', '95_write_seq_del', '95_write_seq_ins', '95_write_seq_upd'];

/** The names in infra/backup/always-triggers.txt (POLY-190 C10: the one list the drill and the gate read), `@n` stripped. */
function listed(): string[] {
  return entries().map((e) => e.replace(/@\d+$/, ''));
}
/** The raw entries, one per line, `@n` tags kept (POLY-223 Addendum 2, A2.2). */
function entries(): string[] {
  return readFileSync(join(ROOT, 'infra', 'backup', 'always-triggers.txt'), 'utf8').split('\n').filter(Boolean);
}

let db: string;
beforeAll(() => { db = cloneMigrated(); });
/** The catalog's set; `setup` runs first in a rolled-back transaction. */
function armed(setup = ''): string[] {
  const r = psql(`BEGIN; ${setup}
    SELECT n.nspname || '.' || c.relname || ':' || t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE t.tgenabled = 'A' AND NOT t.tgisinternal AND n.nspname IN ('public', 'app'); ROLLBACK;`, db);
  expect(r.ok, r.err).toBe(true);
  return r.rows.map((x) => x[0]!).sort();
}
const gaps = (setup = '') => {
  const have = armed(setup);
  const want = listed();
  return { notInList: have.filter((t) => !want.includes(t)), notInCatalog: want.filter((t) => !have.includes(t)) };
};

describe('LEDGER_TRIGGERS against the catalog', () => {
  it('every entry is <schema>.<table>:<trigger>, and none is listed twice', () => {
    const names = listed();
    expect(names.filter((n) => !/^(public|app)\.[a-z_0-9]+:[a-z_0-9]+$/.test(n))).toEqual([]);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
  it('the list and the ENABLE ALWAYS triggers of public and app are the same set', () => {
    expect(gaps()).toEqual({ notInList: [], notInCatalog: [] });
  });
  it('it holds the five chain triggers, the import and posting guards, and the one app trigger', () => {
    expect(listed()).toEqual(expect.arrayContaining([
      'public.journal_chain:journal_chain_05_refuse', 'public.journal_chain:journal_chain_90_append_only', 'public.journal_chain:journal_chain_91_no_truncate',
      'public.journal_entry:journal_entry_50_chain', 'public.journal_line:journal_line_15_chain_guard',
      'public.raw_transaction:raw_transaction_90_frozen', 'public.raw_transaction:raw_transaction_91_no_truncate', 'public.journal_entry:journal_entry_40_import',
      'app.job_grant:job_grant_91_no_truncate',
      // POLY-194: the one-way state trigger, the state audit, the revoke queue's two
      'public.provider_connection:provider_connection_40_state', 'public.provider_connection:provider_connection_51_audit_state',
      'app.connection_request:connection_request_91_no_truncate', 'app.connection_request:connection_request_50_audit',
    ]));
    // POLY-205 (security-conditions KP13, request A1): the replace audit trigger is ENABLE ALWAYS, so replica mode cannot skip the event. Its name is the builder's.
    expect(listed().filter((n) => n.startsWith('app.credential_public_key:')), 'the replace-audit trigger and the no-truncate guard are on the list').toHaveLength(2);
    // POLY-219 (ruling §2.6, seceng SC11): 135 -> 138, the X5 trigger and X4's two, each ENABLE ALWAYS. [red if: one is left off the list or set ENABLE]
    expect(listed()).toEqual(expect.arrayContaining(['public.journal_entry:journal_entry_41_import_repoint', 'public.journal_entry:journal_entry_49_reversed_drafts', 'public.draft:draft_49_entry_live']));
    // POLY-223 (ruling §2.2, §2.5, §6): 138 -> 147, the link table's eight and the chain's version guard, each ENABLE ALWAYS. [red if: one is left off the list]
    expect(listed()).toEqual(expect.arrayContaining([
      ...['05_refuse', '15_check', '49_count', '90_append_only', '91_no_truncate', '95_write_seq_ins', '95_write_seq_upd', '95_write_seq_del'].map((t) => `public.journal_entry_original:journal_entry_original_${t}`),
      'public.journal_chain:journal_chain_10_version',
    ]));
    // POLY-215 (ruling §2.8): 147 -> 148, ledger_account_46_contra.
    expect(listed()).toContain('public.ledger_account:ledger_account_46_contra');
    // POLY-190 (ruling §4, C10): 148 -> 153, the sign-in record's three, tx_identity's no-truncate and the session's record trigger, each ENABLE ALWAYS in 0063.
    expect(listed()).toEqual(expect.arrayContaining(['app.sign_in_record:sign_in_record_05_refuse', 'app.sign_in_record:sign_in_record_10_immutable',
      'app.sign_in_record:sign_in_record_no_truncate', 'app.tx_identity:tx_identity_no_truncate', 'public.session:session_80_sign_in_record']));
    // POLY-204 (ruling § schema): 153 -> 160, entity_import_settings' seven, each ENABLE ALWAYS in 0065.
    expect(listed()).toEqual(expect.arrayContaining(SCHEDULE_TRIGGERS.map((t) => `public.entity_import_settings:entity_import_settings_${t}`)));
    // POLY-193: 160 -> 162, the two writers of link and import notices, each ENABLE ALWAYS in 0073.
    expect(listed()).toEqual(expect.arrayContaining(['public.provider_connection:provider_connection_52_note_health', 'public.import_batch:import_batch_60_note_failed']));
    expect(listed()).toHaveLength(162);
  });
  it('A2.2: the 9 entries 0058 adds carry @59, the one 0059 adds carries @60 (POLY-215 §2.8), and no other entry carries a tag  [red if: a new trigger is untagged (a pre-0058 restore FAILs DR9), or an old one is tagged (a restore skips it)]', () => {
    const tagged = entries().filter((e) => e.includes('@'));
    expect(tagged.sort()).toEqual([
      ...['05_refuse', '15_check', '49_count', '90_append_only', '91_no_truncate', '95_write_seq_ins', '95_write_seq_upd', '95_write_seq_del'].map((t) => `public.journal_entry_original:journal_entry_original_${t}@59`),
      'public.journal_chain:journal_chain_10_version@59',
      'public.ledger_account:ledger_account_46_contra@60',
      // POLY-190 (ruling §4): the five 0063 makes ENABLE ALWAYS carry @64
      'app.sign_in_record:sign_in_record_05_refuse@64', 'app.sign_in_record:sign_in_record_10_immutable@64', 'app.sign_in_record:sign_in_record_no_truncate@64',
      'app.tx_identity:tx_identity_no_truncate@64', 'public.session:session_80_sign_in_record@64',
      // POLY-204: the seven 0065 adds carry @66 (a pre-0065 restore has no entity_import_settings to hold them)
      ...SCHEDULE_TRIGGERS.map((t) => `public.entity_import_settings:entity_import_settings_${t}@66`),
      // POLY-193: the two 0073 adds carry @74
      'public.provider_connection:provider_connection_52_note_health@74', 'public.import_batch:import_batch_60_note_failed@74',
    ].sort());
    expect(entries().filter((e) => /@/.test(e) && !/^[a-z_.]+:[a-z_0-9]+@\d+$/.test(e)), 'the tag form is <entry>@<n>').toEqual([]);
  });
  it('a trigger added without a list entry is reported, and so is a listed trigger that is gone or no longer ALWAYS', () => {
    expect(gaps(`CREATE TRIGGER qa_extra BEFORE TRUNCATE ON public.journal_chain FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();
      ALTER TABLE public.journal_chain ENABLE ALWAYS TRIGGER qa_extra;`).notInList).toEqual(['public.journal_chain:qa_extra']);
    expect(gaps('ALTER TABLE public.journal_chain ENABLE TRIGGER journal_chain_05_refuse;').notInCatalog).toEqual(['public.journal_chain:journal_chain_05_refuse']);
  });
  it('POLY-190 C10: restore-lib.sh reads the file and holds no LEDGER_TRIGGERS literal of its own  [red if: a second copy of the list survives]', () => {
    const lib = readFileSync(join(ROOT, 'infra', 'backup', 'restore-lib.sh'), 'utf8');
    expect(lib).not.toMatch(/^LEDGER_TRIGGERS='/m);
    expect(lib).toContain('always-triggers.txt');
  });
  // POLY-190 seceng S11(a): a short list cannot be caught from the list itself; this equality, both ways, catches it.
  it('S11(a): the file with one line deleted is not the catalog\'s set  [red if: the comparison reads only one direction]', () => {
    const want = listed().slice(1);
    const have = armed();
    expect(have.filter((t) => !want.includes(t))).toEqual([listed()[0]]);
  });
});
