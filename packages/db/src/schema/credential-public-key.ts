// POLY-205 (ruling §5.1): the public keys the worker publishes at start. Table, columns and checks only; grants, the publish definer,
// the audit trigger and the mint check are hand-written in 0048_credential_public_key_rules.sql. No RLS: grants only (OQ5).
import { sql } from 'drizzle-orm';
import { check, customType, pgSchema, text, timestamp } from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

export const credentialPublicKey = pgSchema('app').table(
  'credential_public_key',
  {
    keyId: text('key_id').primaryKey(),
    publicKey: bytea('public_key').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }).defaultNow().notNull(),
    retiredAt: timestamp('retired_at', { withTimezone: true }),
  },
  (t) => [
    check('credential_public_key_key_id_check', sql`${t.keyId} ~ '^[a-z0-9][a-z0-9-]{0,31}$'`),
    check('credential_public_key_public_key_check', sql`octet_length(${t.publicKey}) = 32`),
  ],
);
