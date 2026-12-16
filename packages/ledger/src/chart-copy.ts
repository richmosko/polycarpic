// Chart templates and the copy of another entity's chart at setup (POLY-209 ruling §2, §4; Addenda 1 and 2; seceng-209-read.md W5, W6). Every
// function runs on the caller's transaction as the signed-in user (poly_app), under row-level security: the source is read only as the caller
// may read it, never through a definer. The copy writes through the chart's own commands, so the shape guard and P7 judge every row.
import { sql, type Tx } from '@poly/db';
import { createEntity, type ChartTemplateKey, type CreatableType, type TaxClassification } from '@poly/tenancy';
import { createAccountAt, removeAccount, renameAccount } from './chart.ts';
import { COPY_ROW_CAP, type AccountClass, type ChartPreview, type ChartPreviewRow, type ChartTemplateOption, type CopyRowReason, type CopySource } from './chart-types.ts';
import { LedgerInputError, LedgerRefused } from './errors.ts';

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
/** The chooser's order (test-seam.md): the four built-in templates. */
const TEMPLATE_ORDER: readonly ChartTemplateKey[] = ['person', 'trust', 'corporation', 'bare'];
const isCategory = (cls: string): boolean => cls === 'income' || cls === 'expense';

/** The four built-in templates with what each adds beyond base and the types that preselect it. Label rows (a base system_key) are not counted. */
export async function chartTemplates(tx: Tx): Promise<ChartTemplateOption[]> {
  const counts = await tx.execute<{ key: string; categories: number; others: number; equity: number }>(sql`
    SELECT c.key,
           count(x.number) FILTER (WHERE x.class IN ('income', 'expense'))::int AS categories,
           count(x.number) FILTER (WHERE x.class NOT IN ('income', 'expense'))::int AS others,
           count(x.number) FILTER (WHERE x.class = 'equity')::int AS equity
      FROM public.chart_template c
      LEFT JOIN public.chart_template_account x ON x.template_key = c.key AND x.system_key IS NULL
     GROUP BY c.key`);
  const map = await tx.execute<{ system_key: string; template_key: string }>(sql`SELECT system_key, template_key FROM public.chart_template_for_type`);
  const byKey = new Map(counts.rows.map((r) => [r.key, r]));
  return TEMPLATE_ORDER.map((key) => ({
    key,
    categories: byKey.get(key)?.categories ?? 0,
    others: byKey.get(key)?.others ?? 0,
    suggests: map.rows.filter((m) => m.template_key === key).map((m) => m.system_key).sort(),
    othersEquity: (byKey.get(key)?.others ?? 0) > 0 && byKey.get(key)?.others === byKey.get(key)?.equity,
  }));
}

type PreviewSource = { number: string; name: string; parent: string | null; class: AccountClass; contra: boolean; tax_tag: string | null; system: boolean };
/** Flat in number order, each row's depth from its root; a row whose parent is not in the list sits at depth 0. */
function preview(rows: PreviewSource[]): ChartPreview {
  const byNumber = new Map(rows.map((r) => [r.number, r]));
  const depthOf = (r: PreviewSource): number => {
    let d = 0;
    for (let p = r.parent; p !== null && byNumber.has(p) && d < 12; p = byNumber.get(p)!.parent) d++;
    return d;
  };
  const out: ChartPreviewRow[] = [...rows]
    .sort((a, b) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0))
    .map((r) => ({ number: r.number, name: r.name, depth: depthOf(r), class: r.class, contra: r.contra, taxTag: r.tax_tag, system: r.system }));
  const own = rows.filter((r) => !r.system);
  return { rows: out, categories: own.filter((r) => isCategory(r.class)).length, others: own.filter((r) => !isCategory(r.class)).length };
}

