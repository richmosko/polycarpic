// POLY-212d test seam: account move and renumber (ruling.md @ 58b9e544, Addenda 1 and 2; seceng-212-read.md). Texts and codes are the ruling's §6 table,
// never a build's. The definer and the plan are called as poly_app through the real withSession, as account-remove does; the ledger functions and the
// routes are reached through @poly/ledger and helpers/web-api. Plants are superuser SQL (helpers/account `plant`), never the product path.
import { expect } from 'vitest';
import { clientOf } from '../../../packages/db/src/auth.ts';
import { withSession } from '../../../packages/db/src/index.ts';
import { must } from './pg';
import { acct } from './chart';
import { plant } from './account';
import type { User, World } from './posting';

export const RLS = 'new row violates row-level security policy for table "ledger_account"';

/** §6's database messages, exact where the ids are known. */
export const T = {
  notEditable: (a: string) => `ledger account ${a} is a system or custodial account; it cannot be moved`,
  sameParent: (a: string, p: string) => `ledger account ${a} is already under account ${p}`,
  cycle: (a: string) => `ledger account ${a} cannot move under itself or an account beneath it`,
  badParent: (a: string, p: string) => `ledger account ${a} cannot move under account ${p}`,
  sitUnder: (a: string, p: string) => `ledger account ${a} cannot sit under account ${p}`,
  wrongClass: (a: string, cls: string, pcls: string) => `ledger account ${a} class ${cls} differs from its parent's class ${pcls}`,
  needsTag: (a: string) => `ledger account ${a} under a category group needs a tax tag`,
  tagGroup: (a: string, tag: string) => `ledger account ${a} tax tag ${tag} does not belong to its group`,
  contraParent: (a: string) => `ledger account ${a} is under a contra account and must be contra too`,
  tooMany: (a: string) => `ledger account ${a} moves more than 500 accounts`,
  rangeFull: (a: string, p: string) => `ledger account ${a} has no numbers left under account ${p}`,
  tooDeep: (a: string) => `ledger account ${a} would be nested too deep`,
  stale: (a: string) => `ledger account ${a} move preview is out of date`,
  isolation: 'ledger account move needs read committed',
  p7: (a: string, n: string, p: string) => `ledger account ${a} number ${n} does not fit under account ${p}`,
  nature: (a: string) => `ledger account ${a} nature class does not match its place in the chart`,
  outsideMove: (a: string) => `ledger account ${a} renumbered outside a move`,
  custodianLock: (a: string) => `ledger account ${a} is a custodian sub-account; its parent cannot change`,
  systemLock: (a: string) => `ledger account ${a} is a system account; its parent cannot change`,
} as const;

export type Err = { code: string; message: string; constraint?: string };
export type PlanRow = { id: string; depth: number; from_number: string; to_number: string; from_nature?: string | null; to_nature?: string | null };
const errOf = (x: any): Err => ({ code: String(x?.code ?? x?.cause?.code ?? ''), message: String(x?.cause?.message ?? x?.message), constraint: x?.constraint ?? x?.cause?.constraint });

/** app.move_ledger_account as `u` (poly_app, read committed). Resolves to the returned rows, or to the database error. */
export const moveSql = (u: User, e: string, a: string, p: string, expectNums: string[] | null, o: { isolation?: 'repeatable read' } = {}): Promise<PlanRow[] | Err> =>
  withSession(u.handle, (tx) => clientOf(tx).query(`SELECT id, depth, from_number, to_number FROM app.move_ledger_account($1, $2, $3, $4::text[])`, [e, a, p, expectNums]).then((r: any) => r.rows), o.isolation ? { isolation: o.isolation } : undefined)
    .then((rows) => rows as PlanRow[], errOf);
/** app.ledger_account_move_plan as `u` (poly_app, under row-level security). */
export const planSql = (u: User, e: string, a: string, p: string): Promise<PlanRow[] | Err> =>
  withSession(u.handle, (tx) => clientOf(tx).query(`SELECT id, depth, from_number, to_number, from_nature, to_nature FROM app.ledger_account_move_plan($1, $2, $3)`, [e, a, p]).then((r: any) => r.rows))
    .then((rows) => rows as PlanRow[], errOf);
