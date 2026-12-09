// POLY-205 (ruling §4): at start the worker publishes the public keys of its keyring, and retires every published key that is not in it.
// Never throws and never exits: a box without a usable keyring publishes the empty set and stays healthy, with link off. The openers keep
// re-reading the keyring for each target; this runs at start only. No log line carries a key in any encoding: only states, key_ids and counts.
import type { Logger } from '@poly/config/log';
import { publishCredentialKeys, type PublishResult } from '@poly/db/credential-keys';
import { loadPublicKeys, KeyringInvalid, KeyringMissing, KeyringUnreadable } from '@poly/secrets/open';

type Keys = Awaited<ReturnType<typeof loadPublicKeys>>;
export interface PublishDeps {
  load?: () => Promise<Keys>;
  publish?: (keys: ReadonlyArray<{ key_id: string; publicKey: Uint8Array }>) => Promise<PublishResult>;
}

/** The §9 keyring state for what loadPublicKeys threw. Any throw other than the three named errors counts as invalid. */
const stateOf = (e: unknown): 'unset' | 'unreadable' | 'invalid' =>
  e instanceof KeyringMissing ? 'unset' : e instanceof KeyringUnreadable ? 'unreadable' : e instanceof KeyringInvalid ? 'invalid' : 'invalid';

export async function publishKeys(log: Logger, deps: PublishDeps = {}): Promise<void> {
  const load = deps.load ?? (() => loadPublicKeys());
  const publish = deps.publish ?? publishCredentialKeys;
  let set: Array<{ key_id: string; publicKey: Uint8Array }> = [];
  try {
    const keys = await load();
    set = keys.map((k) => ({ key_id: k.key_id, publicKey: k.publicKey }));
    log.info('credential_keyring.state', { state: 'ok', key_ids: set.map((k) => k.key_id).join(',') });
  } catch (e) {
    const state = stateOf(e);
    if (state === 'unset') log.info('credential_keyring.state', { state });
    else log.error('credential_keyring.state', { state, err: e });
  }
  try {
    const r = await publish(set);
    const fields = { published: r.published, retired: r.retired, replaced: r.replaced.join(','), flagged: r.flagged, restored: r.restored };
    if (r.replaced.length > 0 || r.flagged > 0) log.warn('credential_keys.published', fields);
    else log.info('credential_keys.published', fields);
  } catch (e) {
    log.error('credential_keys.publish_failed', { err: e });
  }
}
