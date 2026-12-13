<script lang="ts">
  // The Posted tab: read-only, one row per posted bank transaction (rows of one entry sit together under one Journal ID), and one row per hand entry.
  import Icon from '../shell/Icon.svelte';
  import ManualPopover from '../journal/ManualPopover.svelte';
  import { manualView } from '../journal/posted';
  import type { ManualRow } from '../journal/types';
  import AcctPath from './AcctPath.svelte';
  import { shortDate, sourceLine } from './format';
  import { postedPath, postedTags } from './list';
  import { cents, money, signed } from './money';
  import { journalId } from './requests';
  import type { PostedBy, PostedRow } from './types';

  let {
    rows,
    total,
    canPost = false,
    marked = null,
    opened = $bindable(null),
    oncorrect,
  }: {
    rows: (PostedRow | ManualRow)[];
    total: number;
    canPost?: boolean;
    /** The entry just posted: its row carries the tint until the next change. */
    marked?: string | null;
    /** The entry whose Journal ID popover is open. */
    opened?: string | null;
    oncorrect?: (row: ManualRow) => void;
  } = $props();
  const who = (by: PostedBy) => (by.kind === 'member' ? by.name : by.kind === 'former' ? 'A former member' : 'A manager');
  const ICON = { entry: 'pen-line', opening: 'flag', adjustment: 'scale' } as const;
  const isManual = (r: PostedRow | ManualRow): r is ManualRow => (r as { kind?: string }).kind === 'manual';
  const keyOf = (r: PostedRow | ManualRow) => (isManual(r) ? r.entryId : r.rawTransactionId);
  /** The accounts a hand entry names, once each, in line order. */
  const names = (r: ManualRow) => [...new Set(r.lines.map((l) => l.path.split(' › ').at(-1) ?? l.path))].join(' · ');
</script>

<div class="posted-list" role="table" aria-label="Posted transactions" tabindex="-1">
  <div class="posted-row posted-head" role="row">
    <span role="columnheader">Date</span><span role="columnheader">Payee</span><span role="columnheader">Category</span><span role="columnheader">Posted by</span><span
      role="columnheader">Journal ID</span
    ><span role="columnheader" class="posted-amt">Amount</span>
  </div>
  {#each rows as row, i (keyOf(row))}
    {#if isManual(row)}
      {@const view = manualView(row)}
      <div class="posted-row" class:is-new={marked === row.entryId} class:is-same-entry={rows[i - 1]?.journalNumber === row.journalNumber} role="row" data-entry={row.entryId}>
        <span role="cell" class="posted-date">{shortDate(row.postedDate)}</span>
        <span role="cell" class="posted-payee"
          >{view.name}{#if row.corrected}{' '}<span class="badge badge-corrected badge-sm"><span class="badge-dot"></span>Corrected</span>{/if}<span class="row-source"
            ><span class="icon"><Icon name={ICON[row.source]} class="" /></span>{view.sourceText}</span
          >{#if view.why}<span class="lk-why">{view.why}</span>{/if}</span
        >
        <span role="cell" class="posted-acct">
          {#if view.otherPath}
            <AcctPath path={view.otherPath} />
          {:else}
            <span class="acct-path"><span class="acct-leaf">{row.lines.length} lines</span></span>
            <span class="acct-tag-line">{names(row)}</span>
          {/if}
        </span>
        <span role="cell" class="posted-who">{who(row.postedBy)}</span>
        <span role="cell" class="posted-jid mono">
          <ManualPopover
            {row}
            {canPost}
            bind:open={() => opened === row.entryId, (v) => (opened = v ? row.entryId : opened === row.entryId ? null : opened)}
            oncorrect={(r) => oncorrect?.(r)}
          />
        </span>
        {#if view.signedCents !== null}
          <span role="cell" class="posted-amt draft-amount {view.signedCents > 0n ? 'positive' : 'negative'}">{signed(view.signedCents)}</span>
        {:else}
          <span role="cell" class="posted-amt draft-amount">{money(cents(row.amount))}</span>
        {/if}
      </div>
    {:else}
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
    {/if}
  {/each}
</div>
{#if total > rows.length}<p class="list-limit list-limit-end">Showing the latest {Math.min(rows.length, 100)} of {total}.</p>{/if}
