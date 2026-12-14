<script lang="ts">
  // The Journal ID of an imported entry on Posted, and its popover (POLY-219, DESIGN correct-imported.html): where it came from, its legs with the bank's locked,
  // the correction trail, and Correct entry for a manager. From a corrected entry, "corrects JE-n" shows the original in the same popover.
  import '../transactions/transactions.css';
  import './journal.css';
  import '../transactions/CorrectImportDialog.css';
  import { Popover } from 'bits-ui';
  import AcctPath from '../transactions/AcctPath.svelte';
  import Icon from '../shell/Icon.svelte';
  import { tagName } from '../accounts/copy';
  import { bankCents } from '../transactions/correct-import';
  import { dateTime, shortDate, sourceLine } from '../transactions/format';
  import { cents, money, signed } from '../transactions/money';
  import { journalId } from '../transactions/requests';
  import type { PostableAccount, PostedBy, PostedRow, Side } from '../transactions/types';

  let {
    row,
    open = $bindable(false),
    canPost,
    accounts = [],
    oncorrect,
  }: {
    row: PostedRow;
    open?: boolean;
    canPost: boolean;
    /** For a leg's tax treatment when the row does not carry it. */
    accounts?: PostableAccount[];
    oncorrect: (row: PostedRow) => void;
  } = $props();

  type Leg = { side: Side; amount: string; path: string; number: string | null; taxTag: string | null; bank: boolean };

  const who = (by: PostedBy) => (by.kind === 'member' ? by.name : by.kind === 'former' ? 'A former member' : 'A manager');
  const id = $derived(journalId(row.journalNumber));
  const bankPaths = $derived(new Set(row.bankLines.map((l) => l.path)));
  const tags = $derived(new Map<string, string | null>([...accounts.map((a) => [a.number, a.taxTag] as const), ...row.lines.map((l) => [l.number ?? '', l.taxTag] as const)]));
  const live = $derived<Leg[]>([
    ...row.lines.map((l) => ({ side: l.side, amount: l.amount, path: l.path ?? '', number: l.number, taxTag: l.taxTag, bank: false })),
    ...row.bankLines.map((l) => ({ side: l.side, amount: l.amount, path: l.path, number: null, taxTag: null, bank: true })),
  ]);
  /** Trail legs: the bank's first-ordered as the live entry draws them, the manager's first. */
  const legsOf = (lines: { side: Side; amount: string; path: string; number: string }[]): Leg[] => {
    const all = lines.map((l) => ({ side: l.side, amount: l.amount, path: l.path, number: l.number, taxTag: tags.get(l.number) ?? null, bank: bankPaths.has(l.path) }));
    return [...all.filter((l) => !l.bank), ...all.filter((l) => l.bank)];
  };
  const latest = <T extends { postedAt: string }>(list: T[]): T | undefined => [...list].sort((a, b) => b.postedAt.localeCompare(a.postedAt))[0];
  const original = $derived(latest(row.trail.filter((t) => t.role === 'original')));
  const reversal = $derived(latest(row.trail.filter((t) => t.role === 'reversal')));
  const src = $derived(`Imported from ${sourceLine(row.source)} · ${shortDate(row.postedDate)} · ${row.payee} · ${signed(bankCents(row))}`);
  /** The original, shown in place from "corrects JE-n" (#original-popover). */
  let showing = $state<'live' | 'original'>('live');
  $effect(() => {
    if (!open) showing = 'live';
  });
</script>

