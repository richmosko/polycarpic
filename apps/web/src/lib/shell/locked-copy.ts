// POLY-166: DESIGN 5.11's words for locked entities, for one and for more. They carry a count and nothing else about the entities.
const one = (n: number) => n === 1;
const them = (n: number) => (one(n) ? 'it' : 'them');
const GLOSS = 'a quick check that it’s really you each time you sign in, usually Face ID or your fingerprint';

export const lockedTitle = (n: number) => `${n} locked ${one(n) ? 'entity' : 'entities'}`;
/** The selector row's second line, and its accessible name. */
export const rowLine = (n: number) => `Set up MFA to open ${them(n)}`;
export const rowName = (n: number) => `${lockedTitle(n)}. Set up multi-factor authentication to open ${them(n)}`;
/** Entities: the banner, bold first. */
export const bannerLead = (n: number) => `${n} of your entities ${one(n) ? 'is' : 'are'} locked.`;
export const bannerBody = (n: number) => `Set up multi-factor authentication (MFA) to open ${them(n)}: ${GLOSS}. Your own Person works as usual. It takes about two minutes.`;
/** Entities: the locked card. */
export const cardLine = (n: number) => `Set up multi-factor authentication (MFA) to open ${them(n)}.`;
export const cardButtonName = (n: number) => `Set up MFA to open ${lockedTitle(n)}`;
/** Nothing usable. */
export const nothingTitle = (n: number) => (one(n) ? 'Your entity is locked' : 'Your entities are locked');
export const nothingBody = (n: number) =>
  `${one(n) ? 'Your one entity is locked.' : `All ${n} of your entities are locked.`} Set up multi-factor authentication (MFA) to open ${them(n)}: ${GLOSS}. It takes about two minutes, and ${one(n) ? 'it opens' : 'they open'} as soon as it’s done.`;
export const unlockedLine = (n: number) => (one(n) ? 'Your locked entity is open.' : `Your ${n} locked entities are open.`);
