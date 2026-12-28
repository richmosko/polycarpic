// Entities and their members (POLY-129 Part 1, ruling R2; seceng S1-S12). Runs SQL through the caller's transaction, as poly_app
// with the session marker: the database's policies and triggers decide who may write, and these commands name their refusals.
import { sql, type Tx } from '@poly/db';
import type { TaxClassification } from './index.ts';

/** The system types a user may create (DECISIONS 2026-12-01). */
export const CREATABLE_TYPES = ['person', 'trust', 'business', 'household', 'holding'] as const;
export type CreatableType = (typeof CREATABLE_TYPES)[number];

/** POLY-209 ruling §2: the templates a new entity may name (any type may take any of them). `base` is every chart's own part, never a choice. */
export const CHART_TEMPLATES = ['person', 'trust', 'corporation', 'bare'] as const;
export type ChartTemplateKey = (typeof CHART_TEMPLATES)[number];
/** The chart a new entity starts with: a named template. Absent: the type's template (entity.chart_template NULL). */
export type ChartChoice = { template: ChartTemplateKey };

/** The tax classifications each creatable type offers; the database's entity trigger admits no other. */
export const TAX_BY_TYPE: Record<CreatableType, readonly [TaxClassification, ...TaxClassification[]]> = {
  person: ['individual'],
  trust: ['trust_grantor', 'trust_non_grantor'],
  business: ['business_pass_through', 'business_c_corp'],
  household: ['parent_joint_filers', 'parent_pass_through'],
  holding: ['parent_pass_through'],
};

export type Role = 'viewer' | 'manager' | 'owner';
/** The roles Part 1 can lower a member to: a raise is an offer the member accepts (POLY-174). */
export type LowerRole = 'viewer' | 'manager';

export interface EntitySummary {
  id: string;
  name: string;
  /** The system type's key; null for a user's own type. */
  type: string | null;
  taxClassification: TaxClassification;
  /** The caller's role. */
  role: Role;
  /** The caller founded it. */
  founder: boolean;
  /** The caller's own Person: its self user, and nothing else (never the type, an owner seat or the founder). */
  ownPerson: boolean;
  ownerCount: number;
}

export interface EntityMember {
  entityId: string;
  /** Null on another member's row when the caller is a viewer (POLY-198). */
  userId: string | null;
  name: string;
  role: Role;
  founder: boolean;
  me: boolean;
}

export type EntityRefusal = 'invalid' | 'second_step_required' | 'not_found' | 'name_taken' | 'multi_owner' | 'founder' | 'last_owner';

