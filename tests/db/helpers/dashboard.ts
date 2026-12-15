// POLY-63 (seceng F1, security-review.md @ 89d729c4): a second entity X on which the members of a world also hold seats, so row-level
// security admits both entities to them and only each read's own entity filter keeps X's figures off w's dashboard. X has its own users;
// w's owner and manager become managers of X and w's viewer a viewer. X's figures use the digits 5555.55 and 77.77 and the payee and
// description "XOTHER", so a leak is plain in any figure or list.
//   2025-12-01  X checking +5555.55  (import; earlier than any entry of the worlds that use this, so it moves firstPostingDate if it leaks)
//   2026-02-01  X card       -77.77  (import; owed 77.77)
//   2026-02-16  X hand entry "XOTHER hand" 12.34 into an unfed X savings account (a hand entry with a custodial line, for recentActivity)
import { fedWorld, plantRange } from './feeds';
import { line, posted } from './manual';
import { custodialOf, handPost, providerAccountOf, raw, type World } from './posting';
import { must } from './sql';

export type Other = { x: World; accounts: string[]; card: string; savings: string; checkingRaw: string; cardRaw: string; handEntry: string };

export async function otherEntityOf(db: string, w: World): Promise<Other> {
  const x = await fedWorld(db);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${x.e}', '${w.owner.id}', 'manager'), ('${x.e}', '${w.manager.id}', 'manager'), ('${x.e}', '${w.viewer.id}', 'viewer')`, db);
  const card = await custodialOf(db, x.e, x.owner.handle, 'credit_card', 'XOTHER Card');
  plantRange(db, x, { custodial: card.custodial, kind: 'backfilled', start: '2000-01-01', actor: null });
  const cardAcct = providerAccountOf(db, x.e, x.connection, card.custodial, 'qa-xother-card');
  const chk = raw(x, { amount: '5555.55', date: '2025-12-01', payee: 'XOTHER payroll' });
  await handPost(x, x.manager, [chk], [{ account: x.cash, amount: '5555.55' }, { account: x.income, amount: '-5555.55' }]);
  const crd = raw(x, { amount: '-77.77', date: '2026-02-01', payee: 'XOTHER shop', providerAccount: cardAcct });
  await handPost(x, x.manager, [crd], [{ account: card.account!, amount: '-77.77' }, { account: x.expenses, amount: '77.77' }]);
  const sav = await custodialOf(db, x.e, x.owner.handle, 'savings', 'XOTHER Bank'); // no feed: hand lines admitted
  const hand = await posted(x, [line(sav.account!, 'debit', '12.34'), line(x.income, 'credit', '12.34')], { date: '2026-02-16', description: 'XOTHER hand' });
  // every ledger account of X, roots and groups included: no read of w may name one
  const accounts = must(`SELECT id FROM public.ledger_account WHERE entity_id = '${x.e}'`, db).rows.map((r) => r[0]!);
  return { x, accounts, card: card.custodial, savings: sav.custodial, checkingRaw: chk.id, cardRaw: crd.id, handEntry: hand.entryId };
}
