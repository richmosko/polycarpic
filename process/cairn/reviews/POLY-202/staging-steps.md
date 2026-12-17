# POLY-202: populating staging with the couple persona

For the Principal, on staging, with the screens as they are on this branch. **These steps were run once here, through the real routes, in
`tests/db/import-couple-staging.test.ts` (a fresh database): route B whole, and route A's step of creating further Persons. They have not
been run on staging.** The run on staging writes to staging and is the Principal's.

The couple is two people and their household: **Ann** (provider `Persona 2a`), **Ben** (`Persona 2b`) and the household **Ann and Ben**
(`Persona 2h`).

**Recommended: route A**, one sign-in, which gives all the data matching needs and leaves your own Person untouched. Route B adds the proof
that each person sees only their own Person and the shared Household, at the cost of a second sign-in whose address receives mail.

## Linking one entity's persona (used by both routes)

With the entity chosen in the entity selector:

1. Open **Custodial Accounts**, press **New account**, and make one custodial account for each of the persona's accounts in the table
   below: its Name and Last 4, Institution `Persona Bank`, and its Account type. Press **Add account** for each. Do this before step 2:
   the connection exists as soon as a provider is chosen.
2. Open **Custodial Accounts → Connections**, press **New connection**, choose the persona, press **Continue**.
3. When the accounts appear ("Choose where each account goes"), pick for each the custodial account of the same name and last four, and give
   each a **Feed start** 30 days before today. Press **Save**. Do not press **Skip for now** or **Done** with nothing chosen: every account
   is then **Not tracked** and nothing imports.

## Route A: one sign-in (recommended)

1. Sign in with your own account. Open **Entities**, press **New entity**: Name `Ann`, Type **Person**, Tax classification **Individual**.
   Create it. Again for `Ben`.
2. **New entity** once more: Name `Ann and Ben`, Type **Household**, Tax classification **Joint filers**.
3. Link **Persona 2a** to `Ann`, **Persona 2b** to `Ben`, **Persona 2h** to `Ann and Ben`, each as in "Linking one entity's persona".
   Your own Person is not chosen at any step and stays as it is.

## Route B: two sign-ins

Needs a second sign-in **B** with multi-factor set up, whose address receives mail (Ben joins the Household from an invitation mail). Each
sign-in already has its own Person from sign-up: A's is Ann's, B's is Ben's. If A is your own account, Ann's rows land in your own Person.

1. **As A:** **Entities → New entity**: `Ann and Ben`, **Household**, **Joint filers**.
2. **As A:** on the `Ann and Ben` card press **Invite member**: B's address, Role **Manager**, **Send invite**.
3. **As B:** open the invitation mail, follow its link, choose **I have an account**, sign in, press **Accept** (it may ask B to confirm it
   is them). Check: B's **Entities** shows B's own Person and `Ann and Ben`, and not A's own Person.
4. **As A:** link **Persona 2a** to A's own Person. **As B:** link **Persona 2b** to B's own Person. **As A (or B):** link **Persona 2h**
   to `Ann and Ben`.

## The accounts

Institution `Persona Bank` for every one.

| Persona (provider) | Name | Last 4 | Account type |
|---|---|---|---|
| Persona 2a | Everyday Checking | 5583 | Checking |
| Persona 2a | Online Savings | 1207 | Savings |
| Persona 2a | Cash Back Mastercard | 6641 | Credit card |
| Persona 2b | Free Checking | 2290 | Checking |
| Persona 2b | Savings | 7034 | Savings |
| Persona 2b | Travel Rewards Visa | 9158 | Credit card |
| Persona 2h | Joint Checking | 3361 | Checking |
| Persona 2h | Joint Emergency Savings | 4475 | Savings |

## After the import (both routes)

The worker polls every hour and imports the last 30 days; the rows are then on **Transactions** for each entity.

- Each entity holds its own rows: Ann's salary in Ann, Ben's in Ben, rent, utilities and groceries in the Household's joint account.
- Each person's monthly contribution leaves their own checking and arrives in the joint account one to three business days later.
- One small transfer every four weeks ($37.50) leaves Ann's checking and never arrives: the aged Cash in Transit item POLY-71 must find.
- On the 10th (the next Monday when it falls on a weekend) the Household's joint checking pays Ann's checking $120.00, and both legs carry
  the same date: the one transfer from the Household to a person, and the one that settles the same day.
- On the last business day of each month Ben's checking sends the joint checking $185.00, which arrives in the next month.
- Twice a month (around the 9th and the 13th) Ben's checking tops up the joint checking with $250.00.
- Each month Ann's checking pays Ben's checking $215.00 (a car share).
- Route B only: as A, B's own Person is not in the entity selector; as B, A's is not.

## Undoing it

Unlink each connection from its card on **Connections** (what was imported stays in the books). Route B: remove Ben from the Household on
**Entities** (the row menu on his member row). The entities themselves stay.