/** Preview of a built-in template: base (its group rows named by the template's label rows) and the template's rows. */
export async function templateRows(tx: Tx, key: ChartTemplateKey): Promise<ChartPreview> {
  if (!TEMPLATE_ORDER.includes(key)) throw new LedgerInputError('invalid', 'not a chart template');
  const res = await tx.execute<PreviewSource>(sql`
    SELECT b.number, coalesce(l.name, b.name) AS name, b.parent_number AS parent, b.class, b.contra, b.tax_tag, true AS system
      FROM public.chart_template_account b
      LEFT JOIN public.chart_template_account l ON l.template_key = ${key} AND l.system_key = b.system_key
     WHERE b.template_key = 'base'
    UNION ALL
    SELECT x.number, x.name, x.parent_number, x.class, x.contra, x.tax_tag, false
      FROM public.chart_template_account x
     WHERE x.template_key = ${key} AND x.system_key IS NULL`);
  return preview(res.rows);
}

/**
 * Copyable (ruling §2 step 4, Addendum 8), for a child `c` of `t` in a recursive walk: its own terms (no system_key, no custodial account,
 * active, not under legacy_expenses) and a parent that is a system row or itself copyable. An active row under an inactive one is reachable
 * (reactivation does not check the parent), so the parent term is needed. One expression, read by copyChart, copySources and copyPreview.
 */
const COPYABLE = sql`(c.system_key IS NULL AND c.custodial_account_id IS NULL AND c.inactive_at IS NULL
  AND NOT (t.legacy OR coalesce(c.system_key = 'legacy_expenses', false)) AND (t.system_key IS NOT NULL OR t.copyable))`;

/** Every account of an entity with its parent's number and whether it is copyable. */
type SourceRow = {
  id: string;
  number: string;
  name: string;
  parent_id: string | null;
  parent_number: string | null;
  parent_key: string | null;
  class: AccountClass;
  contra: boolean;
  tax_tag: string | null;
  system_key: string | null;
  depth: number;
  copyable: boolean;
};
const accountsOf = async (tx: Tx, entityId: string): Promise<SourceRow[]> =>
  (await tx.execute<SourceRow>(sql`
    WITH RECURSIVE t AS (
      SELECT a.id, a.number, a.name, a.parent_id, NULL::text AS parent_number, NULL::text AS parent_key, a.class, a.contra, a.tax_tag, a.system_key,
             0 AS depth, coalesce(a.system_key = 'legacy_expenses', false) AS legacy, false AS copyable
        FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.parent_id IS NULL
      UNION ALL
      SELECT c.id, c.number, c.name, c.parent_id, t.number, t.system_key, c.class, c.contra, c.tax_tag, c.system_key,
             t.depth + 1, t.legacy OR coalesce(c.system_key = 'legacy_expenses', false), ${COPYABLE}
        FROM public.ledger_account c JOIN t ON c.parent_id = t.id WHERE c.entity_id = ${entityId}::uuid AND t.depth < 12)
    SELECT id, number, name, parent_id, parent_number, parent_key, class, contra, tax_tag, system_key, depth, copyable
      FROM t ORDER BY depth, number COLLATE "C"`)).rows;

/** The source's effective template (§1.4) when the caller manages it and it is not purged; anything else is the one `copy_source` refusal. */
async function sourceTemplate(tx: Tx, sourceId: string): Promise<ChartTemplateKey> {
  if (typeof sourceId !== 'string' || !UUID.test(sourceId)) throw new LedgerInputError('copy_source', 'not a source the caller manages');
  const res = await tx.execute<{ template: ChartTemplateKey }>(sql`
    SELECT coalesce(e.chart_template, (SELECT m.template_key FROM public.entity_type t JOIN public.chart_template_for_type m ON m.system_key = t.system_key
                                        WHERE t.id = e.type_id), 'bare') AS template
      FROM public.entity e
     WHERE e.id = ${sourceId}::uuid AND e.purged_at IS NULL AND coalesce(app.has_role(e.id, 'manager'), false)`);
  const row = res.rows[0];
  if (!row) throw new LedgerInputError('copy_source', 'not a source the caller manages');
  return row.template;
}

