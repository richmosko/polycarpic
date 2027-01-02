// POLY-193: the unread count of the shell (DESIGN, entities-access.html#unread-badge, phone-shell.html#unread). The layout provides it
// from its load; the avatar, the Notifications row and the phone's menu button read it; the panel clears it once it has marked the
// list read. Held in context, never in a module: module state on the server is shared between requests.
import { getContext, setContext } from 'svelte';

const KEY = Symbol('unread-notices');
export type Unread = { readonly count: number; clear: () => void };

/** Called once by the layout. A count the panel cleared stays cleared until the load returns another number. */
export function provideUnread(read: () => number): Unread {
  let cleared = $state(false);
  $effect(() => {
    read();
    cleared = false;
  });
  const unread: Unread = {
    get count() {
      return cleared ? 0 : read();
    },
    clear() {
      cleared = true;
    },
  };
  setContext(KEY, unread);
  return unread;
}

/** Outside the shell (a test, a page with no layout data) there is nothing unread. */
export const useUnread = (): Unread => getContext<Unread | undefined>(KEY) ?? { count: 0, clear() {} };
