// The common-password check on the paths that set a password (POLY-168 ruling R1, R2, R3.4; seceng P5-P17).
// This module reads one bundled file and makes no outside call (P11). The password, and anything derived from it, goes into
// no log line and no error (P17).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError } from 'better-auth/api';
import { tryGetCurrentAuthEndpointContext } from '@better-auth/core/context';
import { BASE_ERROR_CODES } from '@better-auth/core/error';
import { AUTH_ROUTES } from './route-policy.ts';

/**
 * The paths that set a password; the check runs on exactly these (R1.2, seceng P7), from route-policy's `setsPassword` flag. A
 * server-side set-password call has no route: whoever adds one adds its path here and a test.
 */
export const SET_PATHS: ReadonlySet<string> = new Set(
  Object.entries(AUTH_ROUTES).filter(([, r]) => r.setsPassword).map(([p]) => p),
);

export const COMMON_PASSWORDS_PATH = fileURLToPath(new URL('../data/common-passwords.txt', import.meta.url));
/** The generated file's pins (data/generate.ts prints them; data/README.md records them). */
export const COMMON_PASSWORDS_SHA256 = '7b793985f50cab16dd887c97741e5c0c3bbc7f3924aa08e2baf3a98a4c05908b';
export const COMMON_PASSWORDS_COUNT = 117585;
/** Our own minimum, in Unicode code points of the trimmed password as typed (P6). */
export const MIN_CODE_POINTS = 10;

const TOO_COMMON = { code: 'PASSWORD_TOO_COMMON', message: 'PASSWORD_TOO_COMMON' } as const;

/** The one matching rule, used by the check and by the generator (P5). The comparison only: what is hashed is the password as typed. */
export const normalise = (password: string): string => password.normalize('NFKC').trim().toLowerCase();

/** One fixed message: nothing of the file's content goes into it. */
export class CommonPasswordListError extends Error {
  constructor() {
    super('the common-password list is missing, unreadable or not the pinned file');
    this.name = 'CommonPasswordListError';
  }
}

/** Reads the list once. Throws on a file that is missing, unreadable, empty, not the pinned bytes or count, or not normalised (P12). */
export function loadCommonPasswords(path: string = COMMON_PASSWORDS_PATH): ReadonlySet<string> {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch {
    throw new CommonPasswordListError();
  }
  if (bytes.length === 0) throw new CommonPasswordListError();
  if (createHash('sha256').update(bytes).digest('hex') !== COMMON_PASSWORDS_SHA256) throw new CommonPasswordListError();
  const entries = bytes.toString('utf8').split('\n');
  if (entries.at(-1) === '') entries.pop();
  const set = new Set(entries);
  if (entries.length !== COMMON_PASSWORDS_COUNT || set.size !== COMMON_PASSWORDS_COUNT) throw new CommonPasswordListError();
  if (entries.some((e) => e !== normalise(e))) throw new CommonPasswordListError();
  return set;
}

let bundled: ReadonlySet<string> | undefined;
/** The bundled list, loaded on first use and kept. */
export const commonPasswordList = (): ReadonlySet<string> => (bundled ??= loadCommonPasswords(COMMON_PASSWORDS_PATH));

/** Whole value only. No list is a fault, never "not common" (P13). */
export function isCommonPassword(list: ReadonlySet<string>, password: string): boolean {
  if (!list || list.size === 0) {
    throw new APIError('INTERNAL_SERVER_ERROR', { code: 'COMMON_PASSWORD_LIST_UNLOADED', message: 'the common-password list is not loaded' });
  }
  return list.has(normalise(password));
}

export interface CommonPasswordInput {
  list?: ReadonlySet<string>;
  log?: (event: string, fields: Record<string, unknown>) => void;
}

const stderrLog = (event: string, fields: Record<string, unknown>): void => console.error(JSON.stringify({ event, ...fields }));

/**
 * Wraps the library's password hashing, which every set path calls after its length check and before any write (P9). The library
 * also hashes on sign-in to even out timing, so only SET_PATHS are checked (P8). A call outside any endpoint has no path and
 * passes (A1.1), so nothing of ours may hash a new password there (A1.2). For an address that already has an account, sign-up is
 * refused by the library before it hashes, whatever the password: that answer says nothing about the password (A1.3).
 */
export function commonPasswordCheck({ list = commonPasswordList(), log = stderrLog }: CommonPasswordInput = {}) {
  const refuse = (password: string, path: string): void => {
    if ([...password.trim()].length < MIN_CODE_POINTS) throw APIError.from('BAD_REQUEST', BASE_ERROR_CODES.PASSWORD_TOO_SHORT);
    if (!isCommonPassword(list, password)) return;
    log('auth.password_refused_common', { route: path });
    throw APIError.from('BAD_REQUEST', TOO_COMMON);
  };
  return {
    id: 'common-password',
    init(ctx) {
      const hash = ctx.password.hash;
      return {
        context: {
          password: {
            ...ctx.password,
            async hash(password: string) {
              const path = tryGetCurrentAuthEndpointContext()?.path;
              if (path && SET_PATHS.has(path)) refuse(password, path);
              return hash(password);
            },
          },
        },
      };
    },
  } satisfies BetterAuthPlugin;
}
