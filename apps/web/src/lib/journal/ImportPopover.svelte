<script lang="ts">
  // The Journal ID of an imported entry on Posted, and its popover (POLY-219, DESIGN correct-imported.html): where it came from, its legs with the bank's locked,
  // the correction trail, and Correct entry for a manager. From a corrected entry, "corrects JE-n" shows the original in the same popover.
  import { debitFirst } from '../gl/register';
  import '../transactions/transactions.css';
  import './journal.css';
  import '../transactions/CorrectImportDialog.css';
  import '../transactions/CombineDialog.css';
  import { Popover } from 'bits-ui';
  import AcctPath from '../transactions/AcctPath.svelte';
  import Icon from '../shell/Icon.svelte';
  import { tagName } from '../accounts/copy';
  import { bankCents } from '../transactions/correct-import';
  import { dateTime, shortDate, sourceLine } from '../transactions/format';
  import { cents, money, signed } from '../transactions/money';
  import { journalId } from '../transactions/requests';
  import type { PostableAccount, PostedBy, PostedRow, Side } from '../transactions/types';
  import { TRANSFER_NOTE, UNMATCHED_NOTE, wasUngrouped } from '../transactions/ungroup';
  import { depthOne, originalsWithReversals, wasCombined } from '../transactions/combine';
  import { originalNoun } from './posted';
  import { entryLink } from '../gl/journal';

  let {
    row,
    entityId = '',
    open = $bindable(false),
    canPost,
    accounts = [],
    oncorrect,
    onungroup,
    onopenentry,
    entryRows = [],
  }: {
    row: PostedRow;
    /** POLY-206: the entity, for Open in General Ledger. */
    entityId?: string;
    /** POLY-223: the entry's rows on Posted, for an original's payee in a combined entry's trail. */
    entryRows?: PostedRow[];
    open?: boolean;
    canPost: boolean;
    /** For a leg's tax treatment when the row does not carry it. */
    accounts?: PostableAccount[];
    oncorrect: (row: PostedRow) => void;
    /** POLY-222: Ungroup, from a grouped entry or a matched transfer. */
    onungroup?: (row: PostedRow) => void;
    /** POLY-222: Open JE-n from an ungrouped original: that entry's popover. */
    onopenentry?: (entryId: string) => void;
  } = $props();

  type Leg = { side: Side; amount: string; path: string; number: string | null; taxTag: string | null; bank: boolean };

  const who = (by: PostedBy) => (by.kind === 'member' ? by.name : by.kind === 'former' ? 'A former member' : 'A manager');
  const id = $derived(journalId(row.journalNumber));
  const glHref = $derived(entryLink(entityId, row.entryId, row.journalNumber));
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
  const original = $derived(latest(depthOne(row.trail).filter((t) => t.role === 'original')));
  const reversal = $derived(latest(depthOne(row.trail).filter((t) => t.role === 'reversal')));
  /** POLY-223: the entry combines two or more originals, each named with the reversal of it, oldest Journal ID first. */
  const combined = $derived(wasCombined(row.trail));
  const originals = $derived(originalsWithReversals(row.trail));
  /** The combined entry's original shown in place, by journal number. */
  let shownOriginal = $state<string | null>(null);
  const picked = $derived(originals.find((o) => o.original.journalNumber === shownOriginal) ?? null);
  /** A combined entry's original's import line: one bank transaction names the row's payee it now sits on, several name none. */
  function combinedSrc(o: (typeof originals)[number]['original']): string {
    const bank = o.lines.filter((l) => bankPaths.has(l.path));
    const sum = bank.reduce((t, l) => t + (l.side === 'debit' ? cents(l.amount) : -cents(l.amount)), 0n);
    const payee = bank.length === 1 ? (entryRows.find((r) => cents(r.amount) === sum)?.payee ?? row.payee) : null;
    return `Imported from ${sourceLine(row.source)} · ${shortDate(o.postingDate)} · ${payee ?? `${bank.length} bank transactions`} · ${signed(sum)}`;
  }
  const bankCountOf = (o: (typeof originals)[number]['original']) => o.lines.filter((l) => bankPaths.has(l.path)).length;
  const src = $derived(
    `Imported from ${sourceLine(row.source)} · ${shortDate(row.postedDate)} · ${row.bankLines.length > 1 ? `${row.description.trim() ? `${row.description} · ` : ''}${row.bankLines.length} bank transactions` : row.payee} · ${signed(bankCents(row))}`,
  );
  /** POLY-222: the original was ungrouped (replaced by more than one entry), and the entries that replaced it beside this one. */
  const ungrouped = $derived(wasUngrouped(original));
  const replacedBy = $derived(original?.replacedBy ?? []);
  const siblings = $derived(replacedBy.filter((s) => s.entryId !== row.entryId));
  const ungroupable = $derived(row.ungroupable);
  const transfer = $derived(row.correctable === 'transfer');
  /** The original's bank legs, signed debit positive: its import line in place. With 2 or more it names no payee (ruling note on V1, form b). */
  const originalSrc = $derived.by(() => {
    if (!original) return src;
    const bank = original.lines.filter((l) => bankPaths.has(l.path));
    const sum = bank.reduce((t, l) => t + (l.side === 'debit' ? cents(l.amount) : -cents(l.amount)), 0n);
    return `Imported from ${sourceLine(row.source)} · ${shortDate(original.postingDate)} · ${bank.length > 1 ? `${bank.length} bank transactions` : row.payee} · ${signed(sum)}`;
  });
  /** The original, shown in place from "corrects JE-n" (#original-popover). */
  let showing = $state<'live' | 'original'>('live');
  /** From an ungrouped original: this entry in place, another in its own popover. */
  function openEntry(entryId: string) {
    if (entryId === row.entryId) return void (showing = 'live');
    open = false;
    onopenentry?.(entryId);
  }
  $effect(() => {
    if (!open) {
      showing = 'live';
      shownOriginal = null;
    }
  });
