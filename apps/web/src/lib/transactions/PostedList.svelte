<script lang="ts">
  // The Posted tab: read-only, one row per posted bank transaction (rows of one entry sit together under one Journal ID), and one row per hand entry.
  import Icon from '../shell/Icon.svelte';
  import ImportPopover from '../journal/ImportPopover.svelte';
  import ManualPopover from '../journal/ManualPopover.svelte';
  import { manualView } from '../journal/posted';
  import type { ManualRow } from '../journal/types';
  import AcctPath from './AcctPath.svelte';
  import { shortDate, sourceLine } from './format';
  import { postedPath, postedTagLine } from './list';
  import { cents, money, signed } from './money';
  import { quickEligible, type CorrectionRefusal } from './correct-import';
  import type { JournalAnswer } from '../journal/requests';
  import QuickCategory from './QuickCategory.svelte';
  import { wasUngrouped } from './ungroup';
  import { depthOne, selectLabel, wasCombined } from './combine';
  import type { PickerParent, PostableAccount, PostedBy, PostedRow } from './types';

  let {
    rows,
    total,
    canPost = false,
    marked = null,
    opened = $bindable(null),
    oncorrect,
    entityId = '',
    entity = '',
    accounts = [],
    accountParents = [],
    oncorrectimport,
    onquickdone,
    onungroup,
    selectable = false,
    chosen = [],
    ontoggle,
  }: {
    rows: (PostedRow | ManualRow)[];
    total: number;
    canPost?: boolean;
    /** The entry just posted: its row carries the tint until the next change. */
    marked?: string | null;
    /** The entry whose Journal ID popover is open. */
    opened?: string | null;
    oncorrect?: (row: ManualRow) => void;
    entityId?: string;
    entity?: string;
    /** The manager's postable accounts, for Change category and the correction dialog. */
    accounts?: PostableAccount[];
    /** POLY-262 K3: the parents above the postable accounts that the picker draws and never offers. */
    accountParents?: PickerParent[];
    /** Correct entry on an imported entry, from its popover or from Change category. */
    oncorrectimport?: (row: PostedRow, o?: { pick: string | null; refused: CorrectionRefusal | null; markDescription: boolean }) => void;
    onquickdone?: (row: PostedRow, r: { kind: 'corrected'; answer: JournalAnswer; to: string } | { kind: 'unknown' } | { kind: 'reload' }) => void;
    /** POLY-222: Ungroup from an imported entry's popover. */
    onungroup?: (row: PostedRow) => void;
    /** POLY-223: a manager's tick box on each entry's first row, to combine entries. */
    selectable?: boolean;
    /** The entries ticked, by entry id. */
    chosen?: string[];
    ontoggle?: (entryId: string) => void;
  } = $props();
  /** The badge on an imported row whose entry replaced an earlier one: Ungrouped when the original went to more than one entry. */
  const badgeOf = (r: PostedRow) => (wasCombined(r.trail) ? 'Combined' : wasUngrouped(depthOne(r.trail).find((t) => t.role === 'original')) ? 'Ungrouped' : 'Corrected');
  const who = (by: PostedBy) => (by.kind === 'member' ? by.name : by.kind === 'former' ? 'A former member' : 'A manager');
  const ICON = { entry: 'pen-line', opening: 'flag', adjustment: 'scale' } as const;
  const isManual = (r: PostedRow | ManualRow): r is ManualRow => (r as { kind?: string }).kind === 'manual';
  const keyOf = (r: PostedRow | ManualRow) => (isManual(r) ? r.entryId : r.rawTransactionId);
  /** An imported entry's popover is the row's own; `opened` set to an entry id opens it on that entry's first row. */
  const firstOf = (r: PostedRow) => rows.find((x) => !isManual(x) && x.entryId === r.entryId) === r;
  /** The row that carries its entry's tick box: the entry's first on the list. */
  const leads = (r: PostedRow | ManualRow) => rows.find((x) => x.entryId === r.entryId) === r;
  const isOpen = (r: PostedRow) => opened === r.rawTransactionId || (opened === r.entryId && firstOf(r));
  /** The accounts a hand entry names, once each, in line order. */
  const names = (r: ManualRow) => [...new Set(r.lines.map((l) => l.path.split(' › ').at(-1) ?? l.path))].join(' · ');
