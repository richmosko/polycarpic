// File checks over the migration folder (POLY-83 ruling R8; ARCH §6.2, SECURITY C-85, T-91). Run by `pnpm lint` through
// scripts/check-migrations.ts; CI wiring is POLY-96. Pure: reads the folder, returns problems. The runner does not run
// this scan, so the privilege backstop (a file ending on another role fails its tracking insert) stays testable alone.
import fs from 'node:fs';
import path from 'node:path';
import { checkJournalOrder, MigrateRefusal } from './journal.ts';

/** poly_owner plus the C-10 definer-owner roles: the only role-switch targets a migration may name. Adding one is an ARCH + SECURITY change. */
export const DEFINER_OWNERS = ['poly_authz', 'poly_purge', 'poly_rollup', 'poly_graph', 'poly_stake', 'poly_govern', 'poly_journal', 'poly_verify'] as const;
const ALLOWED = new Set<string>(['poly_owner', ...DEFINER_OWNERS]);

/** The one applied dynamic statement (POLY-134 ruling §1): file name → exact statement text, whitespace runs collapsed, no `;`.
 *  0019 is applied and cannot be edited. Adding an entry is an ARCH + SECURITY change. */
export const PINNED_EXECUTE: Readonly<Record<string, string>> = {
  '0019_step_up.sql': "EXECUTE pg_catalog.format('ALTER TABLE app.sign_in_record DROP CONSTRAINT %I', c.conname)",
};

export interface Problem {
  file: string;
  check: 'session-authorization' | 'reset' | 'local-role' | 'role-target' | 'set-config-role' | 'function-role-clause' | 'dynamic-execute' | 'standard-conforming-strings' | 'last-role-not-owner' | 'journal-order' | 'journal-files';
  detail: string;
}

