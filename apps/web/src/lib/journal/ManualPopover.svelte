<script lang="ts">
  // The Journal ID of a hand entry on Posted, and its popover: the legs, the correction trail, and Correct entry for a manager (DESIGN § Journal entries by hand).
  import '../transactions/transactions.css';
  import './journal.css';
  import { Popover } from 'bits-ui';
  import AcctPath from '../transactions/AcctPath.svelte';
  import { INACTIVE_COPY } from '../accounts/copy-manage';
  import { dateTime, shortDate } from '../transactions/format';
  import { cents, money } from '../transactions/money';
  import { journalId } from '../transactions/requests';
  import type { PostedBy } from '../transactions/types';
  import type { ManualLeg, ManualRow } from './types';
  import { SOURCE_LABEL } from './copy';
  import { originalNoun } from './posted';
  import Icon from '../shell/Icon.svelte';
  import { entryLink } from '../gl/journal';
  import { debitFirst } from '../gl/register';
  import { tagName } from '../accounts/copy';

  let {
    row,
    entityId = '',
    open = $bindable(false),
    canPost,
    oncorrect,
  }: {
    row: ManualRow;
    /** POLY-206: the entity, for Open in General Ledger. */
    entityId?: string;
    open?: boolean;
    canPost: boolean;
    oncorrect: (row: ManualRow) => void;
  } = $props();

  const who = (by: PostedBy) => (by.kind === 'member' ? by.name : by.kind === 'former' ? 'A former member' : 'A manager');
  const id = $derived(journalId(row.journalNumber));
</script>

{#snippet legs(list: ManualLeg[], struck = false)}
  {#each debitFirst(list) as leg, i (i)}
    <div class="trail-row" class:trail-row-cr={leg.side === 'credit'} class:struck class:has-tag={leg.taxTag !== null}>
      <abbr class="leg-side" title={leg.side === 'debit' ? 'Debit' : 'Credit'}>{leg.side === 'debit' ? 'DR' : 'CR'}</abbr>
      <span class="leg-acct" data-testid="leg-acct"><AcctPath path={leg.path} />{#if leg.inactive}{' '}<span class="leg-inactive text-muted-foreground text-xs" title={INACTIVE_COPY.badgeTip}>(inactive)</span>{/if}{#if leg.taxTag}<span class="acct-tag-line">{leg.number}{' · '}{tagName(leg.taxTag)}</span>{/if}</span>
      <span class="trail-dr">{leg.side === 'debit' ? money(cents(leg.amount)) : ''}</span><span class="trail-cr">{leg.side === 'credit' ? money(cents(leg.amount)) : ''}</span>
    </div>
  {/each}
{/snippet}

<Popover.Root bind:open>
  <Popover.Trigger class="je-link" aria-haspopup="dialog">{id}</Popover.Trigger>
  <Popover.Content role="dialog" class="je-popover posted-pop je-pop-manual je-popover-layer" aria-label="Journal entry {id}" side="bottom" align="end" sideOffset={6} collisionPadding={12}>
    <div class="je-popover-head">
      <span class="je-id">{id}</span>
      <span class="je-popover-meta">{shortDate(row.postedDate)} · {who(row.postedBy)} · logged {dateTime(row.postedAt)}</span>
      <span class="badge badge-outline badge-sm">Posted</span>
    </div>
    <div class="je-popover-body">
      <div class="correction-trail">
        <div class="trail-label">Legs · {SOURCE_LABEL[row.source]}</div>
        {@render legs(row.lines)}
        {#if row.source === 'adjustment'}
          <div class="trail-label">Reason</div>
          <p class="lk-reason">{row.description}</p>
        {/if}
        {#each [...row.trail].sort((x, y) => (x.role === 'original' ? 0 : 1) - (y.role === 'original' ? 0 : 1)) as t (t.journalNumber)}
          {#if t.role === 'original'}
            <div class="trail-label">{originalNoun(row.trail, t)} {journalId(t.journalNumber)} ({shortDate(t.postingDate)}) — reversed</div>
            {@render legs(t.lines, true)}
          {:else}
            <div class="trail-label">Reversal of {journalId(row.trail.find((o) => o.role === 'original')?.journalNumber ?? t.journalNumber)}: {journalId(t.journalNumber)} ({shortDate(t.postingDate)})</div>
            {@render legs(t.lines)}
          {/if}
        {/each}
      </div>
    </div>
    <!-- POLY-206: Open in General Ledger at the footer's left for every role; Correct entry, a manager's, at its right. -->
    <div class="je-popover-foot spread">
      <a class="je-link je-pop-gl" href={entryLink(entityId, row.entryId, row.journalNumber)}>Open in General Ledger<Icon name="arrowRight" class="size-4" /></a>
      {#if canPost}
        <button
          class="btn btn-outline btn-sm"
          type="button"
          aria-haspopup="dialog"
          onclick={() => {
            open = false;
            oncorrect(row);
          }}>Correct entry</button
        >
      {/if}
    </div>
  </Popover.Content>
</Popover.Root>
