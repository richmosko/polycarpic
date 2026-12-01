// The lines DESIGN 5.15 gives for a refused password sign-in or sign-up. One line, whether or not the address has an account.
export const TOO_MANY = 'Too many attempts. Wait a minute and try again.';
export const SIGN_IN_REFUSED = 'That email and password don’t match an account here. Check them and try again.';
export const SIGN_UP_FAILED = 'Your account wasn’t created. Try again in a minute.';

// The sign-in service is at its cap on password hashes (DESIGN 5.15 #server-busy; POLY-170 R3). Not TOO_MANY: it is everyone, for seconds.
export const SERVER_BUSY = 'The server is busy right now. Wait a few seconds and try again.';
// A page knows it by status 503 with the code AUTH_BUSY, checked first, never by the status alone: other 503s mean other things.
/** How long the button stays held after that answer. No page retries by itself. */
export const BUSY_HOLD_MS = 3000;

// Choosing a password (DESIGN 5.15; POLY-168 R4). The page picks a line by the answer's code, never by its message.
export const PASSWORD_PLACEHOLDER = 'At least 10 characters';
export const PASSWORD_HELP = 'Very common passwords aren’t accepted.';
export const PASSWORD_TOO_COMMON = 'That password is too common, so it’s easy to guess. Choose a less common one; a few unrelated words together work well.';
const PASSWORD_REFUSALS: Readonly<Record<string, string>> = {
  PASSWORD_TOO_SHORT: 'Use at least 10 characters.',
  PASSWORD_TOO_LONG: 'Use at most 128 characters.',
  PASSWORD_TOO_COMMON,
};
/** The line for a refused new password, or undefined for any other code. */
export const passwordRefusal = (code: unknown): string | undefined =>
  typeof code === 'string' && Object.hasOwn(PASSWORD_REFUSALS, code) ? PASSWORD_REFUSALS[code] : undefined;

// POLY-174 (wording.md §3, §4). One text for every dead invitation link, said only to someone signed in, or as Sign up's refusal.
export const LINK_DEAD = 'This invitation link doesn’t work. It may have expired or been withdrawn, or it was sent to a different address. Sign in with the account for the address it was sent to, or ask the person who invited you for a new one.';
export const NEW_ACCOUNT_CAP = 'This invitation can’t create a new account right now. Ask the person who invited you.';
