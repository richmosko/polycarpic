// The Entities screen's words and its rules for what is offered (DESIGN 5.17; POLY-129 part1-wording.md). Pure, so it is unit-tested alone.
// Types only from the server packages: this module ships to the browser.
import type { CreatableType, EntityMember, EntitySummary, LowerRole, Role, TaxClassification } from '@poly/auth/web';
import type { IconName } from '../shell/icons';

export type { CreatableType, EntityMember, EntitySummary, LowerRole, Role, TaxClassification };

export const TYPE_INFO: Record<CreatableType, { label: string; icon: IconName; line: string }> = {
  person: { label: 'Person', icon: 'user', line: 'One individual’s own accounts, such as a child’s or a relative’s.' },
  trust: { label: 'Trust', icon: 'custodial', line: 'Assets held in trust, taxed on its own.' },
  business: { label: 'Business', icon: 'building', line: 'A company or sole proprietorship.' },
  household: { label: 'Household', icon: 'house', line: 'Groups people and businesses, and can hold joint accounts.' },
  holding: { label: 'Holding', icon: 'layers', line: 'Groups entities for a holding structure.' },
};

/** The badge for a card's type; null for a user's own type, which has no system key. */
export const typeInfo = (type: string | null) => (type && Object.hasOwn(TYPE_INFO, type) ? TYPE_INFO[type as CreatableType] : null);

/** One help line per classification (part1-wording.md, ux). */
export const TAX_INFO: Record<TaxClassification, { label: string; help: string }> = {
  individual: { label: 'Individual', help: 'Taxed as an individual: this Person accrues its own tax at each period close.' },
  trust_non_grantor: { label: 'Trust, non-grantor', help: 'A non-grantor trust is a taxpayer of its own and accrues its own tax.' },
  trust_grantor: { label: 'Trust, grantor', help: 'A grantor trust’s income is taxed to the person who set it up; the trust accrues no tax of its own.' },
  business_pass_through: { label: 'Business, pass-through', help: 'Income passes through to the owners, who each accrue the tax; the business accrues none of its own.' },
  business_c_corp: { label: 'Business, C-corp', help: 'A C corporation is a taxpayer of its own and accrues its own tax.' },
  parent_pass_through: { label: 'Pass-through to members', help: 'Income here is allocated to its members, and each Person member accrues the tax.' },
  parent_joint_filers: { label: 'Joint filers', help: 'The members file one joint return: this entity accrues the joint tax at each period close.' },
};

/** The order a type's classifications are listed in, the default first: a non-grantor trust, and pass-through for a parent (DESIGN spec). */
const TAX_ORDER: readonly TaxClassification[] = ['individual', 'trust_non_grantor', 'trust_grantor', 'business_pass_through', 'business_c_corp', 'parent_pass_through', 'parent_joint_filers'];
export const orderTax = (allowed: readonly TaxClassification[]): TaxClassification[] => TAX_ORDER.filter((t) => allowed.includes(t));

export const ROLE_LABEL: Record<Role, string> = { viewer: 'Viewer', manager: 'Manager', owner: 'Owner' };

export const CHOOSE_TYPE = 'Choose a type.';
export const ONLY_YOU = 'Only you. Create a Person, Trust, Business, Household or Holding from New entity.';
export const VIEWER_NOTE = 'Owners and managers see the full members list.';
export const CO_OWNER_REASON = 'With two owners, changes to an owner need co-owner approval, which isn’t available yet.';
/** A refusal or a fault with no words of its own (DESIGN 5.15, the set-up dialog's own line). */
export const FAILED = 'That didn’t work, and nothing was changed. Try again in a minute.';
export const nameTaken = (name: string) => `You already have an entity named ${name}. Choose another name.`;

/** The line under a card's members: the viewer's, or "Only you" while the user's own Person is all they have. */
export function cardNote(entity: EntitySummary, members: readonly EntityMember[], entityCount: number): string | null {
  if (entity.role === 'viewer') return VIEWER_NOTE;
  if (entity.ownPerson && entityCount === 1 && members.length === 1) return ONLY_YOU;
  return null;
}

/** The Founder badge. On your own Person it would say nothing, and the screen draws none there (#entities). */
export const showsFounder = (entity: EntitySummary, member: EntityMember): boolean => member.founder && !entity.ownPerson;

export type RowAction =
  | { kind: 'lower'; to: LowerRole; label: string; unavailable: boolean }
  | { kind: 'remove'; label: string; unavailable: boolean };

/**
 * What a member's row offers the caller (ruling R4): owners only, never on their own row. Another owner exists only on a two-owner
 * entity, where changes to an owner need co-owner approval: shown unavailable, never as a control that fails on press.
 */
export function rowActions(entity: EntitySummary, member: EntityMember): RowAction[] {
  if (entity.role !== 'owner' || member.me) return [];
  const unavailable = member.role === 'owner';
  const lower: LowerRole | null = member.role === 'owner' ? 'manager' : member.role === 'manager' ? 'viewer' : null;
  return [
    ...(lower ? [{ kind: 'lower' as const, to: lower, label: `Lower to ${lower}`, unavailable }] : []),
    { kind: 'remove' as const, label: `Remove from ${entity.name}`, unavailable },
  ];
}

export type Change = { entity: EntitySummary; member: EntityMember } & ({ kind: 'lower'; to: LowerRole } | { kind: 'remove' });

/** Confirm it's you for a change (part1-wording.md): the phrase its subtitle starts with, and its button. */
export function stepUpCopy(c: Change): { action: string; label: string } {
  const who = c.member.name;
  const where = c.entity.name;
  return c.kind === 'remove'
    ? { action: `Removing ${who} from ${where}`, label: 'Confirm and remove' }
    : { action: `Lowering ${who} to ${c.to} on ${where}`, label: 'Confirm and lower' };
}

/** The status line once a change has applied. */
export const appliedLine = (c: Change): string =>
  c.kind === 'remove' ? `${c.member.name} was removed from ${c.entity.name}.` : `${c.member.name} is now a ${c.to} of ${c.entity.name}.`;

/** The confirm before a change (DESIGN 5.17, with the Part 1 strings). */
export function confirmCopy(c: Change): { title: string; body: string; note: string | null; action: string; destructive: boolean } {
  const who = c.member.name;
  const where = c.entity.name;
  if (c.kind === 'remove') {
    return { title: `Remove ${who} from ${where}?`, body: `${who} loses access to ${where} at once. Their own entities are not affected.`, note: null, action: 'Remove', destructive: true };
  }
  // A viewer is the only role a Part 1 row can be lowered to: another owner's row is unavailable.
  return {
    title: `Lower ${who} to ${c.to}?`,
    body: `${who} will no longer be able to record or edit transactions on ${where}. They keep read access.`,
    note: 'This applies at once.',
    action: `Lower to ${c.to}`,
    destructive: false,
  };
}
