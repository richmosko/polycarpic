// The one exported BetterAuth configuration (SECURITY A-33, A-34; POLY-86 ruling R1). The app and every test build from
// authOptions(input). Nothing here reads the environment: the caller passes what it loaded.
import { passkey } from '@better-auth/passkey';
import { authFields } from '@poly/db/auth';
import { magicLink, twoFactor } from 'better-auth/plugins';
import { githubUserInfo } from './github.ts';
import { googleUserInfo } from './google.ts';
import type { Mailer } from '@poly/mail';
import { secondStepAnchor } from './anchor.ts';
import { buildSenders } from './mail.ts';
import { passkeyOnlyHold } from './second-step.ts';
import { passkeyAuthentication, passkeyRegistration } from './passkey-sign-in.ts';
import { commonPasswordCheck, commonPasswordList } from './common-password.ts';
import { processHashLimiter, type HashLimiter } from './hash-limit.ts';
import { cookieLifetime } from './cookie-lifetime.ts';
import { routePolicyHook, type TlsMode } from './route-policy.ts';
import { createRoutingPool } from './routing-pool.ts';
import { accountDropTokens, sessionCreateBefore, userCreateAfter, userCreateBefore, userUpdateBefore } from './user-hooks.ts';

const DAY = 86400;
/** C-04: five a minute per IP on the credential and verification paths (S19). */
const LIMITED = ['/sign-in/email', '/sign-in/magic-link', '/sign-up/email', '/request-password-reset', '/two-factor/verify-totp', '/two-factor/verify-backup-code', '/passkey/generate-authenticate-options', '/passkey/verify-authentication', '/second-step/send-code', '/second-step/confirm-code', '/second-step/confirm-reset-code','/second-step/reauth/begin', '/second-step/reauth', '/second-step/reauth/passkey', '/callback/*', '/magic-link/verify', '/reset-password', '/second-step/cancel-hold', '/sign-in/social', '/link-social', '/unlink-account'];
const customRules = Object.fromEntries(LIMITED.map((p) => [p, { window: 60, max: 5 }]));

export interface Provider {
  clientId: string;
  clientSecret: string;
}
export interface AuthInput {
  secret: string;
  baseURL: string;
  tlsMode: TlsMode;
  google?: Provider;
  github?: Provider;
  /** S19: refuse an /api/auth/* request whose client IP does not resolve (true outside development). */
  requireClientIp: boolean;
  /** The one seam for mail (POLY-137 R1.5). None in development: the magic link throws, send-code answers 503, reset is disabled. */
  mailer?: Mailer;
  /** Where mail.failed and mail.capped go (packages/auth cannot import config/log). Default: a JSON line on stderr. */
  log?: (event: string, fields: Record<string, unknown>) => void;
  /** POLY-170: the cap on password hashes. The service passes none and gets the process's one; tests pass their own. */
  hashLimiter?: HashLimiter;
}

const stderrLog = (event: string, fields: Record<string, unknown>): void => console.error(JSON.stringify({ event, ...fields }));

/**
 * The library's logger. Its message and arguments can quote a code, a state, a provider's answer or a bound value, so only the level and
 * an error's name and code go on: neither the text nor any data argument.
 */
function libraryLog(log: AuthInput['log'] = stderrLog) {
  return (level: string, _message: string, ...args: unknown[]): void => {
    const e = args.find((a): a is Error & { code?: unknown } => a instanceof Error);
    const err = e ? Object.assign(new Error(), { name: e.name, ...(typeof e.code === 'string' ? { code: e.code } : {}) }) : undefined;
    log(level === 'error' ? 'auth.library_error' : 'auth.library_warn', err ? { err } : {});
  };
}