/** Copy Preview (ruling §2): the source's chart as the copy gives it, its system rows and its copyable rows. Refusal as the copy's (`copy_source`). */
export async function copyPreview(tx: Tx, sourceId: string): Promise<ChartPreview> {
  await sourceTemplate(tx, sourceId);
  const base = new Set((await tx.execute<{ system_key: string }>(sql`SELECT system_key FROM public.chart_template_account WHERE template_key = 'base'`)).rows.map((r) => r.system_key));
  const rows = (await accountsOf(tx, sourceId.toLowerCase())).filter((r) => r.copyable || (r.system_key !== null && base.has(r.system_key)));
  return preview(rows.map((r) => ({ number: r.number, name: r.name, parent: r.parent_number, class: r.class, contra: r.contra, tax_tag: r.tax_tag, system: !r.copyable })));
}

/** The entities whose chart the caller may copy: manager or owner, not purged, with their copyable counts (a zero total included). */
export async function copySources(tx: Tx): Promise<CopySource[]> {
  const res = await tx.execute<{ id: string; name: string; type: string | null; categories: number; others: number }>(sql`
    WITH RECURSIVE src AS (
      SELECT e.id, e.name, t.system_key AS type FROM public.entity e LEFT JOIN public.entity_type t ON t.id = e.type_id
       WHERE e.purged_at IS NULL AND coalesce(app.has_role(e.id, 'manager'), false)),
    t AS (
      SELECT a.entity_id, a.id, a.class, a.system_key, 0 AS depth, coalesce(a.system_key = 'legacy_expenses', false) AS legacy, false AS copyable
        FROM public.ledger_account a JOIN src ON a.entity_id = src.id WHERE a.parent_id IS NULL
      UNION ALL
      SELECT c.entity_id, c.id, c.class, c.system_key, t.depth + 1, t.legacy OR coalesce(c.system_key = 'legacy_expenses', false), ${COPYABLE}
        FROM public.ledger_account c JOIN t ON c.entity_id = t.entity_id AND c.parent_id = t.id WHERE t.depth < 12)
    SELECT src.id, src.name, src.type,
           count(t.id) FILTER (WHERE t.class IN ('income', 'expense'))::int AS categories,
           count(t.id) FILTER (WHERE t.class NOT IN ('income', 'expense'))::int AS others
      FROM src LEFT JOIN t ON t.entity_id = src.id AND t.copyable
     GROUP BY src.id, src.name, src.type
     ORDER BY src.name, src.id`);
  return res.rows;
}

const REASONS: Partial<Record<string, CopyRowReason>> = { bad_number: 'bad_number', duplicate: 'duplicate', bad_name: 'bad_name' };
/** Addendum 6: the database refusals a row can meet (a CHECK or the guard, a unique key, a privilege), found on the cause chain. */
const REFUSAL_STATES = ['23514', '23505', '42501'];
function refusalState(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x && typeof x === 'object' && i < 5; x = (x as { cause?: unknown }).cause, i++) {
    const code = (x as { code?: unknown }).code;
    if (typeof code === 'string' && REFUSAL_STATES.includes(code)) return true;
  }
  return false;
}
/**
 * A refusal while one source row is made becomes `copy_row` naming that row (W6: a row of the source the caller manages, never another's).
 * Only refusals (Addendum 6): a LedgerInputError (its code mapped, else `other`), a LedgerRefused, or 23514, 23505, 42501. Anything else (a
 * serialization failure, a deadlock, a lost connection, a bug) is rethrown as it came.
 */
async function asRow<T>(r: SourceRow, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (!(e instanceof LedgerInputError || e instanceof LedgerRefused || refusalState(e))) throw e;
    const reason = (e instanceof LedgerInputError && REASONS[e.code]) || 'other';
    throw new LedgerInputError('copy_row', `${r.number} could not be copied: ${reason}`, { row: { number: r.number, name: r.name, reason } });
  }
}