export class EntityRefused extends Error {
  readonly code: EntityRefusal;
  constructor(code: EntityRefusal) {
    super(code);
    this.name = 'EntityRefused';
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PgLike {
  code?: string;
  message?: string;
  cause?: unknown;
}
/** Drizzle may wrap the pg error: walk .cause for the one carrying the code. */
function pgError(e: unknown): PgLike | null {
  for (let cur: unknown = e, n = 0; cur && typeof cur === 'object' && n < 5; cur = (cur as PgLike).cause, n++) {
    if (typeof (cur as PgLike).code === 'string') return cur as PgLike;
  }
  return null;
}

// A refusal is named by SQLSTATE AND message; anything else is thrown as it came.
type Rule = readonly [sqlstate: string, message: RegExp, refusal: EntityRefusal];
const CREATE_RULES: readonly Rule[] = [
  ['42501', /^second_step_required$/, 'second_step_required'],
  // The entity trigger and the table's checks: a classification the type does not admit, among others.
  ['23514', /./, 'invalid'],
];
const MEMBER_RULES: readonly Rule[] = [
  ['42501', /change through the governance path/, 'multi_owner'],
  ['23514', /^the founding owner must hold owner$/, 'founder'],
  ['23514', /^an entity keeps at least one owner$/, 'last_owner'],
];
function named(e: unknown, rules: readonly Rule[]): unknown {
  const p = pgError(e);
  const hit = p && rules.find(([code, message]) => p.code === code && message.test(p.message ?? ''));
  return hit ? new EntityRefused(hit[2]) : e;
}

/** One row per membership of the caller, their own Person first, then by name. */
export async function listMyEntities(tx: Tx): Promise<EntitySummary[]> {
  const r = await tx.execute<{
    id: string;
    name: string;
    type: string | null;
    tax_classification: TaxClassification;
    role: Role;
    founder: boolean;
    own_person: boolean;
    owner_count: number;
  }>(sql`
    SELECT e.id, e.name, t.system_key AS type, e.tax_classification, m.role,
           coalesce(e.founding_owner_user_id = m.user_id, false) AS founder,
           coalesce(e.self_user_id = m.user_id, false) AS own_person,
           app.owner_count(e.id) AS owner_count
    FROM public.entity e
    JOIN public.membership m ON m.entity_id = e.id AND m.user_id = app.current_user_id()
    JOIN public.entity_type t ON t.id = e.type_id
    WHERE e.purged_at IS NULL
    ORDER BY own_person DESC, pg_catalog.lower(e.name), e.id`);
  return r.rows.map((x) => ({
    id: x.id,
    name: x.name,
    type: x.type,
    taxClassification: x.tax_classification,
    role: x.role,
    founder: x.founder,
    ownPerson: x.own_person,
    ownerCount: x.owner_count,
  }));
}

/** The members the caller may see (app.my_entity_members), of one entity when `entityId` (a uuid) is given: every seated member of an entity, a viewer included, sees its seated members (POLY-198). A viewer gets the user id of their own row alone: `userId` is null on every other row they read. */
export async function myEntityMembers(tx: Tx, entityId?: string): Promise<EntityMember[]> {
  const r = await tx.execute<{ entity_id: string; user_id: string | null; name: string; role: Role; founder: boolean; me: boolean }>(
    entityId === undefined
      ? sql`SELECT entity_id, CASE WHEN user_id = app.current_user_id() OR app.has_role(entity_id, 'manager') THEN user_id END AS user_id, name, role, founder, user_id = app.current_user_id() AS me FROM app.my_entity_members()`
      : sql`SELECT entity_id, CASE WHEN user_id = app.current_user_id() OR app.has_role(entity_id, 'manager') THEN user_id END AS user_id, name, role, founder, user_id = app.current_user_id() AS me FROM app.my_entity_members() WHERE entity_id = ${entityId}::uuid`,
  );
  return r.rows.map((x) => ({ entityId: x.entity_id, userId: x.user_id, name: x.name, role: x.role, founder: x.founder, me: x.me }));
}

/**
 * Creates a shared entity: the caller becomes its founder and owner (the database's triggers), which needs a second step. It sets
 * no self_user_id: a created Person is not the caller's own Person. The name must differ from every entity the caller holds a
 * role on; the check reads no other entity, and two concurrent creates may both pass it (accepted, R2).
 */
export async function createEntity(tx: Tx, args: { name: string; type: CreatableType; tax: TaxClassification; chart?: ChartChoice }): Promise<{ id: string }> {
  // POLY-209 §2: a key outside the four never reaches the INSERT (the CHECK and the foreign key would refuse it there too).
  const template = args.chart === undefined ? null : args.chart.template;
  if (template !== null && !(CHART_TEMPLATES as readonly string[]).includes(template)) throw new EntityRefused('invalid');
  const taken = await tx.execute(sql`
    SELECT 1 FROM public.entity e
    JOIN public.membership m ON m.entity_id = e.id AND m.user_id = app.current_user_id()
    WHERE e.purged_at IS NULL AND pg_catalog.lower(pg_catalog.btrim(e.name)) = pg_catalog.lower(pg_catalog.btrim(${args.name}::text))
    LIMIT 1`);
  if (taken.rows.length > 0) throw new EntityRefused('name_taken');
  try {
    // No RETURNING, for provisionPerson's reason: the new row's SELECT policy cannot see the AFTER trigger's membership.
    await tx.execute(sql`
      INSERT INTO public.entity (type_id, name, tax_classification, chart_template)
      SELECT t.id, ${args.name}::text, ${args.tax}::text, ${template}::text FROM public.entity_type t WHERE t.system_key = ${args.type}::text`);
  } catch (e) {
    throw named(e, CREATE_RULES);
  }
  // now() is the transaction's time: only a row this transaction wrote carries it.
  const r = await tx.execute<{ id: string }>(sql`
    SELECT id FROM public.entity
    WHERE founding_owner_user_id = app.current_user_id() AND self_user_id IS NULL
      AND created_at = pg_catalog.now() AND name = ${args.name}::text`);
  const row = r.rows[0];
  if (!row || r.rows.length !== 1) throw new Error('createEntity: the new entity is not the one row read back');
  return { id: row.id };
}

// An id that is not a uuid names nothing: not_found, never a 500 from the ::uuid cast (S8).
function assertIds(...ids: string[]): void {
  if (!ids.every((id) => typeof id === 'string' && UUID.test(id))) throw new EntityRefused('not_found');
}

/**
 * The founder rule is a deferred trigger, which would otherwise refuse at COMMIT, outside the command; made immediate, it
 * refuses here and is named like the others.
 */
async function memberWrite(tx: Tx, write: () => Promise<number>): Promise<void> {
  let rows: number;
  try {
    rows = await write();
    await tx.execute(sql`SET CONSTRAINTS public.membership_91_founder_holds_owner IMMEDIATE`);
  } catch (e) {
    throw named(e, MEMBER_RULES);
  }
  // Nothing written: no such member, not an owner (the policy), a raise or the same role, or the caller's own row.
  if (rows === 0) throw new EntityRefused('not_found');
}

/** An owner lowers another member's role. Lower only: the WHERE writes no raise and never the caller's own row (S1). */
export async function lowerMember(tx: Tx, args: { entity: string; user: string; role: LowerRole }): Promise<void> {
  assertIds(args.entity, args.user);
  await memberWrite(tx, async () => {
    const r = await tx.execute(sql`
      UPDATE public.membership SET role = ${args.role}::text
      WHERE entity_id = ${args.entity}::uuid AND user_id = ${args.user}::uuid AND user_id <> app.current_user_id()
        AND pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], role)
            > pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], ${args.role}::text)`);
    return r.rowCount ?? 0;
  });
}

/** An owner removes another member. */
export async function removeMember(tx: Tx, args: { entity: string; user: string }): Promise<void> {
  assertIds(args.entity, args.user);
  await memberWrite(tx, async () => {
    const r = await tx.execute(sql`
      DELETE FROM public.membership
      WHERE entity_id = ${args.entity}::uuid AND user_id = ${args.user}::uuid AND user_id <> app.current_user_id()`);
    return r.rowCount ?? 0;
  });
}
