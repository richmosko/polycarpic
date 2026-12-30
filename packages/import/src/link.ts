// Linking the fake source and mapping its accounts (K7, K21, K33; RC1). One transaction of the caller's: the connection and its accounts
// are inserted, a 32-byte grant is drawn, hashed and sealed under purpose `job_grant`, and app.mint_job_grant stores them. The linking
// user is the marker's, taken by the database (DEFAULT app.current_user_id()), so no parameter here can name one.
import { createHash, randomBytes } from 'node:crypto';
import { sql, type Tx } from '@poly/db';
import { BindingInvalid, PublicKeyInvalid, seal, type Recipient } from '@poly/secrets';
import type { ProviderAccountInfo, ProviderAccountType } from './adapter.ts';
import { discoveredAccounts, providerHistoryDays, type LinkableProviderId } from './adapters.ts';
import { keyState, type KeyState } from './credential-key.ts';

export interface MappedAccount {
  id: string;
  name: string;
  numberMask: string | null;
  tracked: boolean;
  custodialAccountId: string | null;
  /** POLY-253: the type the provider reported, one of the five, else null. */
  accountType: ProviderAccountType | null;
  /** POLY-253: the institution the provider named, cleaned and bounded; null when it named none. */
  institutionName: string | null;
  /** POLY-253: the feed start the account's first import reads from, while that import has not finished; else null. */
  historyFrom: string | null;
  /** POLY-220 (ruling §4): the posted date of the account's latest raw row of any status, null when it has none. Set by the connections read only. */
  lastRow?: string | null;
}

export interface LinkResult {
  connection: { id: string; provider: string; sourceType: string; linkHealth: string; historyDays: number | null };
  accounts: MappedAccount[];
}

const PROVIDER_ACCOUNT_TYPES: readonly ProviderAccountType[] = ['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card'];
/** The characters the custodial create body refuses in its text (apps/web schemas.ts `custodialText`), and lone surrogates, which no column stores. */
const INSTITUTION_REFUSED = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180d\u180e\u180f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff9-\ufffb\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]|\p{Cs}/gu;
/** POLY-313: U+FE0F where that body refuses it; each match keeps the character before the mark and drops the mark. */
const INSTITUTION_BARE_MARK = /(^|[^0-9#*\u00a9\u00ae\u203c\u2049\u2122\u2139\u2194-\u2199\u21a9-\u21aa\u2328\u23cf\u23ed-\u23ef\u23f1-\u23f2\u23f8-\u23fa\u24c2\u25aa-\u25ab\u25b6\u25c0\u25fb-\u25fc\u2600-\u2604\u260e\u2611\u2618\u261d\u2620\u2622-\u2623\u2626\u262a\u262e-\u262f\u2638-\u263a\u2640\u2642\u265f-\u2660\u2663\u2665-\u2666\u2668\u267b\u267e\u2692\u2694-\u2697\u2699\u269b-\u269c\u26a0\u26a7\u26b0-\u26b1\u26c8\u26cf\u26d1\u26d3\u26e9\u26f0-\u26f1\u26f4\u26f7-\u26f9\u2702\u2708-\u2709\u270c-\u270d\u270f\u2712\u2714\u2716\u271d\u2721\u2733-\u2734\u2744\u2747\u2763-\u2764\u27a1\u2934-\u2935\u2b05-\u2b07\u3030\u303d\u3297\u3299\u{1f170}-\u{1f171}\u{1f17e}-\u{1f17f}\u{1f202}\u{1f237}\u{1f321}\u{1f324}-\u{1f32c}\u{1f336}\u{1f37d}\u{1f396}-\u{1f397}\u{1f399}-\u{1f39b}\u{1f39e}-\u{1f39f}\u{1f3cb}-\u{1f3ce}\u{1f3d4}-\u{1f3df}\u{1f3f3}\u{1f3f5}\u{1f3f7}\u{1f43f}\u{1f441}\u{1f4fd}\u{1f549}-\u{1f54a}\u{1f56f}-\u{1f570}\u{1f573}-\u{1f579}\u{1f587}\u{1f58a}-\u{1f58d}\u{1f590}\u{1f5a5}\u{1f5a8}\u{1f5b1}-\u{1f5b2}\u{1f5bc}\u{1f5c2}-\u{1f5c4}\u{1f5d1}-\u{1f5d3}\u{1f5dc}-\u{1f5de}\u{1f5e1}\u{1f5e3}\u{1f5e8}\u{1f5ef}\u{1f5f3}\u{1f5fa}\u{1f6cb}\u{1f6cd}-\u{1f6cf}\u{1f6e0}-\u{1f6e5}\u{1f6e9}\u{1f6f0}\u{1f6f3}])\ufe0f|([0-9#*])\ufe0f(?!\u20e3)/gu;
const INSTITUTION_MAX = 80;
const bareMarksOff = (s: string): string => {
  for (;;) {
    const next = s.replace(INSTITUTION_BARE_MARK, '$1$2');
    if (next === s) return s;
    s = next;
  }
};

/**
 * POLY-253: the provider's account type and institution as they are stored and answered. Both are untrusted. A type is kept only when it is one of the
 * five, never by likeness; an institution is NFC, loses every refused character, is trimmed and cut to 80 code points (the create body's
 * measure and the column's), so the stored value always passes the custodial create body. Empty is null.
 */
export function providerAccountLabels(info: ProviderAccountInfo): { accountType: ProviderAccountType | null; institutionName: string | null } {
  const t: unknown = info.accountType;
  const accountType = typeof t === 'string' && (PROVIDER_ACCOUNT_TYPES as readonly string[]).includes(t) ? (t as ProviderAccountType) : null;
  const raw: unknown = info.institutionName;
  let institutionName: string | null = null;
  if (typeof raw === 'string') {
    // The marks go again after the cut: cutting a keycap's U+20E3 off leaves its mark bare.
    const cut = bareMarksOff([...bareMarksOff(raw.normalize('NFC').replace(INSTITUTION_REFUSED, '')).trim()].slice(0, INSTITUTION_MAX).join('')).trim();
    institutionName = cut === '' ? null : cut;
  }
  return { accountType, institutionName };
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
  accountType: (r.account_type as ProviderAccountType | null) ?? null,
  institutionName: (r.institution_name as string | null) ?? null,
  historyFrom: (r.first_import_from as string | null) ?? null,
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
    const labels = providerAccountLabels(a);
    const r = (await tx.execute(sql`INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, number_mask, account_type, institution_name)
      VALUES (${scope.entityId}, ${connectionId}, ${a.ref}, ${a.name}, ${a.numberMask}, ${labels.accountType}, ${labels.institutionName})
      RETURNING id, name, number_mask, tracked, custodial_account_id, account_type, institution_name, first_import_from::text AS first_import_from`)).rows as Row[];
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
  return {
    connection: { id: connectionId, provider: conn.provider as string, sourceType: conn.source_type as string, linkHealth: conn.link_health as string, historyDays: providerHistoryDays(provider) },
    accounts,
  };
}
