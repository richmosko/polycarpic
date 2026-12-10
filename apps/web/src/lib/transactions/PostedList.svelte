<script lang="ts">
  // The Posted tab: read-only, one row per posted bank transaction; rows of one entry sit together under one Journal ID.
  import Icon from '../shell/Icon.svelte';
  import AcctPath from './AcctPath.svelte';
  import { shortDate, sourceLine } from './format';
  import { postedPath, postedTags } from './list';
  import { cents, signed } from './money';
  import { journalId } from './requests';
  import type { PostedBy, PostedRow } from './types';

  let { rows, total }: { rows: PostedRow[]; total: number } = $props();
  const who = (by: PostedBy) => (by.kind === 'member' ? by.name : by.kind === 'former' ? 'A former member' : 'A manager');
</script>

<div class="posted-list" role="table" aria-label="Posted transactions" tabindex="-1">
  <div class="posted-row posted-head" role="row">
    <span role="columnheader">Date</span><span role="columnheader">Payee</span><span role="columnheader">Category</span><span role="columnheader">Posted by</span><span
      role="columnheader">Journal ID</span
    ><span role="columnheader" class="posted-amt">Amount</span>
  </div>
  {#each rows as row, i (row.rawTransactionId)}
    {@const amount = cents(row.amount)}
    {@const path = postedPath(row)}
    <div class="posted-row" class:is-same-entry={rows[i - 1]?.journalNumber === row.journalNumber} role="row">
      <span role="cell" class="posted-date">{shortDate(row.postedDate)}</span>
      <span role="cell" class="posted-payee">{row.payee}<span class="row-source"><span class="icon"><Icon name="custodial" class="" /></span>{sourceLine(row.source)}</span></span>
      <span role="cell" class="posted-acct">
        {#if path}
          <AcctPath {path} />
        {:else}
          <span class="acct-path"><span class="acct-leaf">Split · {row.lines.length} lines</span></span>
        {/if}
        {#if postedTags(row).length}<span class="row-meta acct-tag-line">{postedTags(row).join(' · ')}</span>{/if}
      </span>
      <span role="cell" class="posted-who">{who(row.postedBy)}</span>
      <span role="cell" class="posted-jid mono">{journalId(row.journalNumber)}</span>
      <span role="cell" class="posted-amt draft-amount {amount > 0n ? 'positive' : 'negative'}">{signed(amount)}</span>
    </div>
  {/each}
</div>
{#if total > rows.length}<p class="list-limit list-limit-end">Showing the latest {Math.min(rows.length, 100)} of {total}.</p>{/if}
