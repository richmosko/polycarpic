// The Invitation code field (DESIGN 5.15, ruling R3): the 43-character code, or the whole link pasted. Only the code leaves the page, in a request
// body, never in a URL. This checks the shape; the sign-in service does the canonical check and is the only one that decides.
const CODE = /^[A-Za-z0-9_-]{43}$/;
const IN_LINK = /[?&]invitation=([^&#\s]*)/;

/** The code in `input`, or null when the field does not hold a well-formed code. */
export function extractInvitationCode(input: string): string | null {
  const text = input.trim();
  const value = (IN_LINK.exec(text)?.[1] ?? text).trim();
  return CODE.test(value) ? value : null;
}
