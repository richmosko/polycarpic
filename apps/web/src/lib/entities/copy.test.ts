// POLY-129 R4, R5: what each viewer of the Entities screen is offered and told (DESIGN 5.17, part1-wording.md).
import { describe, expect, it } from 'vitest';
import { CHOOSE_TYPE, CO_OWNER_REASON, ONLY_YOU, TAX_INFO, appliedLine, cardNote, confirmCopy, nameTaken, orderTax, rowActions, showsFounder, stepUpCopy, typeInfo,type EntityMember, type EntitySummary, type Role } from './copy';

const entity = (over: Partial<EntitySummary> = {}): EntitySummary => ({ id: 'e1', name: 'Family Trust', type: 'trust', taxClassification: 'trust_non_grantor', role: 'owner', founder: true, ownPerson: false, ownerCount: 1, ...over });
const member = (role: Role, over: Partial<EntityMember> = {}): EntityMember => ({ entityId: 'e1', userId: 'u2', name: 'Jo Lee', role, founder: false, me: false, ...over });
const labels = (e: EntitySummary, m: EntityMember) => rowActions(e, m).map((a) => `${a.label}${a.unavailable ? ' (unavailable)' : ''}`);

describe('rowActions', () => {
  it('offers an owner Lower to viewer and Remove on a manager  [red if: an action is missing; the offer item is offers.ts’s]', () => {
    expect(labels(entity(), member('manager'))).toEqual(['Lower to viewer', 'Remove from Family Trust']);
  });
  it('offers an owner only Remove on a viewer', () => {
    expect(labels(entity(), member('viewer'))).toEqual(['Remove from Family Trust']);
  });
  it('shows another owners row with both actions unavailable  [red if: a control that fails on press]', () => {
    expect(labels(entity({ ownerCount: 2 }), member('owner'))).toEqual(['Lower to manager (unavailable)', 'Remove from Family Trust (unavailable)']);
    expect(CO_OWNER_REASON).toBe('With two owners, changes to an owner need co-owner approval, which isn’t available yet.');
  });
  it('keeps viewer and manager rows available on a two-owner entity', () => {
    expect(labels(entity({ ownerCount: 2 }), member('manager'))).toEqual(['Lower to viewer', 'Remove from Family Trust']);
    expect(labels(entity({ ownerCount: 2 }), member('viewer'))).toEqual(['Remove from Family Trust']);
  });
  it('gives no menu on your own row, nor to a manager or a viewer  [red if: a non-owner or a self row gets one]', () => {
    expect(rowActions(entity(), member('owner', { me: true }))).toEqual([]);
    expect(rowActions(entity({ role: 'manager' }), member('viewer'))).toEqual([]);
    expect(rowActions(entity({ role: 'viewer' }), member('viewer'))).toEqual([]);
  });
});

describe('cardNote', () => {
  const me = member('owner', { me: true });
  it('says Only you while your own Person is your only entity and only yours', () => {
    expect(cardNote(entity({ ownPerson: true }), [me], 1)).toBe(ONLY_YOU);
    expect(ONLY_YOU).toBe('Only you. Invite someone, or create a Person, Trust, Business, Household or Holding to share.');
  });
  it('says nothing once there is another entity, another member, or it is not your own Person', () => {
    expect(cardNote(entity({ ownPerson: true }), [me], 2)).toBeNull();
    expect(cardNote(entity({ ownPerson: true }), [me, member('viewer')], 1)).toBeNull();
    expect(cardNote(entity({ type: 'person' }), [me], 1)).toBeNull();
  });
  it('POLY-198: a viewer\'s card carries no note about who sees the list [red if: the old "Owners and managers see the full members list." comes back]', () => {
    expect(cardNote(entity({ role: 'viewer' }), [member('owner'), member('viewer', { me: true })], 3)).toBeNull();
  });
});

describe('showsFounder', () => {
  it('marks the founder of an entity, and nobody on your own Person  [red if: the own Person card carries the badge]', () => {
    expect(showsFounder(entity(), member('owner', { founder: true }))).toBe(true);
    expect(showsFounder(entity({ type: 'person' }), member('owner', { founder: true }))).toBe(true);
    expect(showsFounder(entity({ ownPerson: true }), member('owner', { founder: true }))).toBe(false);
    expect(showsFounder(entity(), member('owner'))).toBe(false);
  });
});

