<script lang="ts">
  // An opened journal entry in the register and the Journal entries card (DESIGN § General Ledger: the `.correction-trail` block): every leg with its
  // tax treatment, and the trail where one exists. Read when it opens; three skeleton lines while it loads; a failed read offers Try again.
  import '../transactions/transactions.css';
  import '../journal/journal.css';
  import type { LedgerEntry } from '@poly/ledger/chart';
  import { tagName } from '../accounts/copy';
  import Icon from '../shell/Icon.svelte';
  import AcctPath from '../transactions/AcctPath.svelte';
  import { readEntry } from './api';
  import { blocksOf, debitFirst, legAmount } from './register';

  let {
    entityId,
    entryId,
    asOf,
    withWho = true,
    correctHref,
  }: { entityId: string; entryId: string; asOf: string; withWho?: boolean; correctHref: (e: LedgerEntry) => string } = $props();

  let state = $state<{ kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; entry: LedgerEntry }>({ kind: 'loading' });
  async function load() {
    state = { kind: 'loading' };
    const r = await readEntry(entityId, entryId);
    if (!r.ok && r.code === 'sign_in') return location.assign('/sign-in');
    state = r.ok ? { kind: 'ready', entry: r.data } : { kind: 'failed' };
  }
  $effect(() => {
    void load();
  });
</script>

<div class="correction-trail" data-testid="entry-detail">
  {#if state.kind === 'loading'}
    <div class="gl-trail-loading" role="status" aria-busy="true" data-testid="entry-loading">
      <span class="sr-only">Loading this entry</span>
      <div class="skeleton" style:width="60%"></div>
      <div class="skeleton" style:width="85%"></div>
      <div class="skeleton" style:width="70%"></div>
    </div>
  {:else if state.kind === 'failed'}
    <div class="gl-inline-error" role="alert">
      <Icon name="alert" class="text-destructive size-4" />
      <span><strong>Couldn’t load this entry.</strong>{' '}The server didn’t answer.</span>
      <button type="button" class="gl-btn" onclick={load}>Try again</button>
    </div>
  {:else}
    {#each blocksOf(state.entry, asOf, withWho) as b (b.key)}
      <div class="trail-label">{b.label}</div>
      {#each debitFirst(b.lines) as leg, i (i)}
        <div class="trail-row" class:trail-row-cr={leg.side === 'credit'} class:struck={b.struck} class:has-tag={leg.taxTag !== null} data-testid="entry-leg">
          <abbr class="leg-side" title={leg.side === 'debit' ? 'Debit' : 'Credit'}>{leg.side === 'debit' ? 'DR' : 'CR'}</abbr>
          {#if leg.taxTag}
            <span class="trail-acct" data-testid="leg-acct"><AcctPath path={leg.path} /><span class="acct-tag-line" data-testid="leg-tax">{leg.number} · {tagName(leg.taxTag)}</span></span>
          {:else}
            <span class="trail-acct" data-testid="leg-acct"><AcctPath path={leg.path} /></span>
          {/if}
          <span class="trail-dr">{leg.side === 'debit' ? legAmount(leg) : ''}</span><span class="trail-cr">{leg.side === 'credit' ? legAmount(leg) : ''}</span>
        </div>
      {/each}
    {/each}
    {#if state.entry.canCorrect}
      <div class="trail-actions"><a class="gl-btn" href={correctHref(state.entry)}>Correct entry</a></div>
    {/if}
  {/if}
</div>
