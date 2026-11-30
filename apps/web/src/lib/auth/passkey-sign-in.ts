// POLY-169 R1.2 (seceng B1 to B4): the passkey button. It sends no identifier. What the browser decides (cancelled, no passkey for this site,
// timeout) sends nothing more and reads one way. The server's answers are told apart by status and code only.
import { api, type ApiResult } from '../second-step/auth-api';
import { getCredential, type RequestOptionsJSON } from '../second-step/webauthn';

export type PasskeyOutcome = 'signed-in' | 'none' | 'refused' | 'held' | 'limited' | 'busy' | 'fault';

export function passkeyRefusal(r: Pick<ApiResult, 'status' | 'body'>): Exclude<PasskeyOutcome, 'signed-in' | 'none'> {
  if (r.status === 429) return 'limited';
  if (r.status === 503 && r.body.code === 'AUTH_BUSY') return 'busy';
  if (r.status === 403 && r.body.code === 'method_on_hold') return 'held';
  if (r.status === 401 && r.body.code === 'passkey_not_accepted') return 'refused';
  // A database fault, or no answer at all: never reported as the passkey's fault.
  return 'fault';
}

export async function passkeySignIn(signal: AbortSignal, call: typeof api = api, prompt: typeof getCredential = getCredential): Promise<PasskeyOutcome> {
  const options = await call<RequestOptionsJSON>('GET', '/passkey/generate-authenticate-options');
  if (!options.ok) return passkeyRefusal(options);
  if (signal.aborted) return 'none';
  const response = await prompt(options.body, signal);
  if (!response) return 'none';
  const verified = await call('POST', '/passkey/verify-authentication', { response });
  return verified.ok ? 'signed-in' : passkeyRefusal(verified);
}
