// POLY-169 R1.3: where a sign-in that used no passkey goes, and the one choice this device remembers about the offer. The offer is a
// convenience and never a control: "Not now" lives in local storage on this device alone, is never sent to the server and grants nothing.
import { safeNext } from '../safe-next';

export const OFFER_PATH = '/passkey-offer';
const DISMISSED = 'poly-passkey-offer';

/** The offer, then on to `next`. A `next` that is the offer itself goes home, so the page never loops. */
export function offerPath(next: unknown): string {
  return `${OFFER_PATH}?${new URLSearchParams({ next: afterOffer(next) })}`;
}

/** Where the offer goes when it is done or declined. */
export function afterOffer(next: unknown): string {
  const to = safeNext(next);
  return to === OFFER_PATH || to.startsWith(`${OFFER_PATH}?`) || to.startsWith(`${OFFER_PATH}/`) ? '/' : to;
}

/**
 * Where a finished set-up goes. The offer only follows a sign-in, so a `next` that is the offer (the set-up page holds a person who was
 * on their way there) is passed over for the address the offer would have gone on to.
 */
export function pastOffer(next: unknown): string {
  const to = safeNext(next);
  return afterOffer(to) === to ? to : afterOffer(new URL(to, 'https://self.invalid').searchParams.get('next'));
}

/**
 * A method was set up in this tab since its last sign-in: the offer's page has nothing left to say, however it is reached (Back
 * included). A bare flag in the tab, which the server never reads and which grants nothing. Sign in and Sign up clear it.
 */
const ENROLLED = 'poly-setup-done';

export function markEnrolled(store: Pick<Storage, 'setItem'> | null = tab()): void {
  try {
    store?.setItem(ENROLLED, '1');
  } catch {
    /* refused: `next` still passes over the offer */
  }
}

export function enrolledHere(store: Pick<Storage, 'getItem'> | null = tab()): boolean {
  try {
    return store?.getItem(ENROLLED) === '1';
  } catch {
    return false;
  }
}

export function forgetEnrolled(store: Pick<Storage, 'removeItem'> | null = tab()): void {
  try {
    store?.removeItem(ENROLLED);
  } catch {
    /* nothing was kept */
  }
}

/**
 * A password-less set-up that had to sign in again (the dialog's Sign in again): "this set-up opens straight after". A provider sign-in
 * comes back with no `next`, so the tab remembers it; the offer's page takes it once.
 */
const RESUME = 'poly-setup-resume';
const tab = (): Storage | null => {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
};

export function rememberSetup(store: Pick<Storage, 'setItem'> | null = tab()): void {
  try {
    store?.setItem(RESUME, '1');
  } catch {
    /* refused: the person starts the set-up again themselves */
  }
}

export function takeSetup(store: Pick<Storage, 'getItem' | 'removeItem'> | null = tab()): boolean {
  try {
    const there = store?.getItem(RESUME) === '1';
    store?.removeItem(RESUME);
    return there;
  } catch {
    return false;
  }
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
// Storage can be absent or refuse (private windows): the offer then simply comes back.
const device = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function offerDismissed(store: Store | null = device()): boolean {
  try {
    return store?.getItem(DISMISSED) === 'dismissed';
  } catch {
    return false;
  }
}

export function dismissOffer(store: Store | null = device()): void {
  try {
    store?.setItem(DISMISSED, 'dismissed');
  } catch {
    /* refused: the offer comes back */
  }
}