/**
 * Create an entity whose chart is a copy of `copyFrom`'s (ruling §2 steps 1 to 6), all in the caller's transaction: the source check, the cap,
 * the entity on the source's effective template, then the target's template rows matched to the source's copyable rows. Unmatched target rows
 * are removed deepest first; source rows are walked in depth order, a matched row renamed, an unmatched one created with its number. The
 * copy never changes a row's contra flag. Any refusal throws, and the caller's transaction rolls the whole creation back.
 */
export async function copyChart(
  tx: Tx,
  i: { name: string; type: CreatableType; tax: TaxClassification; copyFrom: string },
): Promise<{ id: string; categories: number; others: number }> {
  const template = await sourceTemplate(tx, i.copyFrom);
  const sourceId = i.copyFrom.toLowerCase();
  const source = await accountsOf(tx, sourceId);
  const wanted = source.filter((r) => r.copyable);
  if (wanted.length > COPY_ROW_CAP) throw new LedgerInputError('copy_too_large', `a copy takes at most ${COPY_ROW_CAP} accounts`, { cap: COPY_ROW_CAP });

  const { id } = await createEntity(tx, { name: i.name, type: i.type, tax: i.tax, chart: { template } });
  const target = await accountsOf(tx, id);

  // Step 4: a target row of the chart's own making matches a copyable source row on number, parent number, tag and contra, under a system row
  // or a matched row. Rows come in depth order, so a parent is decided before its children.
  const srcByNumber = new Map(wanted.map((r) => [r.number, r]));
  const matched = new Set<string>();
  const targetById = new Map(target.map((r) => [r.id, r]));
  for (const t of target) {
    if (t.system_key !== null) continue;
    const s = srcByNumber.get(t.number);
    const parent = t.parent_id === null ? undefined : targetById.get(t.parent_id);
    const parentOk = parent !== undefined && (parent.system_key !== null || matched.has(parent.number));
    if (s && parentOk && s.parent_number === t.parent_number && s.tax_tag === t.tax_tag && s.contra === t.contra) matched.add(t.number);
  }

  // Step 5(a): every unmatched row of the target's own making, deepest first. None has a matched row under it.
  const unmatched = target.filter((t) => t.system_key === null && !matched.has(t.number)).sort((a, b) => b.depth - a.depth);
  for (const t of unmatched) {
    const s = srcByNumber.get(t.number);
    await asRow(s ?? t, () => removeAccount(tx, id, t.id));
  }

  // Step 5(b): the source rows in depth order. A parent maps to the target row with the same system_key, or the same number.
  const bySystemKey = new Map(target.filter((t) => t.system_key !== null).map((t) => [t.system_key!, t.id]));
  const byNumber = new Map(target.filter((t) => matched.has(t.number) || t.system_key !== null).map((t) => [t.number, t]));
  for (const s of wanted) {
    const mine = matched.has(s.number) ? byNumber.get(s.number) : undefined;
    if (mine) {
      if (mine.name !== s.name) await asRow(s, () => renameAccount(tx, id, mine.id, s.name));
      continue;
    }
    const parentId = (s.parent_key !== null ? bySystemKey.get(s.parent_key) : undefined) ?? (s.parent_number !== null ? byNumber.get(s.parent_number)?.id : undefined);
    const made = await asRow(s, async () => {
      if (parentId === undefined) throw new Error('no parent in the target');
      return createAccountAt(tx, id, { parentId, name: s.name, number: s.number, ...(s.tax_tag !== null ? { taxTag: s.tax_tag } : {}), contra: s.contra });
    });
    byNumber.set(s.number, { ...s, id: made.id });
  }
  return { id, categories: wanted.filter((r) => isCategory(r.class)).length, others: wanted.filter((r) => !isCategory(r.class)).length };
}