{#snippet legs(list: Leg[], struck = false)}
  {#each list as leg, i (i)}
    <div class="trail-row" class:struck class:has-tag={!leg.bank && leg.number}>
      <abbr class="leg-side" title={leg.side === 'debit' ? 'Debit' : 'Credit'}>{leg.side === 'debit' ? 'DR' : 'CR'}</abbr>
      {#if !leg.bank && leg.number}
        <span class="trail-acct"><AcctPath path={leg.path} /><span class="acct-tag-line">{leg.number}{#if leg.taxTag}{' · '}{tagName(leg.taxTag)}{/if}</span></span>
      {:else}
        <AcctPath path={leg.path} />
      {/if}
      {#if leg.bank}<span class="icon icon-xs ci-leg-lock" title="From the bank"><Icon name="lock" class="" /></span>{/if}
      <span>{money(cents(leg.amount))}</span>
    </div>
  {/each}
{/snippet}

{#snippet source()}
  <div class="ci-pop-src"><span class="icon icon-sm"><Icon name="custodial" class="" /></span><span>{src}</span></div>
{/snippet}

<Popover.Root bind:open>
  <Popover.Trigger class="je-link" aria-haspopup="dialog">{id}</Popover.Trigger>
  <Popover.Content
    role="dialog"
    class="je-popover posted-pop je-pop-manual je-popover-layer {row.corrected ? 'ci-pop-tall' : ''}"
    aria-label="Journal entry {showing === 'original' && original ? journalId(original.journalNumber) : id}"
    side="bottom"
    align="end"
    sideOffset={6}
    collisionPadding={12}
  >
    {#if showing === 'original' && original}
      {@const oid = journalId(original.journalNumber)}
      <div class="je-popover-head">
        <span class="je-id">{oid}</span>
        <span class="je-popover-meta">{shortDate(original.postingDate)} · {who(original.postedBy)} · logged {dateTime(original.postedAt)}</span>
        <span class="badge badge-reversed badge-sm">Reversed</span>
      </div>
      <div class="je-popover-body">
        <div class="ci-corrected-by">
          Reversed by <span class="mono">{reversal ? journalId(reversal.journalNumber) : ''}</span> and replaced by {id}, {who(row.postedBy)}, {dateTime(row.postedAt)}. The bank transaction now belongs to {id}.
        </div>
        {@render source()}
        <div class="correction-trail">
          <div class="trail-label">Legs</div>
          {@render legs(legsOf(original.lines), true)}
        </div>
      </div>
      <div class="je-popover-foot">
        <button class="btn btn-outline btn-sm" type="button" onclick={() => (showing = 'live')}>Open {id}</button>
      </div>
    {:else}
      <div class="je-popover-head">
        <span class="je-id">{id}</span>
        {#if row.corrected}
          <span class="je-popover-meta">{shortDate(row.postedDate)} · logged {dateTime(row.postedAt)}</span>
          <span class="badge badge-corrected badge-sm"><span class="badge-dot"></span>Corrected</span>
        {:else}
          <span class="je-popover-meta">{shortDate(row.postedDate)} · {who(row.postedBy)} · logged {dateTime(row.postedAt)}</span>
          <span class="badge badge-outline badge-sm">Posted</span>
        {/if}
      </div>
      <div class="je-popover-body">
        {#if row.corrected && original}
          <div class="ci-corrected-by">
            Corrected by {#if row.postedBy.kind === 'member'}<strong>{row.postedBy.name}</strong>{:else}{who(row.postedBy).toLowerCase()}{/if} on {dateTime(row.postedAt)} · corrects
            <button class="je-link mono link-btn" type="button" onclick={() => (showing = 'original')}>{journalId(original.journalNumber)}</button>
          </div>
        {/if}
        {#if row.correctable !== 'transfer'}{@render source()}{/if}
        <div class="correction-trail">
          <div class="trail-label">{row.correctable === 'transfer' ? 'Legs · matched transfer' : 'Legs'}</div>
          {@render legs(live)}
          {#each [...row.trail].sort((x, y) => x.postedAt.localeCompare(y.postedAt) || (x.role === 'original' ? -1 : 1)) as t (t.journalNumber)}
            {#if t.role === 'original'}
              <div class="trail-label">Original entry {journalId(t.journalNumber)} ({shortDate(t.postingDate)}) — reversed</div>
              {@render legs(legsOf(t.lines), true)}
            {:else}
              <div class="trail-label">Reversal of {original ? journalId(original.journalNumber) : ''}: {journalId(t.journalNumber)} ({shortDate(t.postingDate)})</div>
              {@render legs(legsOf(t.lines))}
            {/if}
          {/each}
        </div>
        {#if row.correctable === 'transfer'}
          <p class="ci-pop-note">Both lines come from bank feeds, so this entry has no line of yours to correct.</p>
        {/if}
      </div>
      {#if canPost && row.correctable !== 'transfer'}
        <div class="je-popover-foot">
          <button
            class="btn btn-outline btn-sm"
            type="button"
            aria-haspopup="dialog"
            onclick={() => {
              open = false;
              oncorrect(row);
            }}>Correct entry</button
          >
        </div>
      {/if}
    {/if}
  </Popover.Content>
</Popover.Root>
