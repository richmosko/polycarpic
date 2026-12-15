// POLY-222: the catalog of 0057 (ruling §2.1, §2.2, §2.4; trap 6; seceng §2, SC3, SC9). Read as the superuser; the index's predicate and the
// hand-replacement key are also shown by rolled-back planted writes. Titles end [red if: <wrong build>].
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world } from './helpers/feeds';
import { one, rowsOf, type World } from './helpers/posting';
import { openPlanted, pair, posted } from './helpers/manual';
import { grouped, refusalOf, reverseRaw, successorRaw } from './helpers/import-ungroup';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => { await disconnect(); });

const KEY = 'journal_entry_replaces_entry_id_key';
const FN = `'app.route_import_drafts(uuid, uuid[])'::regprocedure`;

// ------------------------------------------------------------------ §2.1: the key, partial (trap 6, seceng §2)
describe('journal_entry_replaces_entry_id_key is a partial unique index (ruling §2.1)', () => {
  it('pg_get_indexdef is the ruled text, IS DISTINCT FROM \'import\' (the NULL-marker case); no constraint of that name remains  [red if: the predicate rewritten to source_ref <> \'import\', or the full key kept]', () => {
    expect(rowsOf(db, `SELECT pg_get_indexdef(i.indexrelid), i.indisunique::text FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relname = '${KEY}'`))
      .toEqual([[`CREATE UNIQUE INDEX ${KEY} ON public.journal_entry USING btree (replaces_entry_id) WHERE (source_ref IS DISTINCT FROM 'import'::text)`, 'true']]);
    expect(rowsOf(db, `SELECT conname FROM pg_constraint WHERE conname = '${KEY}'`)).toEqual([]);
  });
  it('two import successors of one entry coexist (planted, rolled back)  [red if: the full key kept]', async () => {
    const E = await grouped(w, [{ amount: '-1.00' }, { amount: '-2.00' }]);
    const p = await openPlanted(db, w.manager.id);
    try {
      await reverseRaw(p.q, E.entry);
      await successorRaw(p.q, E.entry);
      await successorRaw(p.q, E.entry);
      expect((await p.q(`SELECT count(*)::int AS n FROM public.journal_entry WHERE replaces_entry_id = $1`, [E.entry]))[0].n).toBe(2);
    } finally { await p.end(); }
  });
  it('a second hand replacement of one hand entry is 23505 on the key (planted, rolled back)  [red if: the predicate widened to every marker]', async () => {
    const m = await posted(w, pair(w.expenses, w.suspense));
    const p = await openPlanted(db, w.manager.id);
    try {
      await successorRaw(p.q, m.entryId, 'manual');
      const f = await refusalOf(successorRaw(p.q, m.entryId, 'manual'));
      expect(f).toEqual({ code: '23505', message: `duplicate key value violates unique constraint "${KEY}"` });
    } finally { await p.end(); }
  });
  it('a NULL-marker replacement is refused by journal_entry_marked (so the NULL side cannot be written to test the predicate; the indexdef row pins it)  [red if: journal_entry_marked dropped]', async () => {
    const m = await posted(w, pair(w.expenses, w.suspense));
    const p = await openPlanted(db, w.manager.id);
    try {
      const f = await refusalOf(successorRaw(p.q, m.entryId, null));
      expect(f).toEqual({ code: '23514', message: `new row for relation "journal_entry" violates check constraint "journal_entry_marked"` });
    } finally { await p.end(); }
  });
});

