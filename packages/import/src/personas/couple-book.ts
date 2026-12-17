// The couple's transfer book (persona 2, kickoff §2.11): two people, each with their own accounts and pay, and a household with a joint
// account they both pay into. Every transfer between the three is declared here once; cross.ts derives both legs from it, so the amounts
// agree by construction and the arrival trails the send by 1 to 3 business days (or a fixed lag). The hard cases POLY-71 must handle are named on their
// declarations. Plain data only: the profiles import it, so it reaches the services; the expected answer lives in couple.ts.
import { addDays, daysInMonth, isWeekend } from './calendar.ts';
import type { TransferBook } from './profile.ts';

/** Every `step` days from `from` through `to`. */
const every = (from: string, step: number, to: string): string[] => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, step)) out.push(d);
  return out;
};

/** The last business day of every month from `fromYear` through `toYear`. */
const lastBusinessDays = (fromYear: number, toYear: number): string[] => {
  const out: string[] = [];
  for (let y = fromYear; y <= toYear; y++) {
    for (let m = 1; m <= 12; m++) {
      let d = `${y}-${String(m).padStart(2, '0')}-${String(daysInMonth(y, m)).padStart(2, '0')}`;
      while (isWeekend(d)) d = addDays(d, -1);
      out.push(d);
    }
  }
  return out;
};

export const PERSONA_2A = 'fake-persona-2a';
export const PERSONA_2B = 'fake-persona-2b';
export const PERSONA_2H = 'fake-persona-2h';

/** Account refs: each person's checking, savings and card; the household's joint checking and savings. */
export const COUPLE_REFS = {
  aChk: 'p2a-chk',
  aSav: 'p2a-sav',
  aCrd: 'p2a-crd',
  bChk: 'p2b-chk',
  bSav: 'p2b-sav',
  bCrd: 'p2b-crd',
  hChk: 'p2h-chk',
  hSav: 'p2h-sav',
} as const;

export const COUPLE_HISTORY = { historyFrom: '2020-01-01', historyTo: '2029-12-31', balanceAsOf: '2026-01-01' } as const;

const R = COUPLE_REFS;
const JOINT_IN = 'Online Transfer Received';

export const COUPLE_TRANSFERS: TransferBook = {
  seed: 'couple',
  historyFrom: COUPLE_HISTORY.historyFrom,
  historyTo: COUPLE_HISTORY.historyTo,
  transfers: [
    // Both people pay the household the same amount on the same day each month; the joint account's bank shows both alike.
    {
      id: 'a-to-household',
      hardCase: 'both-same-amount',
      from: { persona: PERSONA_2A, accountRef: R.aChk, payee: 'Online Transfer to Joint Checking' },
      to: { persona: PERSONA_2H, accountRef: R.hChk, payee: JOINT_IN },
      amountCents: 220_000,
      schedule: { every: 'month', day: 1 },
    },
    {
      id: 'b-to-household',
      hardCase: 'both-same-amount',
      from: { persona: PERSONA_2B, accountRef: R.bChk, payee: 'External Transfer to Joint Checking' },
      to: { persona: PERSONA_2H, accountRef: R.hChk, payee: JOINT_IN },
      amountCents: 220_000,
      schedule: { every: 'month', day: 1 },
    },
    // One person tops up the household for groceries twice in one week, the same amount each time; both arrive. Two declarations, so
    // each send is its own transfer: the 9th and the 13th are at most six days apart after a weekend roll.
    {
      id: 'b-grocery-topup-1',
      hardCase: 'same-amount-same-week',
      from: { persona: PERSONA_2B, accountRef: R.bChk, payee: 'External Transfer to Joint Checking' },
      to: { persona: PERSONA_2H, accountRef: R.hChk, payee: JOINT_IN },
      amountCents: 25_000,
      schedule: { every: 'month', day: 9 },
    },
    {
      id: 'b-grocery-topup-2',
      hardCase: 'same-amount-same-week',
      from: { persona: PERSONA_2B, accountRef: R.bChk, payee: 'External Transfer to Joint Checking' },
      to: { persona: PERSONA_2H, accountRef: R.hChk, payee: JOINT_IN },
      amountCents: 25_000,
      schedule: { every: 'month', day: 13 },
    },
    // Between the two people: one pays the other a share of the car loan.
    {
      id: 'a-to-b-car-share',
      hardCase: 'between-people',
      from: { persona: PERSONA_2A, accountRef: R.aChk, payee: 'Online Transfer to Partner Checking' },
      to: { persona: PERSONA_2B, accountRef: R.bChk, payee: 'Transfer from Partner - Car' },
      amountCents: 21_500,
      schedule: { every: 'month', day: 15 },
    },
    // Settles the same day: the household reimburses the first person for shared purchases they put on their own card; the joint checking
    // and the first person's checking are at one bank, so both legs carry one bank date (POLY-71's single dated entry across two
    // entities; POLY-111's one-bank-date groups). It is also the one transfer from the household to a person (the other sign).
    {
      id: 'household-to-a-reimbursement',
      hardCase: 'same-day',
      from: { persona: PERSONA_2H, accountRef: R.hChk, payee: 'Transfer to Everyday Checking 5583' },
      to: { persona: PERSONA_2A, accountRef: R.aChk, payee: 'Transfer from Joint Checking 3361' },
      amountCents: 12_000,
      schedule: { every: 'month', day: 10 },
      lagBusinessDays: 0,
    },
    // Sent on each month's last business day, so every arrival falls in the next month: Cash in Transit open at a month end.
    {
      id: 'b-utilities-share',
      hardCase: 'across-month-end',
      from: { persona: PERSONA_2B, accountRef: R.bChk, payee: 'External Transfer to Joint Checking' },
      to: { persona: PERSONA_2H, accountRef: R.hChk, payee: JOINT_IN },
      amountCents: 18_500,
      dates: lastBusinessDays(2020, 2029),
    },
    // Sent and never received: a small share of a joint subscription, in an amount no other transfer has, every four weeks on a
    // Wednesday, so every 30-day import holds one (aged past 3 business days once it is old enough). A calendar month cannot do this: a
    // weekend roll can stretch the gap between two monthly sends to 33 days.
    {
      id: 'a-subscription-share-lost',
      hardCase: 'never-arrives',
      from: { persona: PERSONA_2A, accountRef: R.aChk, payee: 'Online Transfer to Joint Checking' },
      to: { persona: PERSONA_2H, accountRef: R.hChk, payee: JOINT_IN },
      amountCents: 3_750,
      dates: every('2020-01-08', 28, COUPLE_HISTORY.historyTo),
      arrives: false,
    },
  ],
};