describe('words', () => {
  it('lowers, saying open offers go with it', () => {
    const c = confirmCopy({ kind: 'lower', to: 'viewer', entity: entity(), member: member('manager') });
    expect(c).toEqual({ title: 'Lower Jo Lee to viewer?', body: 'Jo Lee will no longer be able to record or edit transactions on Family Trust. They keep read access. Any open offer to them on Family Trust is withdrawn.', note: 'This applies at once. To give the role back later, offer it to them; they accept it themselves.', action: 'Lower to viewer', destructive: false });
  });
  it('removes, saying open offers go with it', () => {
    const c = confirmCopy({ kind: 'remove', entity: entity(), member: member('viewer') });
    expect(c).toEqual({ title: 'Remove Jo Lee from Family Trust?', body: 'Jo Lee loses access to Family Trust at once. Their own entities are not affected. Any open offer to them on Family Trust is withdrawn.', note: null, action: 'Remove', destructive: true });
  });
  it('words Confirm it is you and the status line per action', () => {
    const lower = { kind: 'lower', to: 'viewer', entity: entity(), member: member('manager') } as const;
    const remove = { kind: 'remove', entity: entity(), member: member('viewer') } as const;
    expect(stepUpCopy(lower)).toEqual({ action: 'Lowering Jo Lee to viewer on Family Trust', label: 'Confirm and lower' });
    expect(stepUpCopy(remove)).toEqual({ action: 'Removing Jo Lee from Family Trust', label: 'Confirm and remove' });
    expect(appliedLine(lower)).toBe('Jo Lee is now a viewer of Family Trust.');
    expect(appliedLine(remove)).toBe('Jo Lee was removed from Family Trust.');
    expect(appliedLine(lower, 'owner')).toBe('Jo Lee is now a viewer of Family Trust. Their offer of owner was withdrawn.');
  });
  it('names the taken name', () => {
    expect(nameTaken('Family Trust')).toBe('You already have an entity named Family Trust. Choose another name.');
  });
  it('puts the default classification first for a trust and a household', () => {
    expect(orderTax(['trust_grantor', 'trust_non_grantor'])).toEqual(['trust_non_grantor', 'trust_grantor']);
    expect(orderTax(['parent_joint_filers', 'parent_pass_through'])).toEqual(['parent_pass_through', 'parent_joint_filers']);
  });
  it('has a label and a help line for every classification it can order', () => {
    const all = Object.keys(TAX_INFO) as (keyof typeof TAX_INFO)[];
    expect(orderTax(all).sort()).toEqual([...all].sort());
    for (const t of all) expect(TAX_INFO[t].label && TAX_INFO[t].help).toBeTruthy();
  });
  it('gives each classification its own help line, as worded  [red if: two share a line or one drifts]', () => {
    expect(Object.fromEntries(Object.entries(TAX_INFO).map(([k, v]) => [k, v.help]))).toEqual({
      individual: 'Taxed as an individual: this Person accrues its own tax at each period close.',
      trust_non_grantor: 'A non-grantor trust is a taxpayer of its own and accrues its own tax.',
      trust_grantor: 'A grantor trust’s income is taxed to the person who set it up; the trust accrues no tax of its own.',
      business_pass_through: 'Income passes through to the owners, who each accrue the tax; the business accrues none of its own.',
      business_c_corp: 'A C corporation is a taxpayer of its own and accrues its own tax.',
      parent_pass_through: 'Income here is allocated to its members, and each Person member accrues the tax.',
      parent_joint_filers: 'The members file one joint return: this entity accrues the joint tax at each period close.',
    });
    expect(CHOOSE_TYPE).toBe('Choose a type.');
  });
  it('lists a business pass-through first', () => {
    expect(orderTax(['business_c_corp', 'business_pass_through'])).toEqual(['business_pass_through', 'business_c_corp']);
  });
  it('gives no badge for a users own type, nor for an inherited property name', () => {
    expect(typeInfo('trust')?.label).toBe('Trust');
    expect(typeInfo(null)).toBeNull();
    expect(typeInfo('toString')).toBeNull();
  });
});