</script>

{#snippet check(row: PostedRow | ManualRow)}
  {#if selectable}
    <span role="cell" class="posted-check"
      >{#if leads(row)}<input type="checkbox" class="pending-checkbox" aria-label={selectLabel(row)} checked={chosen.includes(row.entryId)} onchange={() => ontoggle?.(row.entryId)} />{/if}</span
    >
  {/if}
{/snippet}

<div class="posted-list" class:is-selectable={selectable} role="table" aria-label="Posted transactions" tabindex="-1">
  <div class="posted-row posted-head" role="row">
    {#if selectable}<span role="columnheader" class="posted-check"><span class="sr-only">Select</span></span>{/if}<span role="columnheader">Date</span><span role="columnheader">Payee</span><span role="columnheader">Category</span><span role="columnheader">Posted by</span><span
      role="columnheader">Journal ID</span
    ><span role="columnheader" class="posted-amt">Amount</span>
  </div>
  {#each rows as row, i (keyOf(row))}
    {#if isManual(row)}
      {@const view = manualView(row)}
      <div class="posted-row" class:is-new={marked === row.entryId} class:is-same-entry={rows[i - 1]?.journalNumber === row.journalNumber} class:is-selected={chosen.includes(row.entryId)} role="row" data-entry={row.entryId}>
        {@render check(row)}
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
            {entityId}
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
      {@const legTo = row.correctable === 'transfer' ? row.bankLines.find((l) => l.side === (amount < 0 ? 'debit' : 'credit')) : undefined}
      <div class="posted-row" class:is-new={marked === row.entryId} class:is-same-entry={rows[i - 1]?.journalNumber === row.journalNumber} class:is-selected={chosen.includes(row.entryId)} role="row" data-entry={row.entryId}>
        {@render check(row)}
        <span role="cell" class="posted-date">{shortDate(row.postedDate)}</span>
        <span role="cell" class="posted-payee"
          >{row.bankLines.length === 1 ? row.description : row.payee}{#if row.corrected && (firstOf(row) || !wasCombined(row.trail))}{' '}<span class="badge badge-corrected badge-sm"><span class="badge-dot"></span>{badgeOf(row)}</span>{/if}<span class="row-source"
            ><span class="icon"><Icon name="custodial" class="" /></span>{sourceLine(row.source)}</span
          >{#if row.correctable === 'transfer'}<span class="row-flag lk-shape">matched transfer — 1 entry</span>{/if}</span
        >
        {#if quickEligible(row, canPost)}
          <QuickCategory {row} {entityId} {entity} {accounts} {accountParents} ondone={(r) => onquickdone?.(row, r)} onedit={(o) => oncorrectimport?.(row, o)} />
        {:else}
          <span role="cell" class="posted-acct">
            {#if legTo}
              <AcctPath path={legTo.path} />
            {:else if path}
              <AcctPath {path} />
            {:else}
              <span class="acct-path"><span class="acct-leaf">Split · {row.lines.length} lines</span></span>
            {/if}
            {#if postedTagLine(row)}<span class="row-meta acct-tag-line">{postedTagLine(row)}</span>{/if}
          </span>
        {/if}
        <span role="cell" class="posted-who">{who(row.postedBy)}</span>
        <span role="cell" class="posted-jid mono">
          <ImportPopover
            {entityId}
            {row}
            {canPost}
            {accounts}
            bind:open={() => isOpen(row), (v) => (opened = v ? row.rawTransactionId : isOpen(row) ? null : opened)}
            oncorrect={(r) => oncorrectimport?.(r)}
            onungroup={(r) => onungroup?.(r)}
            onopenentry={(id) => (opened = id)}
            entryRows={rows.filter((x): x is PostedRow => !isManual(x) && x.entryId === row.entryId)}
          />
        </span>
        <span role="cell" class="posted-amt draft-amount {amount > 0n ? 'positive' : 'negative'}">{signed(amount)}</span>
      </div>
    {/if}
  {/each}
</div>
{#if total > rows.length}<p class="list-limit list-limit-end">Showing the latest {Math.min(rows.length, 100)} of {total}.</p>{/if}