// ------------------------------------------------------------------ §2.2: X5 narrowed (A3, SC9)
describe('repoint_import_drafts narrowed (ruling §2.2; SC9)', () => {
  const body = () => one(db, `SELECT prosrc FROM pg_proc WHERE oid = 'app.repoint_import_drafts()'::regprocedure`);
  it('its body has no UPDATE and no v_n; steps 1–2 are byte for byte 0056\'s; it ends RETURN NULL  [red if: steps 3–4 kept, or a step-1/2 branch dropped in the rewrite]', () => {
    const src = body();
    expect(src).not.toMatch(/\bUPDATE\b/i);
    expect(src).not.toMatch(/\bv_n\b/);
    const m56 = readFileSync(new URL('../../packages/db/migrations/0056_correct_imported.sql', import.meta.url), 'utf8');
    const start = m56.indexOf('    SELECT e.source_ref INTO v_src');
    const end = m56.indexOf('    UPDATE public.draft SET entry_id = NEW.id', start);
    expect(start > 0 && end > start, 'the 0056 steps 1–2 text was found').toBe(true);
    expect(src).toContain(m56.slice(start, end));
    expect(src).toMatch(/RETURN NULL;\s*END\s*$/);
  });
  it('the trigger journal_entry_41_import_repoint is unchanged: AFTER INSERT, row, ENABLE ALWAYS, same WHEN  [red if: the trigger re-created differently]', () => {
    expect(rowsOf(db, `SELECT t.tgenabled, p.proname, pg_get_userbyid(p.proowner), p.prosecdef::text FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = 'journal_entry_41_import_repoint'`))
      .toEqual([['A', 'repoint_import_drafts', 'poly_journal', 'true']]);
  });
});

// ------------------------------------------------------------------ §2.3/§2.4: the mover's catalog (SC3)
describe('route_import_drafts in the catalog (ruling §2.4; SC3)', () => {
  it('exists as app.route_import_drafts(uuid, uuid[]) RETURNS integer, plpgsql, VOLATILE, SECURITY DEFINER, owner poly_journal, search_path=""  [red if: no mover, or a different shape]', () => {
    expect(rowsOf(db, `SELECT pg_get_function_result(p.oid), l.lanname, p.provolatile::text, p.prosecdef::text, pg_get_userbyid(p.proowner), array_to_string(p.proconfig, ',')
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('app.route_import_drafts(uuid, uuid[])')`))
      .toEqual([['integer', 'plpgsql', 'v', 'true', 'poly_journal', 'search_path=""']]);
  });
  it('EXECUTE is held by poly_app and its owner only, never PUBLIC  [red if: PUBLIC keeps the default grant, or another role is granted]', () => {
    expect(rowsOf(db, `SELECT coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC') FROM pg_proc p, aclexplode(p.proacl) a
      WHERE p.oid = ${FN} AND a.privilege_type = 'EXECUTE' ORDER BY 1`).map((r) => r[0])).toEqual(['poly_app', 'poly_journal']);
    expect(rowsOf(db, `SELECT count(*)::text FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = ${FN} AND a.grantee = 0`)).toEqual([['0']]);
    expect(one(db, `SELECT has_function_privilege('poly_app', ${FN}, 'EXECUTE')::text`)).toBe('true');
  });
  it('its body runs no dynamic EXECUTE and its UPDATE names public.draft with entity_id and entry_id terms  [red if: the entity or the original dropped from the UPDATE]', () => {
    const src = one(db, `SELECT prosrc FROM pg_proc WHERE oid = ${FN}`);
    expect(src).not.toMatch(/\bEXECUTE\s+(format\s*\(|'|\$|[a-z_]+\s*(;|\|\||USING))/i);
    const upd = src.match(/UPDATE\s+public\.draft[\s\S]*?;/i)?.[0] ?? '';
    expect(upd).toMatch(/SET\s+entry_id\s*=\s*p_successor/i);
    expect(upd).toMatch(/entity_id\s*=\s*v_entity/i);
    expect(upd).toMatch(/entry_id\s*=\s*(v_original\b|ANY\s*\(\s*v_originals\s*\))/i); // POLY-223 §2.4 widens it to the link rows' originals
    expect(upd).toMatch(/id\s*=\s*ANY\s*\(\s*p_drafts\s*\)/i);
  });
});
