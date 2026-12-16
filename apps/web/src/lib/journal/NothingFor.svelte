<script lang="ts">
  // What a picker search answers when only an account that takes no hand entry matches (DESIGN § Journal entries by hand, § Entries on linked accounts).
  import type { EntryAccount } from './types';
  import { PICKER_COPY } from '../accounts/copy';
  import { isMatch } from '../accounts/view';

  let { query, unlisted }: { query: string; unlisted: readonly EntryAccount[] } = $props();
  // The pickers' one matcher (POLY-209); with no unlisted match, the grouped picker's line (DESIGN § Chart templates, "The picker, grouped").
  const hit = $derived(unlisted.find((a) => isMatch(a, query)));
  const key = $derived(hit?.systemKey ?? (hit?.number === '3100' ? 'opening_balance_equity' : null));
</script>

{#if !hit}
  {PICKER_COPY.none(query.trim())}
{:else if hit.takes === 'inactive'}
  Nothing to choose for “{query}”. <span class="font-mono">{hit.number}</span> {hit.name} is inactive, so it takes no new entries. Make it active on the <a class="underline" href="/general-ledger">Chart of accounts</a> to use it.
{:else if hit.takes === 'custodial'}
  Nothing to choose for “{query}”. <span class="font-mono">{hit.number}</span> {hit.name} takes its entries from its imports, on <a class="underline" href="/transactions">For review</a>. To plug a difference with the bank, use Adjust balance on its card in <a class="underline" href="/custodial-accounts">Custodial Accounts</a>.
{:else if hit.takes === 'securities'}
  Nothing to choose for “{query}”. {hit.number} {hit.name} holds securities, whose entries come with their lots, so it takes no entries by hand.
{:else if key === 'opening_balance_equity'}
  Nothing to choose for “{query}”. <span class="font-mono">{hit.number}</span> {hit.name} is kept by the books, so it takes no entries by hand. To give an account its starting balance, use Set opening balance in its menu, on the <a class="underline" href="/general-ledger">Chart of accounts</a> or, for a bank, brokerage or card account, on its card in <a class="underline" href="/custodial-accounts">Custodial Accounts</a>.
{:else if key === 'cash_in_transit'}
  Nothing to choose for “{query}”. <span class="font-mono">{hit.number}</span> {hit.name} is kept by the books, so it takes no entries by hand. Its entries come from transfers as they post.
{:else if key === 'st_gain' || key === 'lt_gain'}
  Nothing to choose for “{query}”. <span class="font-mono">4100</span> Realized gains, short-term and <span class="font-mono">4200</span> Realized gains, long-term are filled by lot sales, so they take no entries by hand.
{:else if key === 'reconciliation_adjustments'}
  Nothing to choose for “{query}”. <span class="font-mono">{hit.number}</span> {hit.name} is kept by the books, so it takes no entries by hand. It is the usual other side of Adjust balance, on <a class="underline" href="/custodial-accounts">Custodial Accounts</a>.
{:else}
  Nothing to choose for “{query}”. {hit.number} {hit.name} is kept by the books, so it takes no entries by hand.
{/if}