const IDENT_CHAR = /[A-Za-z0-9_$\u0080-\uffff]/;
const isIdent = (c: string | undefined): boolean => c !== undefined && IDENT_CHAR.test(c);
const DOLLAR_TAG = /\$(?:[A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/y;
// The tag is matched in place (sticky), never in a window of the text: a tag of any length is one tag.
const matchTag = (text: string, i: number): RegExpExecArray | null => {
  DOLLAR_TAG.lastIndex = i;
  return DOLLAR_TAG.exec(text);
};

/** The SQL lexer (POLY-131, SECURITY LX-1 to LX-9). A copy of scripts/layers/sql-text.mjs: tests/layers/sql-lexer.test.ts feeds both
 *  from one case table and demands the same text. It removes only text Postgres treats as a comment, never text Postgres executes.
 *  Each comment becomes one space (a line comment keeps its newline). Kept whole: '...' and E'...' (backslash escapes; the E not
 *  after an identifier character), "...", and a $tag$...$tag$ body, whose own comments are removed by this lexer run on the body
 *  alone so none runs past the closing tag. Block comments nest. $1 is a parameter. An unterminated literal or body keeps the rest. */
export function stripComments(sql: string): string {
  let out = '';
  const n = sql.length;
  let i = 0;
  while (i < n) {
    const c = sql[i]!;
    if (c === "'" || c === '"') {
      const escapes = c === "'" && (sql[i - 1] === 'e' || sql[i - 1] === 'E') && !isIdent(sql[i - 2]);
      let j = i + 1;
      let closed = false;
      while (j < n) {
        if (escapes && sql[j] === '\\') j += 2;
        else if (sql[j] === c) {
          if (sql[j + 1] === c) j += 2;
          else {
            closed = true;
            break;
          }
        } else j++;
      }
      if (!closed) return out + sql.slice(i);
      out += sql.slice(i, j + 1);
      i = j + 1;
    } else if (c === '-' && sql[i + 1] === '-') {
      const j = sql.slice(i).search(/[\r\n]/);
      out += ' ';
      i = j === -1 ? n : i + j;
    } else if (c === '/' && sql[i + 1] === '*') {
      let depth = 1;
      let j = i + 2;
      while (j < n && depth > 0) {
        if (sql[j] === '/' && sql[j + 1] === '*') {
          depth++;
          j += 2;
        } else if (sql[j] === '*' && sql[j + 1] === '/') {
          depth--;
          j += 2;
        } else j++;
      }
      out += ' ';
      i = j;
    } else if (c === '$' && !isIdent(sql[i - 1])) {
      const m = matchTag(sql, i);
      if (!m) {
        out += c;
        i++;
        continue;
      }
      const tag = m[0];
      const close = sql.indexOf(tag, i + tag.length);
      if (close === -1) return out + sql.slice(i);
      out += tag + stripComments(sql.slice(i + tag.length, close)) + tag;
      i = close + tag.length;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** One column update reads like a role setting (POLY-91, seceng AD4). Only this table and this form; the span ends at '=', so the
 *  value after it is still scanned. */
const MEMBERSHIP_ROLE_UPDATE = /\bUPDATE\s+public\.membership(?:\s+(?:AS\s+)?(?!SET\b)[A-Za-z_][A-Za-z0-9_]*)?\s+SET\s+role\s*=/gi;

/** Dollar-quoted bodies are scanned too (fail closed). */
export function checkSql(file: string, raw: string): Problem[] {
  const sql = stripComments(raw)
    .replace(MEMBERSHIP_ROLE_UPDATE, (m) => ' '.repeat(m.length))
    // A setting name is read in any case, quoted or not (AD5), and so is the function that writes one (AD7), so a quoted one is
    // scanned as the bare word. A qualifier before it, quoted or not, does not change the match.
    .replace(/"(role|set_config)"/gi, ' $1 ');
  const out: Problem[] = [];
  const add = (check: Problem['check'], detail: string) => out.push({ file, check, detail });
  // LX-3: with the setting off, a plain '\' string lexes like an E-string and this lexer would misread it. Nothing sets it.
  if (/standard_conforming_strings/i.test(sql)) add('standard-conforming-strings', 'standard_conforming_strings is never named in a migration: it changes how quotes are read');
  if (/\bSESSION\s+AUTHORIZATION\b/i.test(sql)) add('session-authorization', 'a session authorization switch is banned');
  for (const m of sql.matchAll(/\bRESET\s+(ROLE|ALL|SESSION\s+AUTHORIZATION)\b/gi)) add('reset', `banned statement: ${m[0].replace(/\s+/g, ' ').toUpperCase()}`);
  if (/\bSET\s+LOCAL\s+ROLE\b/i.test(sql)) add('local-role', 'a transaction-local role switch is banned');
  if (/set_config\s*\(\s*'role'/i.test(sql)) add('set-config-role', 'a role set through the settings function is banned');
  if (/\bSET\s+(?:(?:SESSION|LOCAL)\s+)?role\s*(=|\bTO\b)/i.test(sql)) add('function-role-clause', 'a function role clause is banned');
  // A Unicode-escaped name cannot be read here, so every one is refused; so is a setting name that is not a plain literal (AD5).
  if (/\bSET\s+(?:(?:SESSION|LOCAL)\s+)?U&"/i.test(sql)) add('role-target', 'a setting named by a Unicode escape cannot be read and is banned');
  // A function or schema named by a Unicode escape, with or without its UESCAPE clause (AD7).
  if (/U&"(?:[^"]|"")*"(?:\s*UESCAPE\s*'[^']')?\s*[(.]/i.test(sql)) add('set-config-role', 'a call or qualifier named by a Unicode escape cannot be read and is banned');
  for (const m of sql.matchAll(/\bset_config\s*\(/gi)) {
    if (!/^\s*'(?:[^']|'')*'\s*,/.test(sql.slice(m.index + m[0].length))) add('set-config-role', 'a setting name that is not a plain literal is banned');
  }
  // A built string run by EXECUTE can name a role switch this scan cannot read (POLY-91 AD7). Every EXECUTE that is not
  // EXECUTE ON / FUNCTION / PROCEDURE must carry one plain literal and ';' (the literal is then scanned as text), or be the pinned statement.
  let pinSpent = false;
  for (const m of sql.matchAll(/\bEXECUTE\b/gi)) {
    const rest = sql.slice(m.index);
    if (/^EXECUTE\s+ON\b/i.test(rest)) continue;
    // FUNCTION and PROCEDURE are unreserved: a PL/pgSQL variable may carry either name (V1), so the trigger form needs a name and '('.
    if (/^EXECUTE\s+(?:FUNCTION|PROCEDURE)\s+(?:(?:[A-Za-z_][A-Za-z0-9_$]*|"(?:[^"]|"")+")\s*\.\s*)?(?:[A-Za-z_][A-Za-z0-9_$]*|"(?:[^"]|"")+")\s*\(/i.test(rest)) continue;
    if (/^EXECUTE\s+'(?:[^']|'')*'\s*;/i.test(rest)) continue;
    const pin = PINNED_EXECUTE[file];
    const flat = rest.replace(/\s+/g, ' ');
    // Spent once per file (seceng E1); the compare is exact in case, quoting and qualifier (E2).
    if (pin !== undefined && !pinSpent && flat.startsWith(pin) && /^\s*;/.test(flat.slice(pin.length))) {
      pinSpent = true;
      continue;
    }
    add('dynamic-execute', 'an EXECUTE whose argument is not one plain literal is banned');
  }
  let last: string | undefined;
  // Any such statement whose target does not parse is itself a problem (fail closed).
  for (const m of sql.matchAll(/\bSET\s+(?:SESSION\s+)?ROLE\b(\s+(?:'([^']*)'|"([^"]*)"|([A-Za-z0-9_]+)))?/gi)) {
    const role = m[2] ?? m[3] ?? m[4];
    if (role === undefined) {
      add('role-target', 'a role switch whose target cannot be read is banned');
      last = '?';
      continue;
    }
    last = role;
    if (!ALLOWED.has(role)) add('role-target', `switching to ${role} is not poly_owner or a definer-owner role`);
  }
  if (last !== undefined && last !== 'poly_owner') add('last-role-not-owner', `the last role switch is ${last}, not poly_owner`);
  return out;
}

/** Journal ↔ file, both directions: each entry has its .sql and meta snapshot, and each .sql / snapshot has its entry (POLY-136). */
export function checkJournalFiles(folder: string, entries: { idx: number; tag: string }[]): Problem[] {
  const out: Problem[] = [];
  const add = (file: string, detail: string) => out.push({ file, check: 'journal-files', detail });
  const snap = (idx: number) => `meta/${String(idx).padStart(4, '0')}_snapshot.json`;
  const tags = new Set(entries.map((e) => e.tag));
  const snaps = new Set(entries.map((e) => snap(e.idx)));
  for (const e of entries) {
    if (!fs.existsSync(path.join(folder, `${e.tag}.sql`))) add(`${e.tag}.sql`, `journal entry ${e.tag} has no ${e.tag}.sql`);
    if (!fs.existsSync(path.join(folder, snap(e.idx)))) add(snap(e.idx), `journal entry ${e.tag} has no ${snap(e.idx)}`);
  }
  for (const f of fs.readdirSync(folder).filter((n) => n.endsWith('.sql')).sort()) {
    if (!tags.has(f.slice(0, -4))) add(f, 'not in meta/_journal.json');
  }
  for (const f of fs.readdirSync(path.join(folder, 'meta')).filter((n) => n.endsWith('_snapshot.json')).sort()) {
    if (!snaps.has(`meta/${f}`)) add(`meta/${f}`, 'not in meta/_journal.json');
  }
  return out;
}

export function checkFolder(folder: string): Problem[] {
  const problems: Problem[] = [];
  const entries = (JSON.parse(fs.readFileSync(path.join(folder, 'meta', '_journal.json'), 'utf8')) as { entries: { idx: number; tag: string; when: number }[] }).entries;
  try {
    checkJournalOrder(entries);
  } catch (e) {
    if (!(e instanceof MigrateRefusal)) throw e;
    problems.push({ file: 'meta/_journal.json', check: 'journal-order', detail: e.message });
  }
  problems.push(...checkJournalFiles(folder, entries));
  for (const f of fs.readdirSync(folder).filter((n) => n.endsWith('.sql')).sort()) {
    problems.push(...checkSql(f, fs.readFileSync(path.join(folder, f), 'utf8')));
  }
  return problems;
}
