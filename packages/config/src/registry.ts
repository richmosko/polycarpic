// The registry of operator secrets (POLY-85 ruling R3) and the secret-looking-name pattern (R2, S-1).
// One table: a feature adds its row here, in its own PR, and makes it required when it needs it.
// POLY-196: `parser` is registered so its one variable has a row; the parser never loads this package (it checks its own start, SC11).
export type Service = 'web' | 'auth' | 'worker' | 'migrate' | 'operator' | 'parser';
export const SERVICES: readonly Service[] = ['web', 'auth', 'worker', 'migrate', 'operator', 'parser'];

export interface SecretRow {
  /** The *_FILE variable name. */
  readonly var: string;
  readonly services: readonly Service[];
  readonly required: boolean;
  /** line: exactly one line, no surrounding whitespace. text: any content (a keyring). */
  readonly shape: 'line' | 'text';
  /** false: a plain (non-secret) variable, read from the environment and not from a file (POLY-137 R1.3 MAIL_FROM). Default true. */
  readonly secret?: boolean;
}

export const REGISTRY: readonly SecretRow[] = [
  { var: 'DATABASE_PASSWORD_FILE', services: ['web', 'auth', 'worker', 'migrate', 'operator'], required: true, shape: 'line' },
  { var: 'AUTH_SECRET_FILE', services: ['auth'], required: true, shape: 'line' },
  { var: 'CREDENTIAL_KEYRING_FILE', services: [], required: false, shape: 'text' },
  // POLY-64 RC10: the public half web seals job grants (and from POLY-77 credentials) to. One line, `<key_id> <public key>`; a public value mounted as a file.
  { var: 'CREDENTIAL_PUBLIC_KEY_FILE', services: ['web'], required: false, shape: 'line' },
  // POLY-88 R9: a provider's client id and secret are two files each. A file holding `none` is off. The id is public (it is in every
  // authorize URL), so web mounts it to know which buttons to show; web never mounts a secret.
  { var: 'OAUTH_GOOGLE_CLIENT_ID_FILE', services: ['auth', 'web'], required: false, shape: 'line' },
  { var: 'OAUTH_GOOGLE_SECRET_FILE', services: ['auth'], required: false, shape: 'line' },
  { var: 'OAUTH_GITHUB_CLIENT_ID_FILE', services: ['auth', 'web'], required: false, shape: 'line' },
  { var: 'OAUTH_GITHUB_SECRET_FILE', services: ['auth'], required: false, shape: 'line' },
  { var: 'RESEND_API_KEY_FILE', services: ['auth', 'worker'], required: false, shape: 'line' },
  { var: 'MAIL_FROM', services: ['auth', 'worker'], required: false, shape: 'line', secret: false },
  // POLY-109: where the ledger check's SEV1 goes. Read from the environment at start, never stored in the database.
  { var: 'OPERATOR_ALERT_EMAIL', services: ['worker'], required: false, shape: 'line', secret: false },
  // POLY-196: the parser sandbox's unix socket. A path, not a secret; required for the worker in every APP_ENV (no in-process fallback).
  { var: 'PARSER_SOCKET', services: ['worker', 'parser'], required: true, shape: 'line', secret: false },
  { var: 'PLAID_SECRET_FILE', services: ['web', 'worker'], required: false, shape: 'line' },
  { var: 'PRICE_API_KEY_FILE', services: ['worker'], required: false, shape: 'line' },
  { var: 'BLS_API_KEY_FILE', services: ['worker'], required: false, shape: 'line' },
];

/** S-2: names a library reads itself (BetterAuth has a dev default secret), plus the POLY-83 DB refusals. Refused in every APP_ENV. */
export const FORBIDDEN_PLAIN = ['BETTER_AUTH_SECRET', 'DATABASE_URL', 'DATABASE_PASSWORD', 'GOOGLE_CLIENT_SECRET', 'GITHUB_CLIENT_SECRET'] as const;

/** Where a refused plain name's value really comes from, where it is not `<name>_FILE`. */
export const PLAIN_SOURCE: Readonly<Record<string, string>> = {
  BETTER_AUTH_SECRET: 'AUTH_SECRET_FILE',
  GOOGLE_CLIENT_SECRET: 'OAUTH_GOOGLE_SECRET_FILE',
  GITHUB_CLIENT_SECRET: 'OAUTH_GITHUB_SECRET_FILE',
};

/** The sign-in providers and their two files (POLY-88 R9), in the order the buttons are shown. */
export type ProviderId = 'google' | 'github';
export const PROVIDER_FILES: readonly { readonly id: ProviderId; readonly clientId: string; readonly secret: string }[] = [
  { id: 'google', clientId: 'OAUTH_GOOGLE_CLIENT_ID_FILE', secret: 'OAUTH_GOOGLE_SECRET_FILE' },
  { id: 'github', clientId: 'OAUTH_GITHUB_CLIENT_ID_FILE', secret: 'OAUTH_GITHUB_SECRET_FILE' },
];
/** The content of a provider file that means "this provider is off". */
export const PROVIDER_OFF = 'none';
export const CLIENT_ID_RE = /^[A-Za-z0-9._-]{8,200}$/;

/** The plain-variable stem of each registry row (AUTH_SECRET_FILE -> AUTH_SECRET). */
export const stemOf = (fileVar: string): string => fileVar.replace(/_FILE$/, '');

/**
 * A variable name that looks like it holds a secret (SECURITY 6.2, S-1). Refused in staging and production unless it
 * ends in _FILE. The one source: the Dockerfile test imports this, it does not copy it.
 */
export const SECRET_NAME_RE = /PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|KEYRING|CREDENTIAL|(^|_)(KEY|PASS|PWD|DSN)(_|$)/i;

/** Names that match SECRET_NAME_RE and are not secrets. Short on purpose; seceng reviews every change to it. */
export const SECRET_NAME_ALLOW: readonly string[] = [
  'PWD', // the shell's working directory
];
