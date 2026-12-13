// Linking the fake source and mapping its accounts (K7, K21, K33; RC1). One transaction of the caller's: the connection and its accounts
// are inserted, a 32-byte grant is drawn, hashed and sealed under purpose `job_grant`, and app.mint_job_grant stores them. The linking
// user is the marker's, taken by the database (DEFAULT app.current_user_id()), so no parameter here can name one.
import { createHash, randomBytes } from 'node:crypto';
import { sql, type Tx } from '@poly/db';
import { LedgerInputError, LedgerRefused, mapProviderAccount } from '@poly/ledger';
import { BindingInvalid, PublicKeyInvalid, seal, type Recipient } from '@poly/secrets';
import { discoveredAccounts, type LinkableProviderId } from './adapters.ts';
import { keyState, type KeyState } from './credential-key.ts';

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

/** The recipient key is unset, invalid, unpublished, replaced, retired or refused by seal: the route answers 503 and the transaction rolls back.
 *  `reason` is the published-key state when that is what refused, for web's log only; it never reaches an answer. */
export class LinkUnavailable extends Error {
  reason: Exclude<KeyState, 'ok'> | undefined;
  constructor(reason?: Exclude<KeyState, 'ok'>) {
    super('link_unavailable');
    this.name = 'LinkUnavailable';
    this.reason = reason;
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
const MINT_KEY_REFUSED = 'credential key not published';
const RLS_CONNECTION = 'new row violates row-level security policy for table "provider_connection"';

type Row = Record<string, unknown>;
const toAccount = (r: Row): MappedAccount => ({
  id: r.id as string,
  name: r.name as string,
  numberMask: (r.number_mask as string | null) ?? null,
  tracked: r.tracked as boolean,
  custodialAccountId: (r.custodial_account_id as string | null) ?? null,
});

export async function linkFake(tx: Tx, scope: { entityId: string }, recipient: Recipient, provider: LinkableProviderId): Promise<LinkResult> {
  // §6.1: the key first, as the transaction's first statement and before the step-up: it names nothing of the entity.
  const first = await keyState(tx, recipient);
  if (first !== 'ok') throw new LinkUnavailable(first);
  // RC13: the early 403. The database enforces the same in the INSERT policy and in mint_job_grant.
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
  for (const a of discoveredAccounts(provider)) {
    const r = (await tx.execute(sql`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, number_mask)
      VALUES (${scope.entityId}, ${connectionId}, ${a.ref}, ${a.name}, ${a.numberMask})
      RETURNING id, name, number_mask, tracked, custodial_account_id`)).rows as Row[];
    accounts.push(toAccount(r[0]!));
  }

  // K7: bytes end to end. The grant is never a string, and is zeroed whether the mint succeeds or throws.
  const grant = randomBytes(32);
  try {
    const hash = createHash('sha256').update(grant).digest();
    let sealed;
    try {
      sealed = await seal(grant, { purpose: 'job_grant', connection_id: connectionId, entity_id: scope.entityId, provider }, recipient);
    } catch (e) {
      if (e instanceof BindingInvalid || e instanceof PublicKeyInvalid) throw new LinkUnavailable();
      throw e;
    }
    try {
      await tx.execute(sql`SELECT app.mint_job_grant(${connectionId}, ${hash}, ${Buffer.from(sealed.enc)}, ${Buffer.from(sealed.ciphertext)}, ${sealed.key_id}, ${sealed.alg_version})`);
    } catch (e) {
      // Only this statement's key refusal (a key unpublished or retired between the first check and here); any other error propagates.
      const f = pgFields(e);
      if (f.code === '55000' && f.message === MINT_KEY_REFUSED) throw new LinkUnavailable();
      throw e;
    }
    // A3: the mint's FOR SHARE now holds the row, so a replace cannot commit under this transaction. A replace that committed between the
    // first check and the mint is seen here, and the grant sealed to the old bytes is rolled back with everything else.
    const again = await keyState(tx, recipient);
    if (again !== 'ok') throw new LinkUnavailable(again);
  } finally {
    grant.fill(0);
  }
  return { connection: { id: connectionId, provider: conn.provider as string, sourceType: conn.source_type as string, linkHealth: conn.link_health as string }, accounts };
}

/**
 * Map a provider account to a custodial account (or unmap with null). POLY-220: the one writer is app.map_provider_account (through @poly/ledger), which takes the
 * role, the step-up when the call opens or ends a feed range, and the dates; a map that opens a range names its `feedStart`. A refusal of standing, an unknown
 * account and another entity's custodial account are one `ProviderAccountNotFound`; a stale step-up is `StepUpRequired`; every other refusal is a LedgerInputError.
 */
export async function mapAccount(tx: Tx, providerAccountId: string, change: { custodialAccountId: string | null; feedStart?: string | null }, entityId?: string): Promise<MappedAccount> {
  let entity = entityId;
  if (entity === undefined) {
    const own = (await tx.execute(sql`SELECT entity_id FROM public.provider_account WHERE id = ${providerAccountId}::uuid`)).rows as Row[];
    if (own.length === 0) throw new ProviderAccountNotFound();
    entity = own[0]!.entity_id as string;
  }
  try {
    await mapProviderAccount(tx, entity, providerAccountId, change);
  } catch (e) {
    if (e instanceof LedgerRefused) throw new ProviderAccountNotFound();
    if (e instanceof LedgerInputError && e.code === 'step_up_required') throw new StepUpRequired();
    throw e;
  }
  const rows = (await tx.execute(sql`SELECT id, name, number_mask, tracked, custodial_account_id FROM public.provider_account
    WHERE id = ${providerAccountId}::uuid AND entity_id = ${entity}::uuid`)).rows as Row[];
  if (rows.length === 0) throw new ProviderAccountNotFound();
  return toAccount(rows[0]!);
}
