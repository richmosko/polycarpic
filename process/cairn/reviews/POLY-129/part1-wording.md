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
