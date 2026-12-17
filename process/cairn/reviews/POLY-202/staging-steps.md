# POLY-202: populating staging with the couple persona

For the Principal, on staging, with the screens as they are on this branch. **These steps were run once here, through the real routes, in
`tests/db/import-couple-staging.test.ts` (a fresh database); they have not been run on staging.** The run on staging writes to staging and is
the Principal's.

The couple is two people and their household: **Ann** (provider `Persona 2a`), **Ben** (`Persona 2b`) and the household **Ann and Ben**
(`Persona 2h`). Each person is their own sign-in, so that each sees only their own Person and the shared Household.

## Before you start

- Two sign-ins on staging, each with multi-factor set up: **A** for Ann and **B** for Ben. B's address must receive mail, because Ben joins the
  Household from an invitation mail. A may be your own account; then Ann's rows land in your own Person beside whatever it holds. Two
  fresh accounts keep the couple apart from your own data.
- Each sign-in already has its own Person: sign-up creates it, named after the account. That Person is Ann's (on A) and Ben's (on B).
  Rename nothing; the steps below use those two.

## Steps

1. **Sign in as A.** Open **Entities** and press **New entity**. Name: `Ann and Ben`. Type: **Household**. Tax classification: **Joint
   filers**. Create it. A is its owner.
2. **Invite Ben (as A).** On the `Ann and Ben` card, press **Invite member**. Email: B's address. Role: **Manager**. Press **Send invite**.
3. **Accept (as B).** Open the invitation mail sent to B's address and follow its link. Choose **I have an account**, sign in as B, and
   press **Accept** (it may ask B to confirm it is them). Check: as B, **Entities** shows B's own Person and `Ann and Ben`, and nothing of A's own Person.
4. **Ann's accounts (as A).** Choose A's own Person in the entity selector.
   1. Open **Custodial Accounts**, press **New account**. Make one custodial account per account that `Persona 2a` lists in step 4.3 (the
      dialog shows each one's name and last four): Name and Last 4 as the dialog shows them, Institution `Persona Bank`, Account type to
      match (checking, savings, credit card or brokerage). Press **Add account** for each. Doing step 4.3 first and reading the list there,
      then cancelling, is fine.
   2. Open **Custodial Accounts → Connections**, press **New connection**.
   3. Choose **Persona 2a**, press **Continue**. When the accounts appear ("Choose where each account goes"), pick for each one the custodial
      account of the same name and last four, and give each a **Feed start**: a date 30 days before today. Press **Save**.
      Do not press **Skip for now** or **Done** with nothing chosen: every account is then **Not tracked** and nothing imports.
5. **Ben's accounts (as B).** Choose B's own Person. Repeat step 4 with **Persona 2b**.
6. **The Household's accounts (as A, or B).** Choose `Ann and Ben`. Repeat step 4 with **Persona 2h**.
7. **Wait for the import.** The worker polls every hour and imports the last 30 days. The connection cards read **Connected** after the
   first import; the rows are then on **Transactions** for each entity.

## What to check after the import

- Each entity shows its own rows: Ann's salary in Ann's Person, Ben's in Ben's, rent, utilities and groceries in the Household's joint account.
- Each person's monthly contribution leaves their own checking and arrives in the joint account one to three business days later.
- One small transfer a month leaves a person's account and never arrives: it is the aged Cash in Transit item POLY-71 must find.
- As A, B's own Person is not in the entity selector; as B, A's is not.

## Undoing it

Unlink each connection from its card on **Connections** (what was imported stays in the books). Remove Ben from the Household on
**Entities** (the row menu on his member row). The entities themselves stay.
