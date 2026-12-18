// The parser's start refusals (POLY-196 ruling §5; SC11): nothing secret may be in reach. Pure over the environment and a secrets probe.
import { readdirSync } from 'node:fs';

/** The reason the parser refuses to start, or null. */
export function startRefusal(env: Readonly<Record<string, string | undefined>>, secretsDir: () => string[] | null = listSecrets): string | null {
  if (env.PARSER_SOCKET === undefined || env.PARSER_SOCKET === '') return 'PARSER_SOCKET is not set';
  if (!env.PARSER_SOCKET.startsWith('/')) return 'PARSER_SOCKET must be an absolute path';
  for (const k of Object.keys(env)) {
    if (k.endsWith('_FILE')) return `${k} must not be set for the parser`;
    if (k.startsWith('DATABASE_')) return `${k} must not be set for the parser`;
  }
  const secrets = secretsDir();
  if (secrets !== null && secrets.length > 0) return '/run/secrets must not hold anything for the parser';
  return null;
}

function listSecrets(): string[] | null {
  try {
    return readdirSync('/run/secrets');
  } catch {
    return null;
  }
}
