// The signed-out routes (POLY-161 R6): an exact set, never a prefix. A route that is not listed meets the sign-in guard.
export const PUBLIC_ROUTES: ReadonlySet<string> = new Set([
  '/api/v1/health',
  '/invitation',
  '/sign-in',
  '/sign-in/cancel-method',
  '/sign-in/forgot',
  '/sign-in/reset',
  '/sign-in/second-step',
  '/sign-up',
]);

/**
 * The public routes that also read a session when there is one (POLY-174 R4): an exact set. A live handle is entered as for any
 * page, the sign-in gate included; with none, or a dead one, the page renders signed out. The emailed link's page carries its
 * token in the query, so no redirect the server writes from one of these keeps the query.
 */
export const OPTIONAL_SESSION_ROUTES: ReadonlySet<string> = new Set(['/invitation']);
