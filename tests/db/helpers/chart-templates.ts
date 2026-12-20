// POLY-209d test seam (process/cairn/reviews/POLY-209/test-seam.md): the approved template rows, read from template-rows.md
// (approved @ f78bc359), never from literals; the label rows and counts the ruling writes (§1.2, §1.3); and the product
// entry points (createEntity of @poly/tenancy, copyChart of @poly/ledger) through a real poly_app session.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LedgerFx, Tx } from './ledger';

export type TplRow = { number: string; name: string; parent: string; cls: string; side: string; contra: boolean; tag: string };
export type TplKey = 'trust' | 'corporation';

const CLASS_BY_DIGIT: Record<string, string> = { '1': 'asset', '2': 'liability', '3': 'equity', '4': 'income', '5': 'expense', '6': 'expense', '7': 'expense' };
/** The class's own side; a contra row takes the other (template-rows.md "How to read"). */
export const sideOf = (cls: string, contra: boolean): string => ((cls === 'asset' || cls === 'expense') !== contra ? 'debit' : 'credit');

/**
 * Parse `## TRUST` / `## CORPORATION` of template-rows.md. A row is `| NNNN | name | parent | [class |] contra | tag | …`;
 * the Corporation balance-sheet table carries a class column, which is read and must agree with the first digit.
 */
/** POLY-243 K8: the approved file's parent 5000 is the investment group, which 0067 renumbers 5010 (its categories keep their numbers). */
const groupParent = (p: string): string => (p === '5000' ? '5010' : p);
export function templateFile(key: TplKey): TplRow[] {
  const text = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../process/cairn/reviews/POLY-209/template-rows.md'), 'utf8');
  const want = key === 'trust' ? 'TRUST' : 'CORPORATION';
  const out: TplRow[] = [];
  let on = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) { on = line.startsWith(`## ${want}:`); continue; }
    if (!on || !/^\| \d{4} \|/.test(line)) continue;
    const c = line.split('|').slice(1, -1).map((s) => s.trim());
    const hasClass = c.length >= 8;
    const [number, name, parentCell] = c as [string, string, string];
    const contraCell = c[hasClass ? 4 : 3]!;
    const tagCell = c[hasClass ? 5 : 4]!;
    const cls = CLASS_BY_DIGIT[number[0]!]!;
    if (hasClass && !c[3]!.startsWith(cls)) throw new Error(`template-rows.md ${key} ${number}: class cell "${c[3]}" is not ${cls}`);
    const contra = /\byes\b/.test(contraCell);
    if (!contra && contraCell !== 'no') throw new Error(`template-rows.md ${key} ${number}: contra cell "${contraCell}"`);
    out.push({ number, name, parent: groupParent(/^(\d{4})/.exec(parentCell)![1]!), cls, side: sideOf(cls, contra), contra, tag: tagCell === '—' ? '' : tagCell });
  }
  return out.sort((a, b) => (a.number < b.number ? -1 : 1));
}

/** Ruling §1.2: the counts the approval states (Trust 55, Corporation 70) and the contra rows. */
export const TPL_COUNT: Record<TplKey, number> = { trust: 55, corporation: 70 };
export const TPL_CONTRA: Record<TplKey, string[]> = { trust: ['3400'], corporation: ['1605', '3500', '4315'] };
/** Ruling §1.3: Corporation's label rows, by base system_key: [number, name, class, side]. */
export const CORP_LABELS: Record<string, [string, string]> = {
  investment_expense: ['5010', 'Operating expenses'], // POLY-243 K8: the label row moves with the group
  deductible_expense: ['6000', 'Deductible contributions'],
  living_expense: ['7000', 'Non-deductible expenses'],
};
/** The base names every other template keeps: POLY-243 K7 (Decision 3B) shortened 0050's names. */
export const BASE_GROUP_NAMES: Record<string, string> = {
  investment_expense: 'Investment expenses',
  deductible_expense: 'Deductible expenses',
  living_expense: 'Non-deductible expenses',
};
/** design point 5 / template-rows.md "New tags needed": the 17 codes and the group each joins. */
export const NEW_TAGS: Record<string, string> = {
  fiduciary_fee: 'investment_expense', professional_fees: 'investment_expense', cost_of_goods: 'investment_expense', compensation: 'investment_expense',
  officer_compensation: 'investment_expense', repairs_expense: 'investment_expense', bad_debt: 'investment_expense', rent_expense: 'investment_expense',
  taxes_licenses: 'investment_expense', business_interest: 'investment_expense', depreciation: 'investment_expense', advertising: 'investment_expense',
  employee_benefits: 'investment_expense', meals_50: 'investment_expense', pension_plan: 'investment_expense', amortization: 'investment_expense',
  section_1231: 'income',
};

const CLASSIFICATION: Record<string, string> = { person: 'individual', household: 'parent_joint_filers', trust: 'trust_grantor', business: 'business_c_corp', holding: 'parent_pass_through' };
let made = 0;
/** A unique, letters-and-dashes name (a digit-free tail keeps getByText and name checks exact). */
export const tplName = (stem: string): string => `${stem} ${'abcdefghijklmnopqrstuvwxyz'[made % 26]}${String.fromCharCode(97 + Math.floor(made++ / 26) % 26)}${Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6)}`;

/** createEntity of @poly/tenancy as `uid` (poly_app, the product path), with an optional chart choice (ruling §2). */
export async function createAs(f: LedgerFx, uid: string, type: string, chart?: { template: string }, name = tplName(`qa-tpl-${type}`)): Promise<string> {
  const T: any = await import('../../../packages/tenancy/src/index.ts');
  return (await f.tenant(uid, (tx: Tx) => T.createEntity(tx, { name, type, tax: CLASSIFICATION[type], ...(chart ? { chart } : {}) }))).id as string;
}

/** copyChart of @poly/ledger as `uid` (test-seam.md): the whole copy in one session transaction. */
export async function copyAs(f: LedgerFx, uid: string, type: string, copyFrom: string, name = tplName(`qa-copy-${type}`)): Promise<{ id: string; categories: number; others: number }> {
  const L: any = await import('../../../packages/ledger/src/index.ts');
  return f.tenant(uid, (tx: Tx) => L.copyChart(tx, { name, type, tax: CLASSIFICATION[type], copyFrom }));
}

/** The LedgerInputError a call ends in ({ code, row? }), or null when it succeeds. A database error is rethrown. */
export async function ledgerRefusal(p: Promise<unknown>): Promise<{ code: string; row?: { number: string; name: string; reason: string } } | null> {
  try { await p; return null; } catch (x: any) {
    if (x?.code && !/^[0-9A-Z]{5}$/.test(x.code)) return { code: x.code as string, ...(x.row ? { row: x.row } : {}) };
    throw x;
  }
}