/** Fields are read from db/auth at call time, so the startup check sees exactly the map in force. */
export function authOptions(input: AuthInput) {
  const f = authFields;
  const origin = new URL(input.baseURL).origin;
  const senders = buildSenders(input.mailer, origin, input.log);
  if (!input.hashLimiter && input.log) processHashLimiter.logTo(input.log);
  const hashLimiter = input.hashLimiter ?? processHashLimiter;
  return {
    appName: 'polycarpic',
    secret: input.secret,
    baseURL: input.baseURL,
    trustedOrigins: [origin],
    database: createRoutingPool(),
    emailAndPassword: {
      enabled: true,
      // POLY-170 R1 (seceng H1): every hash and verify the library or ours makes runs under the cap. The format is the library's.
      password: { hash: hashLimiter.hash, verify: hashLimiter.verify },
      // POLY-168 (seceng P6, P18): every path that sets a password. The library counts UTF-16 units; our 10 code points are
      // checked in common-password.ts. The library's defaults are 8 and 128; both are stated.
      minPasswordLength: 10,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      // R2.1: 900 s (the library default is 3600). With no mailer the option stays unset, so the route answers RESET_PASSWORD_DISABLED (R1.4).
      resetPasswordTokenExpiresIn: 900,
      ...(input.mailer ? { sendResetPassword: senders.sendResetPassword } : {}),
    },
    // C-05: each provider's proof of the address is read by our own function, never the library's default (POLY-88 R7).
    socialProviders: {
      ...(input.google ? { google: { ...input.google, getUserInfo: googleUserInfo } } : {}),
      ...(input.github ? { github: { ...input.github, getUserInfo: githubUserInfo } } : {}),
    },
    // POLY-88 R9, seceng O16: BetterAuth's own logger goes through ours, with its text and its data arguments dropped.
    logger: { level: 'warn' as const, log: libraryLog(input.log) },
    user: {
      modelName: 'user',
      fields: {
        name: f.user.fields.name,
        email: f.user.fields.email,
        emailVerified: f.user.fields.emailVerified,
        image: f.user.fields.image,
        createdAt: f.user.fields.createdAt,
        updatedAt: f.user.fields.updatedAt,
      },
      additionalFields: {
        secondStepAt: { type: 'date', required: false, input: false, fieldName: f.user.fields.secondStepAt },
      },
      deleteUser: { enabled: false },
    },
    session: {
      modelName: 'session',
      fields: {
        expiresAt: f.session.fields.expiresAt,
        token: f.session.fields.token,
        createdAt: f.session.fields.createdAt,
        updatedAt: f.session.fields.updatedAt,
        ipAddress: f.session.fields.ipAddress,
        userAgent: f.session.fields.userAgent,
        userId: f.session.fields.userId,
      },
      additionalFields: {
        recentAuthAt: { type: 'date', required: false, input: false, fieldName: f.session.fields.recentAuthAt },
      },
      // POLY-169 I1, I2: a session ends a day after its last use; a request with 23 hours or less left moves it. The database clamps
      // expires_at to a day ahead and 30 days after sign-in (0027), whatever this file says. freshAge is not the idle bound.
      expiresIn: DAY,
      updateAge: DAY / 24,
      freshAge: 30 * DAY,
      cookieCache: { enabled: false },
    },
    account: {
      modelName: 'account',
      fields: {
        accountId: f.account.fields.accountId,
        providerId: f.account.fields.providerId,
        userId: f.account.fields.userId,
        accessToken: f.account.fields.accessToken,
        refreshToken: f.account.fields.refreshToken,
        idToken: f.account.fields.idToken,
        accessTokenExpiresAt: f.account.fields.accessTokenExpiresAt,
        refreshTokenExpiresAt: f.account.fields.refreshTokenExpiresAt,
        scope: f.account.fields.scope,
        password: f.account.fields.password,
        createdAt: f.account.fields.createdAt,
        updatedAt: f.account.fields.updatedAt,
      },
      // No token is stored (accountDropTokens); this stays as the second line.
      encryptOAuthTokens: true,
      // POLY-88 R7 (seceng F1, O5, O8): an existing account is never linked by an email match, only from a signed-in session with the
      // same verified address. No provider is trusted (a trusted one skips the verified check), and the last account is never unlinked.
      accountLinking: {
        enabled: true,
        disableImplicitLinking: true,
        trustedProviders: [] as string[],
        allowDifferentEmails: false,
        requireLocalEmailVerified: true,
        updateUserInfoOnLink: false,
        allowUnlinkingAll: false,
      },
    },
    verification: {
      storeIdentifier: 'hashed' as const,
      modelName: 'verification',
      fields: {
        identifier: f.verification.fields.identifier,
        value: f.verification.fields.value,
        expiresAt: f.verification.fields.expiresAt,
        createdAt: f.verification.fields.createdAt,
        updatedAt: f.verification.fields.updatedAt,
      },
    },
    rateLimit: { enabled: true, storage: 'memory' as const, customRules },
    requireClientIp: input.requireClientIp,
    // Read by handler.ts, which takes a request's place before it runs (POLY-170 R2).
    hashLimiter,
    advanced: {
      // POLY-153 R8: BetterAuth's six cookies are __Secure- and Path=/api/auth, so a page request to web never carries them. The
      // web entry is the separate __Host-poly_handle cookie. BetterAuth's own secure prefix is turned off and Secure forced on, with
      // the prefix carried in the cookie name. Fixed here, not in AuthInput.
      useSecureCookies: false,
      cookiePrefix: '__Secure-better-auth',
      defaultCookieAttributes: { secure: true, sameSite: 'lax' as const, path: '/api/auth', httpOnly: true },
      database: { generateId: 'uuid' as const },
      // S19: one header, as Caddy writes it, one entry; no trustedProxies so BetterAuth's single-entry rule applies.
      ipAddress: { ipAddressHeaders: ['x-forwarded-for'], ipv6Subnet: 64 },
    },
    databaseHooks: {
      user: { create: { before: userCreateBefore, after: userCreateAfter }, update: { before: userUpdateBefore } },
      session: { create: { before: sessionCreateBefore } },
      account: { create: { before: accountDropTokens }, update: { before: accountDropTokens } },
    },
    hooks: { before: routePolicyHook(input.tlsMode), after: passkeyOnlyHold },
    plugins: [
      twoFactor({
        allowPasswordless: true,
        trustDeviceMaxAge: 30 * DAY,
        schema: {
          user: { fields: { twoFactorEnabled: f.user.fields.twoFactorEnabled } },
          twoFactor: {
            modelName: 'two_factor',
            fields: {
              secret: f.twoFactor.fields.secret,
              backupCodes: f.twoFactor.fields.backupCodes,
              userId: f.twoFactor.fields.userId,
              verified: f.twoFactor.fields.verified,
              failedVerificationCount: f.twoFactor.fields.failedVerificationCount,
              lockedUntil: f.twoFactor.fields.lockedUntil,
            },
          },
        },
      }),
      magicLink({ sendMagicLink: senders.sendMagicLink, storeToken: 'hashed', disableSignUp: true }),
      secondStepAnchor({ senders, log: input.log ?? stderrLog }),
      passkey({
        rpName: 'polycarpic',
        // POLY-169 K1, K6: a discoverable credential, so the sign-in button needs no address; user verification, so one passkey is two
        // factors (the device and its PIN or biometric). The second makes both verify routes require it. Attestation stays none.
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        registration: passkeyRegistration,
        authentication: passkeyAuthentication,
        schema: {
          passkey: {
            modelName: 'passkey',
            fields: {
              name: f.passkey.fields.name,
              publicKey: f.passkey.fields.publicKey,
              userId: f.passkey.fields.userId,
              credentialID: f.passkey.fields.credentialID,
              counter: f.passkey.fields.counter,
              deviceType: f.passkey.fields.deviceType,
              backedUp: f.passkey.fields.backedUp,
              transports: f.passkey.fields.transports,
              createdAt: f.passkey.fields.createdAt,
              aaguid: f.passkey.fields.aaguid,
            },
          },
        },
      }),
      // POLY-168 R1: refuses a short or common password on the set paths. No list, no service (loading throws).
      commonPasswordCheck({ list: commonPasswordList(), log: input.log ?? stderrLog }),
      // Last (R7): rewrites the session-token Set-Cookie to the 30-day cap.
      cookieLifetime(),
    ],
  };
}
