// POLY-166: the browser's two pieces of state about locked entities. Both change only from a press or a dialog closing, never during a
// server render, so nothing here is shared between requests. Neither decides what is locked: the database does.
import { page } from '$app/state';

/** No reset flag: a user with a reset pending is held on the set-up page and never counted. */
export type SetUpStart = { resume: 'password' | 'email_code' | 'factor'; hasPassword: boolean };

export const lockedSetUp = $state<{
  /** The set-up dialog a locked state asked for, with what it starts from; `opener` takes focus back on Cancel or Close. */
  open: (SetUpStart & { opener: HTMLElement | null }) | null;
  /** How many were locked when set-up was finished; the status line says so until dismissed or left. */
  unlocked: number;
}>({ open: null, unlocked: 0 });

/** Opens the one set-up dialog from a locked state. What it starts from is read now: the page's data changes while it is open. */
export function openSetUp(opener: HTMLElement | null): void {
  const start = page.data.setUp as SetUpStart | undefined;
  if (start) lockedSetUp.open = { ...start, opener };
}
