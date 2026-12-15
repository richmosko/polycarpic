// How a hand entry reads on Posted (DESIGN § Entries on linked accounts, On Posted). A reconciliation adjustment and an opening balance on a linked account have one
// leg on a bank, brokerage or card account, so they read like a bank row: a name composed on read, the other side as the category, an amount signed like the feed's.
import { cents } from '../transactions/money';
import type { ManualRow } from './types';

export type ManualView = {
  /** The row's name. For an adjustment it is composed here and never stored; the reason sits under it. */
  name: string;
  /** What sits under the name in regular weight: an adjustment's reason. */
  why: string | null;
  source: 'entry' | 'opening' | 'adjustment';
  /** The source line: "Reconciliation adjustment", "Opening balance · Primary Checking". */
  sourceText: string;
  /** The one category path of a linked-account row (the other side), or null for the "N lines" form. */
  otherPath: string | null;
  /** The linked leg's signed amount in cents, or null for an unsigned row. */
  signedCents: bigint | null;
};

export function manualView(r: ManualRow): ManualView {
  const linked = r.custodial !== null && r.signedAmount !== null;
  const signedCents = linked ? cents(r.signedAmount!) : null;
  // The linked leg is on the debit side when its signed amount is positive; the other side is the other leg.
  const other = linked ? r.lines.find((l) => l.side === (signedCents! >= 0n ? 'credit' : 'debit')) : undefined;
  const base = { signedCents, otherPath: other?.path ?? null, source: r.source };
  if (r.source === 'adjustment') {
    return { ...base, name: `Balance adjustment · ${r.custodial?.name ?? 'linked account'}`, why: r.description, sourceText: 'Reconciliation adjustment' };
  }
  if (r.source === 'opening') {
    return { ...base, name: r.description, why: null, sourceText: r.custodial ? `Opening balance · ${r.custodial.name}` : 'Opening balance' };
  }
  return { ...base, name: r.description, why: null, sourceText: 'Manual journal entry' };
}

type TrailOriginal = Pick<ManualRow['trail'][number], 'role' | 'journalNumber' | 'replacedBy'>;

/** A struck original's heading noun: "Corrected entry" when another original in the trail was replaced by it (the middle of a row corrected twice), else "Original entry". */
export function originalNoun(trail: TrailOriginal[], t: TrailOriginal): 'Corrected entry' | 'Original entry' {
  return trail.some((o) => o.role === 'original' && o.journalNumber !== t.journalNumber && o.replacedBy.some((r) => r.journalNumber === t.journalNumber)) ? 'Corrected entry' : 'Original entry';
}
