# Part 1 (POLY-129) wording where a state points at a Part 2 (POLY-174) control

Every state below is in `docs/DESIGN/styled-screens/entities-access.html`. Part 2 text is what DESIGN shows now.

| State (capture) | Element | Part 1 text / control | Part 2 text / control |
|---|---|---|---|
| `#only-person` (101) | note under the members list | "Only you. Create a Person, Trust, Business, Household or Holding from New entity." | "Only you. Invite someone, or create a Trust, Business, Household or Holding to share." |
| every card (101–110) | **Invite member** button | absent | present (outline, `user-plus`) |
| `#new-entity` (102, 103) | dialog subtitle | "Each entity keeps its own books." | "Each entity keeps its own books. You can share it with others once it exists." |
| `#row-menu` (107), manager row | menu items | Lower to viewer · Remove from Family Trust | Offer owner role · Lower to viewer · Remove from Family Trust |
| viewer row menu (any) | menu items | Remove from <entity> | Offer a role · Remove from <entity> |
| owner row menu | menu | no menu (nothing to lower to except by co-owner rules; see #multi-owner) | unchanged |
| `#lower-confirm` (108) | body | "Jo Lee will no longer be able to record or edit transactions on Family Trust. They keep read access." + "This applies at once." | adds "Any open offer to them on Family Trust is withdrawn." and "To give the role back later, offer it to them; they accept it themselves." |
| `#remove-confirm` (109) | body | "Jo Lee loses access to Family Trust at once. Their own entities are not affected." | adds "Any open offer to them on Family Trust is withdrawn." |
| `#multi-owner` (110), viewer row menu | menu | Remove from The Moskos (available); no reason line | Offer a role (unavailable) + "With two owners, offers need co-owner approval, which isn’t available yet." + Remove |
| `#multi-owner` (110), card foot | Invite member + reason | absent, and no reason line | Invite member unavailable + "With two owners, invitations need co-owner approval, which isn’t available yet." |
| `#multi-owner-owner-row` (111) | owner row menu | unchanged in Part 1: Lower to manager and Remove unavailable + "With two owners, changes to an owner need co-owner approval, which isn’t available yet." | unchanged |

Unchanged between the parts: `#setup-first` (104), `#entities` (105) apart from the Invite buttons, `#switcher` (106), the viewer note "Owners and managers see the full members list."

In Part 1 there is no way to give anyone a higher role, so the lower-role confirmation says nothing about raising them again.

DESIGN text: § 5.17 and the spec describe the finished screen (Part 2). Nothing there is wrong for Part 1 as an end state, so no doc change is needed. The build needs only the Part 1 strings above until POLY-174 lands.

## New entity: tax classification help lines, labels and order

Each classification gets its own help line; the two shared lines (T and A) are replaced. Labels are unchanged. The help line sits under the select and changes with it.

| Classification | Label | Help line |
|---|---|---|
| `individual` | Individual | Taxed as an individual: this Person accrues its own tax at each period close. |
| `trust_non_grantor` | Trust, non-grantor | A non-grantor trust is a taxpayer of its own and accrues its own tax. |
| `trust_grantor` | Trust, grantor | A grantor trust’s income is taxed to the person who set it up; the trust accrues no tax of its own. |
| `business_pass_through` | Business, pass-through | Income passes through to the owners, who each accrue the tax; the business accrues none of its own. |
| `business_c_corp` | Business, C-corp | A C corporation is a taxpayer of its own and accrues its own tax. |
| `parent_pass_through` | Pass-through to members | Income here is allocated to its members, and each Person member accrues the tax. |
| `parent_joint_filers` | Joint filers | The members file one joint return: this entity accrues the joint tax at each period close. |

### Options and order per type (first = default)

| Type | Options, in order |
|---|---|
| Person | Individual (the only option; the select shows it read-only) |
| Trust | Trust, non-grantor · Trust, grantor |
| Business | Business, pass-through · Business, C-corp |
| Household | Pass-through to members · Joint filers |
| Holding | Pass-through to members |

`TAX_ORDER` in copy.ts already yields these orders. The list per type is whatever the database's `entity_check` allows; if it allows a classification this table omits, list it after these, and tell ux for a help line.

### The dialog's default type

The mock shows Trust selected only because its example is "Family Trust". The built dialog opens with **no type selected**. The Tax classification field appears once a type is chosen, and Create entity stays `aria-disabled` until then, described by "Choose a type." A preselected Trust would steer people who came to make a Household or a Person.

## Lower and Remove: Confirm it's you

SECURITY §4.2 asks for a fresh check before lowering a role or removing a member. Drawn in `entities-access.html` `#lower-confirm` → `#lower-confirm-you` → `#lowered` and `#remove-confirm` → `#remove-confirm-you` → `#removed`.

**Sequence.**
1. The row menu's **Lower to <role>** or **Remove from <entity>** opens the drawn confirmation, with the Part 1 text in this file's table and the same buttons: Cancel · **Lower to viewer**, or Cancel · **Remove** (destructive).
2. Its primary button opens **Confirm it's you**. It is skipped when a check passed in the last 5 minutes; the change then applies straight from step 1.
3. Once confirmed, the change applies at once. A `role="status"` line above the cards confirms it, and the row updates.

**Confirm it's you, per action.** The title is "Confirm it's you" for both. The body is the standard one: password and code fields, then **Use a passkey instead** and **Use a backup code**. A Google- or GitHub-only account gets the standard "sign in again" variant.

| Action | Subtitle | Buttons |
|---|---|---|
| Lower | "Lowering Jo Lee to viewer on Family Trust needs a fresh check. You won’t be asked again for 5 minutes." | Cancel · **Confirm and lower** (primary) |
| Remove | "Removing Jo Lee from Family Trust needs a fresh check. You won’t be asked again for 5 minutes." | Cancel · **Confirm and remove** (destructive) |

The subtitle uses the target role's lower-case name: "to manager" or "to viewer".

**After it applies.**
- Lower: "Jo Lee is now a viewer of Family Trust."
- Remove: "Jo Lee was removed from Family Trust."
- Part 2 adds " Their offer of <role> was withdrawn." when an offer was open.

**Cancel.** Cancel at either step closes the dialog and changes nothing. The row stays as it was, no message shows, and focus returns to the row's menu button. A wrong password or code, codes paused, or a busy server show the standard Confirm it's you messages (`settings.html#step-up-states`), and nothing applies.