export const isErr = (x: unknown): x is Err => !Array.isArray(x);
/** The rows, or fail the test with the refusal. */
export function rowsOk(x: PlanRow[] | Err): PlanRow[] {
  if (isErr(x)) throw new Error(`expected rows, got ${x.code} ${x.message}`);
  return x;
}
/** Assert a refusal: exact SQLSTATE and exact message. */
export function refusedWith(x: PlanRow[] | Err, code: string, message: string | RegExp): void {
  expect(isErr(x), `expected a refusal, got ${JSON.stringify(x)}`).toBe(true);
  const e = x as Err;
  expect(e.code, e.message).toBe(code);
  if (typeof message === 'string') expect(e.message).toBe(message); else expect(e.message).toMatch(message);
}
/** Plan the move, then move with the plan's numbers: the product's two steps at the database. */
export async function planAndMove(u: User, e: string, a: string, p: string): Promise<PlanRow[] | Err> {
  const pl = await planSql(u, e, a, p);
  if (isErr(pl)) return pl;
  return moveSql(u, e, a, p, pl.map((r) => r.to_number));
}

export type Row = { id: string; parent: string | null; number: string; nature: string | null; name: string; key: string | null };
/** Superuser: every account of the entity, by id (the before/after snapshot that shows "nothing changed"). */
export const chartRows = (db: string, e: string): Row[] =>
  must(`SELECT id, coalesce(parent_id::text, ''), number, coalesce(nature_class, ''), name, coalesce(system_key, '') FROM public.ledger_account WHERE entity_id = '${e}' ORDER BY id`, db).rows
    .map(([id, parent, number, nature, name, key]) => ({ id: id!, parent: parent || null, number: number!, nature: nature || null, name: name!, key: key || null }));
export const rowOf = (db: string, id: string): Row => {
  const r = must(`SELECT id, coalesce(parent_id::text, ''), number, coalesce(nature_class, ''), name, coalesce(system_key, '') FROM public.ledger_account WHERE id = '${id}'`, db).rows[0]!;
  return { id: r[0]!, parent: r[1] || null, number: r[2]!, nature: r[3] || null, name: r[4]!, key: r[5] || null };
};

/** The entity's chart in tree order (depth-first, siblings by number in C order) equals its number order (C collation). */
export function expectTextOrderIsTreeOrder(db: string, e: string): void {
  const rows = chartRows(db, e);
  const kids = new Map<string | null, Row[]>();
  for (const r of rows) kids.set(r.parent, [...(kids.get(r.parent) ?? []), r]);
  const byNum = (a: Row, b: Row) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0);
  const tree: string[] = [];
  const walk = (p: string | null) => { for (const c of (kids.get(p) ?? []).sort(byNum)) { tree.push(c.number); walk(c.id); } };
  walk(null);
  expect(tree.length, 'every row reached from a root').toBe(rows.length);
  expect(tree, 'text order = tree order').toEqual([...rows].sort(byNum).map((r) => r.number));
}

const FOUR = /^[1-7][0-9]{3}$/;
const GROUPS = ['income', 'investment_expense', 'deductible_expense', 'living_expense'];
/** P7 (the add's number forms, ARCH §3) for every row without a system key; returns the rows that do not fit. */
export function p7Misfits(db: string, e: string): string[] {
  const rows = chartRows(db, e);
  const by = new Map(rows.map((r) => [r.id, r]));
  const out: string[] = [];
  for (const r of rows) {
    if (r.key !== null || r.parent === null) continue;
    const p = by.get(r.parent)!;
    const pp = p.parent === null ? null : by.get(p.parent)!;
    let ok = r.number.startsWith(`${p.number}-`) && /^[0-9]{3}$/.test(r.number.slice(p.number.length + 1));
    if (!ok && FOUR.test(r.number) && FOUR.test(p.number)) {
      const n = Number(r.number);
      const b = Number(p.number);
      if (p.key !== null && GROUPS.includes(p.key)) ok = n >= b + 50 && n <= b + 950 && (n - b) % 50 === 0;
      else if (pp !== null && pp.key !== null && GROUPS.includes(pp.key)) ok = n >= b + 1 && n <= b + 49;
    }
    if (!ok) out.push(`${r.number} under ${p.number}`);
  }
  return out;
}

/** A hand-added account planted by the superuser under `parent` (class and tag follow the parent's place unless given). */
export const hand = (w: World, parent: string, number: string, o: { cls?: string; tag?: string; nature?: string; contra?: boolean; name?: string } = {}): string =>
  plant(w.db, w.e, { number, parent, cls: o.cls ?? 'asset', tag: o.tag, nature: o.nature, contra: o.contra, name: o.name });
export const keyId = (w: World, key: string): string => acct(w.db, w.e, key).id;
export const writeSeqOf = (db: string, e: string): number => Number(must(`SELECT seq FROM app.entity_write_seq WHERE entity_id = '${e}'`, db).rows[0]![0]);
