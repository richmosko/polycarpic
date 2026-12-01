// One row of a card's two lists: avatar, name and a quiet second line, badges, buttons, menu. On a phone the buttons take their own line.
import type { Role } from './copy';

// Sized by the card, not the screen (the card is a container): in a narrow card the buttons take their own line under the name.
export const ROW =
  'border-border grid grid-cols-[28px_minmax(0,1fr)_auto_auto_28px] items-center gap-x-2.5 gap-y-1.5 border-t py-2.5 text-sm @max-lg:grid-cols-[28px_minmax(0,1fr)_auto_28px]';
export const ROW_BUTTONS = 'flex flex-wrap items-center gap-1 @max-lg:order-last @max-lg:col-start-2 @max-lg:col-end-[-1] @max-lg:empty:hidden';
export const AVATAR = 'bg-secondary text-secondary-foreground flex size-7 items-center justify-center rounded-full text-xs font-semibold';
export const BADGE = 'inline-flex items-center rounded-full border font-medium whitespace-nowrap';
export const ROLE_BADGE: Record<Role, string> = {
  owner: 'bg-primary text-primary-foreground border-transparent',
  manager: 'bg-secondary text-secondary-foreground border-transparent',
  viewer: 'border-border text-foreground',
};
