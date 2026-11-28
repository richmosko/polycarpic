// Google's getUserInfo override (POLY-88 ruling R7; SECURITY C-05). BetterAuth's default passes `email_verified` through with whatever type
// it has. The one proof is the claim being the boolean true: false, absent and the string "false" are all refused (null). The ID token is
// the one the token endpoint returned to this service, so its payload is decoded, as the library does it. No picture is taken.
type Token = { idToken?: string };
type Claims = { sub?: unknown; email?: unknown; email_verified?: unknown; name?: unknown };

function payloadOf(idToken: string): Claims | null {
  const part = idToken.split('.')[1];
  if (!part) return null;
  try {
    const v: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Claims) : null;
  } catch {
    return null;
  }
}

export async function googleUserInfo(token: Token) {
  if (!token.idToken) return null;
  const claims = payloadOf(token.idToken);
  if (!claims || claims.email_verified !== true || typeof claims.email !== 'string') return null;
  return {
    user: { name: typeof claims.name === 'string' ? claims.name : '', email: claims.email, image: undefined, emailVerified: true },
    data: claims as Record<string, unknown>,
  };
}
