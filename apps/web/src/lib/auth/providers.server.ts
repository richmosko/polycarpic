import { loadConfig } from '@poly/config';
import type { Provider } from './notice';

/** What the sign-in pages may know about provider sign-in. No secret, and not the client ids either. */
export type SignInOptions = {
  providers: readonly Provider[];
  /** Set on a home box with a private certificate authority, where no provider is available: the box's own host name. */
  localHost: string | null;
};

let cached: SignInOptions | undefined;

/** Read from the running process's environment on the first request, never at build time (ruling R9, addendum A2.3). */
export function signInOptions(): SignInOptions {
  if (!cached) {
    const config = loadConfig('web', process.env);
    // In private-CA mode the list is empty already: a configured provider there refuses start.
    cached = { providers: config.providers, localHost: config.tlsMode === 'private-ca' ? new URL(config.publicOrigin).hostname : null };
  }
  return cached;
}
