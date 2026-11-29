// The lines DESIGN 5.15 gives for a refused password sign-in or sign-up. One line, whether or not the address has an account.
export const TOO_MANY = 'Too many attempts. Wait a minute and try again.';
export const SIGN_IN_REFUSED = 'That email and password don’t match an account here. Check them and try again.';
export const SIGN_UP_FAILED = 'Your account wasn’t created. Try again in a minute.';

// The sign-in service is at its cap on password hashes (DESIGN 5.15 #server-busy; POLY-170 R3). Not TOO_MANY: it is everyone, for seconds.
export const SERVER_BUSY = 'The server is busy right now. Wait a few seconds and try again.';
/** How long the button stays held after that answer. No page retries by itself. */
export const BUSY_HOLD_MS = 3000;
/** The code first, never the status alone: other 503s mean other things. */
export const isServerBusy = (status: number, code: unknown): boolean => status === 503 && code === 'AUTH_BUSY';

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
