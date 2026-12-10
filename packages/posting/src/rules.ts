// What a rule suggests (D26, D37). The list and the post's recompute call the same function. Literal comparison only: no pattern is ever
// built into a regular expression or a LIKE.
import { normalizeForRule, rulePattern } from './text.ts';

export interface Rule {
  id: string;
  version: number;
  matchKind: 'equals' | 'starts_with' | 'contains';
  pattern: string;
  accountId: string;
  /** ISO 8601, sortable as text. */
  createdAt: string;
  /** The payee of the transaction the rule was made from. */
  sourcePayee?: string | null;
}

const RANK: Record<Rule['matchKind'], number> = { equals: 0, starts_with: 1, contains: 2 };

function matches(rule: Rule, payee: string): boolean {
  if (rule.matchKind === 'equals') return rulePattern(payee) === rule.pattern;
  const text = normalizeForRule(payee);
  const pattern = normalizeForRule(rule.pattern);
  return rule.matchKind === 'starts_with' ? text.startsWith(pattern) : text.includes(pattern);
}

/**
 * The winning rule for a payee: equals, then starts_with, then contains; then the longer pattern; then the most recently created; then the
 * lowest id. A rule whose account is no longer postable suggests nothing (RR1).
 */
export function suggest(rules: readonly Rule[], payee: string, postable: ReadonlySet<string>): Rule | null {
  const hits = rules.filter((r) => postable.has(r.accountId) && matches(r, payee));
  hits.sort(
    (a, b) =>
      RANK[a.matchKind] - RANK[b.matchKind] ||
      [...b.pattern].length - [...a.pattern].length ||
      (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return hits[0] ?? null;
}

/** An entity's mapping of one provider's category text to an account (POLY-65). */
export interface CategoryMap {
  mapId: string;
  mapVersion: number;
  provider: string;
  providerCategory: string;
  accountId: string;
}

export type Suggestion =
  | { source: 'rule'; accountId: string; ruleId: string; ruleVersion: number; sourcePayee: string | null }
  | { source: 'provider_category'; accountId: string; mapId: string; mapVersion: number };

/**
 * The one suggestion order (POLY-65 ruling §7): the entity's rule first, then the mapping of the bank's category, then none. A mapping to an
 * account that no longer takes postings suggests nothing, as a rule does. The list and the post's recompute both call this.
 */
export function suggestAccount(
  rules: readonly Rule[],
  maps: readonly CategoryMap[],
  row: { payee: string; provider: string; providerCategory: string | null },
  postable: ReadonlySet<string>,
): Suggestion | null {
  const rule = suggest(rules, row.payee, postable);
  if (rule) return { source: 'rule', accountId: rule.accountId, ruleId: rule.id, ruleVersion: rule.version, sourcePayee: rule.sourcePayee ?? null };
  if (row.providerCategory === null) return null;
  const hit = maps.find((m) => m.provider === row.provider && m.providerCategory === row.providerCategory);
  return hit && postable.has(hit.accountId) ? { source: 'provider_category', accountId: hit.accountId, mapId: hit.mapId, mapVersion: hit.mapVersion } : null;
}
