// POLY-191f: the catalog of draft, draft_line and rule after 0039 and 0040. Names and shapes: ruling §2, §3, addenda 1 (RR3, RR4),
// 2, 5, 6 (the pin list) and 8 (rule_20_version); seceng D2, D3, D6, D55, D60, tests 14 and 57.
// poly_app's grants are pinned in pgtap/11 and the write-column allowlist in pgtap/02; this file pins the rest.
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/sql';
import { psql } from './helpers/pg';

let db: string;
beforeAll(() => { db = cloneMigrated(); });
const rows = (sql: string) => must(sql, db).rows;
const col = (sql: string) => rows(sql).map((r) => r[0]!);
const TABLES = ['draft', 'draft_line', 'rule'] as const;

describe('shape', () => {
  it('the columns are exactly the ruled ones: no offset_account_id on draft, no auto_post, name or amount field on rule (D3)', () => {
    const cols = (t: string) => col(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.${t}'::regclass AND attnum > 0 AND NOT attisdropped ORDER BY attname COLLATE "C"`);
    expect(cols('draft')).toEqual(['actor_id', 'actor_kind', 'bumped_at', 'bumped_xact', 'created_at', 'entity_id', 'entry_id', 'id', 'memo', 'raw_transaction_id', 'updated_at', 'version']);
    expect(cols('draft_line')).toEqual(['account_id', 'amount', 'draft_id', 'entity_id', 'id', 'line_no', 'memo', 'side']);
    expect(cols('rule')).toEqual(['created_at', 'created_by', 'entity_id', 'id', 'match_kind', 'offset_account_id', 'pattern', 'source_raw_transaction_id', 'version']);
  });
  it('row security is enabled and forced on all three', () => {
    for (const t of TABLES) expect(rows(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'public.${t}'::regclass`), t).toEqual([['t', 't']]);
  });
  it('every named constraint exists on its table', () => {
    const want: Record<string, string[]> = {
      draft: ['draft_actor_id_fkey', 'draft_actor_kind_check', 'draft_entity_id_id_key', 'draft_entry_fk', 'draft_memo_check', 'draft_memo_text_check', 'draft_raw_fk', 'draft_raw_transaction_id_key'],
      draft_line: ['draft_line_account_fk', 'draft_line_amount_cents_check', 'draft_line_amount_check', 'draft_line_amount_nan_check', 'draft_line_draft_fk', 'draft_line_draft_id_line_no_key', 'draft_line_entity_id_id_key', 'draft_line_line_no_check', 'draft_line_memo_text_check', 'draft_line_side_check'],
      rule: ['rule_entity_id_match_kind_pattern_key', 'rule_match_kind_check', 'rule_offset_account_fk', 'rule_pattern_check', 'rule_pattern_text_check', 'rule_source_raw_fk'],
    };
    for (const [t, names] of Object.entries(want)) {
      expect(col(`SELECT conname FROM pg_constraint WHERE conrelid = 'public.${t}'::regclass`), t).toEqual(expect.arrayContaining(names));
    }
  });
  it('the foreign keys carry the entity (G2 in the database) and do nothing on delete', () => {
    const want: [string, string][] = [['draft_raw_fk', 'raw_transaction'], ['draft_entry_fk', 'journal_entry'], ['draft_line_draft_fk', 'draft'], ['draft_line_account_fk', 'ledger_account'], ['rule_offset_account_fk', 'ledger_account'], ['rule_source_raw_fk', 'raw_transaction']];
    for (const [name, target] of want) {
      const def = rows(`SELECT pg_get_constraintdef(oid), confdeltype FROM pg_constraint WHERE conname = '${name}'`)[0]!;
      expect(def[0], name).toMatch(new RegExp(`^FOREIGN KEY \\(entity_id, \\w+\\) REFERENCES (public\\.)?${target}\\(entity_id, id\\)`));
      expect(def[1], `${name} ON DELETE`).toBe('a');
    }
  });
  it("raw_transaction.status is exactly 'unposted' or 'posted', default 'unposted' (D55, ruling §8 I)", () => {
    const def = rows(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'raw_transaction_status_check'`)[0]![0]!;
    expect([...def.matchAll(/'([^']*)'/g)].map((m) => m[1]).sort()).toEqual(['posted', 'unposted']);
    expect(rows(`SELECT pg_get_expr(d.adbin, d.adrelid) FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
      WHERE d.adrelid = 'public.raw_transaction'::regclass AND a.attname = 'status'`)).toEqual([["'unposted'::text"]]);
  });
  it('one unique partial index limits a custodial to one liability account: POLY-65 ruling §1 and Addendum 5 restore it under its ruled name', () => {
    expect(rows(`SELECT indexname FROM pg_indexes WHERE indexname = 'ledger_account_custodial_liability_key'`)).toEqual([['ledger_account_custodial_liability_key']]);
  });
});

describe('triggers (ENABLE ALWAYS: they hold under session_replication_role = replica)', () => {
  const triggers = (t: string) => rows(`SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'public.${t}'::regclass AND NOT tgisinternal ORDER BY tgname COLLATE "C"`);
  const on = (...names: string[]) => names.map((n) => [n, 'A']);
  it('draft, draft_line and rule carry exactly the pinned triggers', () => {
    expect(triggers('draft')).toEqual(on('draft_10_stamp', 'draft_20_own_entry', 'draft_40_import', 'draft_48_import_feed', 'draft_49_entry_live', 'draft_60_flip', 'draft_70_drop_lines', 'draft_90_frozen', 'draft_91_no_truncate', 'draft_95_write_seq_del', 'draft_95_write_seq_ins', 'draft_95_write_seq_upd')); // POLY-110 G3: + the three write-sequence triggers (on each of the three tables)
    expect(triggers('draft_line')).toEqual(on('draft_line_50_bump_delete', 'draft_line_50_bump_insert', 'draft_line_50_bump_update', 'draft_line_90_frozen', 'draft_line_91_no_truncate', 'draft_line_95_write_seq_del', 'draft_line_95_write_seq_ins', 'draft_line_95_write_seq_upd'));
    expect(triggers('rule')).toEqual(on('rule_10_stamp', 'rule_20_version', 'rule_50_audit', 'rule_91_no_truncate', 'rule_95_write_seq_del', 'rule_95_write_seq_ins', 'rule_95_write_seq_upd'));
  });
  it('the new triggers on raw_transaction and journal_entry are there and ALWAYS', () => {
    expect(triggers('raw_transaction')).toEqual(expect.arrayContaining(on('raw_transaction_40_import', 'raw_transaction_80_change')));
    expect(triggers('journal_entry')).toEqual(expect.arrayContaining(on('journal_entry_40_import')));
  });
  it('the three import checks are deferred constraint triggers on one function', () => {
    expect(rows(`SELECT t.tgname, c.condeferrable, c.condeferred, t.tgfoid::regproc::text FROM pg_trigger t JOIN pg_constraint c ON c.oid = t.tgconstraint
      WHERE t.tgname IN ('draft_40_import', 'journal_entry_40_import', 'raw_transaction_40_import') ORDER BY 1`)).toEqual([
      ['draft_40_import', 't', 't', 'app.check_import_entry'], ['journal_entry_40_import', 't', 't', 'app.check_import_entry'], ['raw_transaction_40_import', 't', 't', 'app.check_import_entry'],
    ]);
  });
});

describe('the functions', () => {
  const fn = (name: string) => rows(`SELECT pg_get_userbyid(p.proowner), p.prosecdef, coalesce(array_to_string(p.proconfig, ','), ''),
      has_function_privilege('poly_app', p.oid, 'EXECUTE'), has_function_privilege('poly_worker', p.oid, 'EXECUTE'),
      EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
    FROM pg_proc p WHERE p.oid = 'app.${name}()'::regprocedure`)[0]!;
  it('the definers are owned by the ruled NOLOGIN roles, with an empty search_path and no EXECUTE for PUBLIC, poly_app or poly_worker', () => {
    for (const name of ['flip_raw_posted', 'draft_link_own_entry', 'check_import_entry', 'drop_posted_lines']) expect(fn(name), name).toEqual(['poly_journal', 't', 'search_path=""', 'f', 'f', 'f']);
    expect(fn('audit_rule_change'), 'audit_rule_change').toEqual(['poly_govern', 't', 'search_path=""', 'f', 'f', 'f']);
    expect(fn('bump_draft_version')[1], 'bump_draft_version is an invoker function').toBe('f');
  });
  it('flip_raw_posted and drop_posted_lines are attached only to draft, and a direct call by poly_app fails (RR3, D60)', () => {
    for (const [name, trigger] of [['flip_raw_posted', 'draft_60_flip'], ['drop_posted_lines', 'draft_70_drop_lines']] as const) {
      expect(rows(`SELECT tgrelid::regclass::text, tgname FROM pg_trigger WHERE tgfoid = 'app.${name}()'::regprocedure`), name).toEqual([['draft', trigger]]);
      const r = psql(`SET ROLE poly_app; SELECT app.${name}();`, db);
      expect(r.sqlstate, `${name}: ${r.err}`).toBe('42501');
    }
  });
  it('drop_posted_lines is the only poly_journal function that names draft_line (D60)', () => {
    expect(col(`SELECT p.proname FROM pg_proc p WHERE p.proowner = 'poly_journal'::regrole AND p.prosrc ~* 'draft_line' ORDER BY 1`)).toEqual(['drop_posted_lines']);
  });
});

describe('who reaches the tables', () => {
  it('poly_worker and poly_auth hold nothing on draft, draft_line or rule, and no policy there names them or PUBLIC (D2, test 14)', () => {
    for (const t of TABLES) {
      for (const role of ['poly_worker', 'poly_auth']) {
        expect(rows(`SELECT bool_or(has_table_privilege('${role}', 'public.${t}', p)) FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p`)[0]![0], `${role} on ${t}`).toBe('f');
        expect(rows(`SELECT has_any_column_privilege('${role}', 'public.${t}', 'SELECT,INSERT,UPDATE,REFERENCES')`)[0]![0], `${role} columns of ${t}`).toBe('f');
      }
      expect(col(`SELECT policyname FROM pg_policies WHERE tablename = '${t}' AND roles && ARRAY['poly_worker', 'public']::name[]`), t).toEqual([]);
    }
  });
  it("the tables' policies are exactly the pinned ones, by command and role", () => {
    expect(rows(`SELECT tablename, policyname, cmd, roles::text FROM pg_policies WHERE tablename IN ('draft', 'draft_line', 'rule') ORDER BY tablename COLLATE "C", policyname COLLATE "C"`)).toEqual([
      ['draft', 'draft_insert', 'INSERT', '{poly_app}'], ['draft', 'draft_journal_select', 'SELECT', '{poly_journal}'], ['draft', 'draft_journal_update', 'UPDATE', '{poly_journal}'], ['draft', 'draft_select', 'SELECT', '{poly_app}'], ['draft', 'draft_update', 'UPDATE', '{poly_app}'],
      ['draft_line', 'draft_line_delete', 'DELETE', '{poly_app}'], ['draft_line', 'draft_line_insert', 'INSERT', '{poly_app}'], ['draft_line', 'draft_line_journal_delete', 'DELETE', '{poly_journal}'], ['draft_line', 'draft_line_journal_select', 'SELECT', '{poly_journal}'], ['draft_line', 'draft_line_select', 'SELECT', '{poly_app}'],
      ['rule', 'rule_delete', 'DELETE', '{poly_app}'], ['rule', 'rule_insert', 'INSERT', '{poly_app}'], ['rule', 'rule_select', 'SELECT', '{poly_app}'],
    ]);
  });
  it('poly_journal has exactly these policies (RR3, RR4, addenda 2 and 5)', () => {
    expect(col(`SELECT tablename || ':' || policyname FROM pg_policies WHERE 'poly_journal' = ANY (roles) ORDER BY 1`)).toEqual([
      // POLY-65 (S5, S6): the seed reads the template tables, the tag list and entity_type (id, system_key)
      'chart_template:chart_template_select', 'chart_template_account:chart_template_account_select', 'chart_template_for_type:chart_template_for_type_select',
      'custodial_account:custodial_account_journal_select',
      'custodial_feed_range:custodial_feed_range_journal_insert', 'custodial_feed_range:custodial_feed_range_journal_select', // POLY-220 §3.1: the definers write the ranges and the guard reads them
      'draft:draft_journal_select', 'draft:draft_journal_update', // POLY-219 0056: the import repoint
      'draft_line:draft_line_journal_delete', 'draft_line:draft_line_journal_select',
      'entity_journal_counter:counter_journal_insert', 'entity_journal_counter:counter_journal_select', 'entity_journal_counter:counter_journal_update',
      // POLY-110 G3 (B4) and J2: poly_journal's insert (WITH CHECK seq = 0), select and update on the sequence table
      'entity_type:entity_type_journal_select',
      'entity_write_seq:entity_write_seq_journal_insert', 'entity_write_seq:entity_write_seq_journal_select', 'entity_write_seq:entity_write_seq_journal_update',
      'journal_chain:journal_chain_journal_insert', 'journal_chain:journal_chain_journal_select', // POLY-109: chain_entry writes the link
      'journal_entry:journal_entry_journal_select',
      'journal_entry_original:journal_entry_original_journal_select', // POLY-223 §2.1: chain_entry and the mover read the link rows
      'journal_line:journal_line_journal_select',
      'ledger_account:ledger_account_journal_delete', 'ledger_account:ledger_account_journal_select', 'ledger_account:ledger_account_journal_update', 'ledger_account:ledger_account_seed_insert', // POLY-212 §1: the move writer's UPDATE
      // POLY-210 §4: the remove definer's delete
      'provider_account:provider_account_journal_select', 'provider_account:provider_account_journal_update', // POLY-220 §3.5: app.map_provider_account is the one writer of the mapping
      'provider_connection:provider_connection_journal_select', // POLY-220 B2
      'raw_transaction:raw_transaction_journal_flip', 'raw_transaction:raw_transaction_journal_select',
      'tax_tag:tax_tag_select',
      'tx_identity:tx_identity_own', // 0011, altered by 0014: already there
    ]);
    expect(rows(`SELECT cmd, qual, with_check FROM pg_policies WHERE policyname = 'raw_transaction_journal_flip'`)).toEqual([['UPDATE', "(status = 'unposted'::text)", "(status = 'posted'::text)"]]);
  });
  it('poly_journal is granted exactly these relations and columns: the raw status, deleting draft lines and the draft entry_id (POLY-219) are the only writes it gains', () => {
    // direct grants only: table ACLs, then column ACLs
    const got = col(`SELECT x FROM (
        SELECT n.nspname || '.' || c.relname || ' ' || a.privilege_type AS x FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
          WHERE a.grantee = 'poly_journal'::regrole
        UNION ALL
        SELECT n.nspname || '.' || c.relname || ' ' || a.privilege_type || '(' || string_agg(t.attname, ',' ORDER BY t.attname COLLATE "C") || ')' FROM pg_attribute t
          JOIN pg_class c ON c.oid = t.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(t.attacl) a
          WHERE a.grantee = 'poly_journal'::regrole GROUP BY n.nspname, c.relname, a.privilege_type
      ) q ORDER BY x COLLATE "C"`);
    expect(got).toEqual([
      'app.entity_write_seq INSERT', 'app.entity_write_seq SELECT', 'app.entity_write_seq UPDATE(seq)', // POLY-110 G3 (B4) and J2
      'app.tx_identity SELECT',
      'public.chart_template SELECT', 'public.chart_template_account SELECT', 'public.chart_template_for_type SELECT', // POLY-65 S5
      'public.custodial_account SELECT(account_type,entity_id,id)',
      'public.custodial_feed_current SELECT', 'public.custodial_feed_range INSERT', 'public.custodial_feed_range SELECT', // POLY-220 §3.1, §3.2
      'public.draft SELECT(entity_id,entry_id,id,raw_transaction_id)',
      'public.draft UPDATE(entry_id)', // POLY-219 0056 granted it; since POLY-222 0057 route_import_drafts is its one user (the privilege is unchanged)
      'public.draft_line DELETE',
      'public.draft_line SELECT(draft_id,entity_id,id)',
      'public.entity_journal_counter INSERT',
      'public.entity_journal_counter SELECT',
      'public.entity_journal_counter UPDATE(head_hash,head_number,last_number)', // POLY-109: the head
      'public.entity_type SELECT(id,system_key)', // POLY-65 S6
      'public.journal_chain INSERT', // POLY-109
      'public.journal_chain SELECT', // POLY-109
      'public.journal_entry SELECT',
      'public.journal_entry_original SELECT', // POLY-223 §2.1
      'public.journal_line SELECT',
      'public.ledger_account DELETE', // POLY-210 §4 (remove_ledger_account)
      'public.ledger_account INSERT(class,contra,currency,entity_id,id,name,nature_class,normal_side,number,parent_id,system_key,tax_tag)', // POLY-215 §2.6: + contra
      'public.ledger_account SELECT(class,contra,currency,custodial_account_id,entity_id,id,inactive_at,nature_class,number,parent_id,system_key,tax_tag)', // POLY-65 P4/S6; POLY-215 §2.6: + contra; POLY-212 §1: + number
      'public.ledger_account UPDATE(nature_class,number,parent_id)', // POLY-212 §1 (the move writer)
      'public.provider_account SELECT(connection_id,custodial_account_id,entity_id,id,tracked)', 'public.provider_account UPDATE(custodial_account_id,first_import_from,tracked)', // POLY-220 §3.5; POLY-253 0064 first_import_from
      'public.provider_connection SELECT(created_at,entity_id,id,state)', // POLY-220 B2
      'public.raw_transaction SELECT(amount,currency,entity_id,id,posted_date,provider_account_id,status)',
      'public.raw_transaction UPDATE(status)',
      'public.tax_tag SELECT', // POLY-65 S5
    ]);
  });
});