</script>

{#snippet legs(list: Leg[], struck = false)}
  {#each debitFirst(list) as leg, i (i)}
    <div class="trail-row" class:trail-row-cr={leg.side === 'credit'} class:struck class:has-tag={!leg.bank && leg.number}>
      <abbr class="leg-side" title={leg.side === 'debit' ? 'Debit' : 'Credit'}>{leg.side === 'debit' ? 'DR' : 'CR'}</abbr>
      {#if !leg.bank && leg.number}
        <span class="trail-acct" data-testid="leg-acct"><AcctPath path={leg.path} /><span class="acct-tag-line">{leg.number}{#if leg.taxTag}{' · '}{tagName(leg.taxTag)}{/if}</span></span>
      {:else}
        <span class="trail-acct" data-testid="leg-acct"><AcctPath path={leg.path} /></span>
      {/if}
      {#if leg.bank}<span class="icon icon-xs ci-leg-lock" title="From the bank"><Icon name="lock" class="" /></span>{/if}
      <span class="trail-dr">{leg.side === 'debit' ? money(cents(leg.amount)) : ''}</span><span class="trail-cr">{leg.side === 'credit' ? money(cents(leg.amount)) : ''}</span>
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
    {#if showing === 'original' && combined && picked}
      {@const o = picked.original}
      {@const others = originals.filter((x) => x.original.journalNumber !== o.journalNumber).map((x) => journalId(x.original.journalNumber))}
      {@const n = bankCountOf(o)}
      <div class="je-popover-head">
        <span class="je-id">{journalId(o.journalNumber)}</span>
        <span class="je-popover-meta">{shortDate(o.postingDate)} · {who(o.postedBy)} · logged {dateTime(o.postedAt)}</span>
        <span class="badge badge-reversed badge-sm">Reversed</span>
      </div>
      <div class="je-popover-body">
        <div class="ci-corrected-by">
          Reversed by <span class="mono">{picked.reversal ? journalId(picked.reversal.journalNumber) : ''}</span> and combined into <button class="je-link mono link-btn" type="button" onclick={() => (showing = 'live')}>{id}</button> with {#each others as x, i (x)}{#if i > 0}{i === others.length - 1 ? ' and ' : ', '}{/if}<span class="mono">{x}</span>{/each}, {who(row.postedBy)}, {dateTime(row.postedAt)}. {n > 1 ? `Its ${n} bank transactions now belong to` : 'Its bank transaction now belongs to'}
          <span class="mono">{id}</span>.
        </div>
        <div class="ci-pop-src"><span class="icon icon-sm"><Icon name="custodial" class="" /></span><span>{combinedSrc(o)}</span></div>
        <div class="correction-trail">
          <div class="trail-label">Legs</div>
          {@render legs(legsOf(o.lines), true)}
        </div>
      </div>
      <div class="je-popover-foot">
        <div class="ci-pop-btns"><button class="btn btn-outline btn-sm" type="button" onclick={() => (showing = 'live')}>Open {id}</button></div>
      </div>
    {:else if showing === 'original' && original}
      {@const oid = journalId(original.journalNumber)}
      <div class="je-popover-head">
        <span class="je-id">{oid}</span>
        <span class="je-popover-meta">{shortDate(original.postingDate)} · {who(original.postedBy)} · logged {dateTime(original.postedAt)}</span>
        <span class="badge badge-reversed badge-sm">Reversed</span>
      </div>
      <div class="je-popover-body">
        {#if ungrouped}
          <div class="ci-corrected-by">
            Reversed by <span class="mono">{reversal ? journalId(reversal.journalNumber) : ''}</span> and ungrouped into {#each replacedBy as s, i (s.entryId)}{#if i > 0}{i === replacedBy.length - 1 ? ' and ' : ', '}{/if}{#if replacedBy.length > 2 || s.entryId === row.entryId}<button
                  class="je-link mono link-btn"
                  type="button"
                  onclick={() => openEntry(s.entryId)}>{journalId(s.journalNumber)}</button
                >{:else}<span class="mono">{journalId(s.journalNumber)}</span>{/if}{/each}, {who(row.postedBy)}, {dateTime(row.postedAt)}. Each bank transaction now belongs to one of them.
          </div>
          <div class="ci-pop-src"><span class="icon icon-sm"><Icon name="custodial" class="" /></span><span>{originalSrc}</span></div>
        {:else}
          <div class="ci-corrected-by">
            Reversed by <span class="mono">{reversal ? journalId(reversal.journalNumber) : ''}</span> and replaced by {id}, {who(row.postedBy)}, {dateTime(row.postedAt)}. The bank transaction now belongs to {id}.
          </div>
          {@render source()}
        {/if}
        <div class="correction-trail">
          <div class="trail-label">Legs</div>
          {@render legs(legsOf(original.lines), true)}
        </div>
      </div>
      {#if !ungrouped}
        <div class="je-popover-foot">
          <button class="btn btn-outline btn-sm" type="button" onclick={() => (showing = 'live')}>Open {id}</button>
        </div>
      {:else if replacedBy.length === 2}
        <div class="je-popover-foot">
          <div class="ci-pop-btns">
            {#each replacedBy as s (s.entryId)}<button class="btn btn-outline btn-sm" type="button" onclick={() => openEntry(s.entryId)}>Open {journalId(s.journalNumber)}</button>{/each}
          </div>
        </div>
      {/if}
    {:else}
      <div class="je-popover-head">
        <span class="je-id">{id}</span>
        {#if row.corrected}
          <span class="je-popover-meta">{shortDate(row.postedDate)} · logged {dateTime(row.postedAt)}</span>
          <span class="badge badge-corrected badge-sm"><span class="badge-dot"></span>{combined ? 'Combined' : ungrouped ? 'Ungrouped' : 'Corrected'}</span>
        {:else}
          <span class="je-popover-meta">{shortDate(row.postedDate)} · {who(row.postedBy)} · logged {dateTime(row.postedAt)}</span>
          <span class="badge badge-outline badge-sm">Posted</span>
        {/if}
      </div>
      <div class="je-popover-body">
        {#if combined}
          <div class="ci-corrected-by">
            Combined by {#if row.postedBy.kind === 'member'}<strong>{row.postedBy.name}</strong>{:else}{who(row.postedBy).toLowerCase()}{/if} on {dateTime(row.postedAt)} · from {#each originals as o, i (o.original.journalNumber)}{#if i > 0}{i === originals.length - 1 ? ' and ' : ', '}{/if}<button
                class="je-link mono link-btn"
                type="button"
                onclick={() => {
                  shownOriginal = o.original.journalNumber;
                  showing = 'original';
                }}>{journalId(o.original.journalNumber)}</button
              >{/each}
          </div>
        {:else if row.corrected && original && ungrouped}
          <div class="ci-corrected-by">
            Ungrouped by {#if row.postedBy.kind === 'member'}<strong>{row.postedBy.name}</strong>{:else}{who(row.postedBy).toLowerCase()}{/if} on {dateTime(row.postedAt)} · from
            <button class="je-link mono link-btn" type="button" onclick={() => (showing = 'original')}>{journalId(original.journalNumber)}</button>{#if siblings.length}, with {#each siblings as s, i (s.entryId)}{#if i > 0}{i === siblings.length - 1 ? ' and ' : ', '}{/if}<span class="mono">{journalId(s.journalNumber)}</span>{/each}{/if}
          </div>
        {:else if row.corrected && original}
          <div class="ci-corrected-by">
            Corrected by {#if row.postedBy.kind === 'member'}<strong>{row.postedBy.name}</strong>{:else}{who(row.postedBy).toLowerCase()}{/if} on {dateTime(row.postedAt)} · corrects
            <button class="je-link mono link-btn" type="button" onclick={() => (showing = 'original')}>{journalId(original.journalNumber)}</button>
          </div>
        {/if}
        {#if row.correctable !== 'transfer' || combined}{@render source()}{/if}
        <div class="correction-trail">
          <div class="trail-label">{row.correctable === 'transfer' && !combined ? 'Legs · matched transfer' : 'Legs'}</div>
          {@render legs(live)}
          {#if combined}
            {#each originals as o (o.original.journalNumber)}
              <div class="trail-label">Original entry <span class="nowrap">{journalId(o.original.journalNumber)}</span> ({shortDate(o.original.postingDate)}) — reversed by <span class="nowrap">{o.reversal ? journalId(o.reversal.journalNumber) : ''}</span></div>
              {@render legs(legsOf(o.original.lines), true)}
            {/each}
          {:else}{#each [...row.trail].sort((x, y) => x.postedAt.localeCompare(y.postedAt) || (x.role === 'original' ? -1 : 1)) as t (t.journalNumber)}
            {#if t.role === 'original'}
              <div class="trail-label">{originalNoun(row.trail, t)} {journalId(t.journalNumber)} ({shortDate(t.postingDate)}) — reversed</div>
              {@render legs(legsOf(t.lines), true)}
            {:else}
              <div class="trail-label">Reversal of {original ? journalId(original.journalNumber) : ''}: {journalId(t.journalNumber)} ({shortDate(t.postingDate)})</div>
              {@render legs(legsOf(t.lines))}
            {/if}
          {/each}{/if}
        </div>
        {#if transfer && !combined}
          <p class="ci-pop-note">{TRANSFER_NOTE}</p>
        {/if}
      </div>
        {#snippet ungroupButton()}
          {#if ungroupable === 'unmatched'}
            <button class="btn btn-outline btn-sm" type="button" aria-disabled="true" aria-describedby="ug-unm-why-{row.rawTransactionId}">Ungroup</button>
          {:else}
            <button
              class="btn btn-outline btn-sm"
              type="button"
              aria-haspopup="dialog"
              onclick={() => {
                open = false;
                onungroup?.(row);
              }}>Ungroup</button
            >
          {/if}
        {/snippet}
        {#snippet correctButton()}
          <button
            class="btn btn-outline btn-sm"
            type="button"
            aria-haspopup="dialog"
            onclick={() => {
              open = false;
              oncorrect(row);
            }}>Correct entry</button
          >
        {/snippet}
      <!-- POLY-206: Open in General Ledger sits at the footer's left for every role; the actions, a manager's, at its right. -->
      {@const canUngroup = canPost && ungroupable !== 'one_line'}
      <div class="je-popover-foot spread" class:ug-foot-note={canUngroup && ungroupable === 'unmatched'}>
        {#if canUngroup && ungroupable === 'unmatched'}<p class="ci-pop-note" id="ug-unm-why-{row.rawTransactionId}">{UNMATCHED_NOTE}</p>{/if}
        <a class="je-link je-pop-gl" href={glHref}>Open in General Ledger<Icon name="arrowRight" class="size-4" /></a>
        {#if canPost && transfer && canUngroup}
          {@render ungroupButton()}
        {:else if canPost && canUngroup}
          <div class="ci-pop-btns">{@render ungroupButton()}{@render correctButton()}</div>
        {:else if canPost && !transfer}
          {@render correctButton()}
        {/if}
      </div>
    {/if}
  </Popover.Content>
</Popover.Root>
