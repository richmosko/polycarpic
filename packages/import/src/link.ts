// Linking the fake source and mapping its accounts (K7, K21, K33; RC1). One transaction of the caller's: the connection and its accounts
// are inserted, a 32-byte grant is drawn, hashed and sealed under purpose `job_grant`, and app.mint_job_grant stores them. The linking
// user is the marker's, taken by the database (DEFAULT app.current_user_id()), so no parameter here can name one.
import { createHash, randomBytes } from 'node:crypto';
import { sql, type Tx } from '@poly/db';
import { BindingInvalid, PublicKeyInvalid, seal, type Recipient } from '@poly/secrets';
import { FAKE_ACCOUNTS, PERSONAS, personaAccounts } from './adapters.ts';

export interface MappedAccount {
  id: string;
  name: string;
  numberMask: string | null;
  tracked: boolean;
  custodialAccountId: string | null;
}

export interface LinkResult {
  connection: { id: string; provider: string; sourceType: string; linkHealth: string };
  accounts: MappedAccount[];
}

export class ProviderAccountNotFound extends Error {
  constructor() {
    super('provider account not found');
    this.name = 'ProviderAccountNotFound';
  }
}

/** The step-up is stale: the route answers 403 step_up_required. Thrown before any write. */
export class StepUpRequired extends Error {
  constructor() {
    super('step_up_required');
    this.name = 'StepUpRequired';
  }
}

/** The recipient key is unset, invalid, or refused by seal (RC10c): the route answers 503 and the transaction rolls back. */
export class LinkUnavailable extends Error {
  constructor() {
    super('link_unavailable');
    this.name = 'LinkUnavailable';
  }
}

/** The link's own provider_connection INSERT was refused for the caller's standing: a viewer, a non-member or an unknown entity (ruling A1.7). */
export class LinkRefused extends Error {
  constructor() {
    super('link refused');
    this.name = 'LinkRefused';
  }
}

/** The custodial account named by a mapping is another entity's or does not exist (23503 on provider_account_custodial_fk). */
export class MappingTargetNotFound extends Error {
  constructor() {
    super('mapping target not found');
    this.name = 'MappingTargetNotFound';
  }
}

type PgFields = { code?: string; message?: string; constraint?: string };
/** The pg error fields, whether drizzle wrapped the error (its `cause`) or not. */
const pgFields = (e: unknown): PgFields => {
  const o = e as (PgFields & { cause?: PgFields }) | null;
  return o?.cause?.code !== undefined ? o.cause : (o ?? {});
};
const RLS_CONNECTION = 'new row violates row-level security policy for table "provider_connection"';

type Row = Record<string, unknown>;
const toAccount = (r: Row): MappedAccount => ({
  id: r.id as string,
  name: r.name as string,
  numberMask: (r.number_mask as string | null) ?? null,
  tracked: r.tracked as boolean,
  custodialAccountId: (r.custodial_account_id as string | null) ?? null,
});

/** Link a fake source: `fake` (the default) or a registered persona id. An unregistered id is refused before any write. */
export async function linkFake(tx: Tx, scope: { entityId: string }, recipient: Recipient | null, provider: string = 'fake'): Promise<LinkResult> {
  const persona = PERSONAS.get(provider);
  if (provider !== 'fake' && !persona) throw new Error(`no import adapter for provider ${provider}`);
  const accountsToInsert = persona ? personaAccounts(persona) : FAKE_ACCOUNTS;
  // RC13: the early 403, first in the transaction. The database enforces the same in the INSERT policy and in mint_job_grant.
  if ((await tx.execute(sql`SELECT app.recent_auth_ok() AS ok`)).rows[0]?.ok !== true) throw new StepUpRequired();
  // Only this statement's refusals are the caller's standing; any other error, here or later, propagates to a logged 500.
  let conn: Row;
  try {
    conn = (
      (await tx.execute(sql`INSERT INTO public.provider_connection (entity_id, provider, source_type)
        VALUES (${scope.entityId}, ${provider}, 'aggregator') RETURNING id, provider, source_type, link_health`)).rows as Row[]
    )[0]!;
  } catch (e) {
    const f = pgFields(e);
    if ((f.code === '42501' && f.message === RLS_CONNECTION) || (f.code === '23503' && f.constraint === 'provider_connection_entity_id_entity_id_fk')) throw new LinkRefused();
    throw e;
  }
  const connectionId = conn.id as string;

  const accounts: MappedAccount[] = [];
  for (const a of accountsToInsert) {
    const r = (await tx.execute(sql`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, number_mask)
      VALUES (${scope.entityId}, ${connectionId}, ${a.ref}, ${a.name}, ${a.numberMask})
      RETURNING id, name, number_mask, tracked, custodial_account_id`)).rows as Row[];
    accounts.push(toAccount(r[0]!));
  }

  // K7: bytes end to end. The grant is never a string, and is zeroed whether the mint succeeds or throws.
  const grant = randomBytes(32);
  try {
    const hash = createHash('sha256').update(grant).digest();
    // The key is checked after the connection insert, so a viewer or non-member is refused (404) before the box's configuration is told.
    if (recipient === null) throw new LinkUnavailable();
    let sealed;
    try {
      sealed = await seal(grant, { purpose: 'job_grant', connection_id: connectionId, entity_id: scope.entityId, provider }, recipient);
    } catch (e) {
      if (e instanceof BindingInvalid || e instanceof PublicKeyInvalid) throw new LinkUnavailable();
      throw e;
    }
    await tx.execute(sql`SELECT app.mint_job_grant(${connectionId}, ${hash}, ${Buffer.from(sealed.enc)}, ${Buffer.from(sealed.ciphertext)}, ${sealed.key_id}, ${sealed.alg_version})`);
  } finally {
    grant.fill(0);
  }
  return { connection: { id: connectionId, provider: conn.provider as string, sourceType: conn.source_type as string, linkHealth: conn.link_health as string }, accounts };
}

/** Map a provider account to a custodial account (or unmap with null) and set whether it is tracked. A manager's decision (§4.2.1). */
export async function mapAccount(tx: Tx, providerAccountId: string, change: { custodialAccountId: string | null; tracked?: boolean }, entityId?: string): Promise<MappedAccount> {
  let rows: Row[];
  try {
    rows = (await tx.execute(sql`UPDATE public.provider_account
        SET custodial_account_id = ${change.custodialAccountId}, tracked = COALESCE(${change.tracked ?? null}::boolean, tracked)
      WHERE id = ${providerAccountId} AND (${entityId ?? null}::uuid IS NULL OR entity_id = ${entityId ?? null}::uuid) RETURNING id, name, number_mask, tracked, custodial_account_id`)).rows as Row[];
  } catch (e) {
    const f = pgFields(e);
    if (f.code === '23503' && f.constraint === 'provider_account_custodial_fk') throw new MappingTargetNotFound();
    throw e;
  }
  if (rows.length === 0) throw new ProviderAccountNotFound();
  return toAccount(rows[0]!);
}
