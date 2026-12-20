<script lang="ts">
  // General Ledger › Chart of accounts (chart-of-accounts.html: loading, list, empty, viewer, empty-viewer, tax-treatments, add, custodial, rename, menu, remove, inactive).
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import type { ComponentProps } from 'svelte';
  import { journalId } from '../transactions/requests';
  import { longDate } from '../transactions/format';
  import AdjustDialog from '../journal/AdjustDialog.svelte';
  import EntryDialog from '../journal/EntryDialog.svelte';
  import JournalToast, { type Note } from '../journal/JournalToast.svelte';
  import OpeningDialog from '../journal/OpeningDialog.svelte';
  import type { EntryAccount, LinkedTarget } from '../journal/types';
  import NewAccountDialog from '../custodial/NewAccountDialog.svelte';
  import Icon from '../shell/Icon.svelte';
  import { withEntity } from '../shell/shell-data';
  import { setInactive } from './api';
  import ActionsMenu from './ActionsMenu.svelte';
  import AddDialog from './AddDialog.svelte';
  import { ENTRY_MENU as J } from '../journal/copy';
  import { ACCT_COPY as C, FIND_COPY as F, tagGloss, tagName } from './copy';
  import { dayBefore } from '../custodial/feed';
  import { CUSTODIAL_ADDED, INACTIVE_COPY as I, TYPE_HELP, TYPE_HELP_GENERAL } from './copy-manage';
  import InactiveDialog from './InactiveDialog.svelte';
  import RemoveDialog from './RemoveDialog.svelte';
  import EditDialog from './EditDialog.svelte';
  import MoveDialog from './MoveDialog.svelte';
  import { moveTargets } from '@poly/ledger/chart';
  import { numberWidth, treeOf } from './move';
  import './chart-deep.css';
  import ContraBadge from './ContraBadge.svelte';
  import type { CategoryAccount, CategoryList, CustodialType } from './types';
  import { groupHasChildren, INDENT_STEP, isBare, isMutedRow, lockOf, isSubgroup, marked as markParts, matchSpans, nameIndent, pathOf, rowsOf, tagsFor } from './view';
  import { allClosed, countsUnder, keepClosed, keptClosed, startClosed, visibleRows } from './tree';
  import { CHART_COPY as G } from '../gl/copy';
  import { chartFigure, computedFigure, computedLabels, equityExtra, equityTail, nothingPosted, rangeText } from '../gl/figures';

  let {
    list,
    entity,
    canEdit,
    entryAccounts = [],
  }: { list: CategoryList | null; entity: { id: string; name: string }; canEdit: boolean; entryAccounts?: EntryAccount[] } = $props();

  const canManage = $derived(canEdit);
  const rows = $derived(list ? rowsOf(list) : []);
  const bare = $derived(list ? isBare(list) : false);
  const groups = $derived(list ? list.accounts.filter((a) => a.isGroup).sort((a, b) => (a.number < b.number ? -1 : 1)) : []);

  // Long lists (DESIGN § Chart templates): disclosures, counts and Find. Open and closed are kept per entity while the page is open;
  // a search shows everything open, and what is closed during it is forgotten when the text changes.
  const under = $derived(countsUnder(rows));
  let closed = $state<Set<string>>(new Set());
  let closedIn = $state<string | null>(null);
  $effect.pre(() => {
    if (closedIn === entity.id || rows.length === 0) return;
    closed = keptClosed(entity.id) ?? startClosed(rows);
    closedIn = entity.id;
  });
  let query = $state('');
  let searchClosed = $state<Set<string>>(new Set());
  const searching = $derived(query.trim() !== '');
  const view = $derived(visibleRows(rows, searching ? searchClosed : closed, query));
  const isOpen = (id: string) => !(searching ? searchClosed : closed).has(id);
  function toggle(id: string) {
    const next = new Set(searching ? searchClosed : closed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    if (searching) searchClosed = next;
    else keepClosed(entity.id, (closed = next));
  }
  /** A shaded row: a top level (bold, `bg-muted/50`) or an expense group under Expenses (the lighter band, the same weight). */
  const shade = (r: CategoryAccount) => (r.parentId === null ? 'bg-muted/50 font-medium' : isSubgroup(r) ? 'cat-subgroup bg-muted/35 font-medium' : '');
  const setAll = (next: Set<string>) => keepClosed(entity.id, (closed = next));
  const parts = (r: { number: string; name: string }) => markParts(r.name, searching ? matchSpans(r, query) : null);

  let adding = $state<{ parentId: string | null } | null>(null);
  let custodial = $state<{ types: CustodialType[]; row: CategoryAccount | null; known: Set<string> } | null>(null);
  let pending = $state<{ name: string; known: Set<string> } | null>(null);
  let editing = $state<CategoryAccount | null>(null);
  let deactivating = $state<CategoryAccount | null>(null);
  let removing = $state<CategoryAccount | null>(null);
  // Move (POLY-212): the account and where it may go, read when its menu opens.
  let moving = $state<CategoryAccount | null>(null);
  const targetsOf = (a: CategoryAccount) => moveTargets(treeOf(list!), a.id);
  const systemKeys = $derived(new Map(entryAccounts.map((e) => [e.id, e.systemKey ?? null])));
  const numW = $derived(list ? numberWidth(list.accounts) : null);
  /** After a move the moved row shows in its new place: every account above it is opened. */
  // The new parent did not move, so the chart as read before the move knows every account above it.
  async function moved(text: string, id: string, parentId: string) {
    const byId = new Map((list?.accounts ?? []).map((a) => [a.id, a]));
    const next = new Set(closed);
    for (let p: string | null = parentId; p; p = byId.get(p)?.parentId ?? null) next.delete(p);
    keepClosed(entity.id, (closed = next));
    await invalidateAll();
    done(text, id);
  }
  // Hand entries (POLY-211): New journal entry on an account, Set opening balance, the toast after one posts, and the offer after Add account.
  let entering = $state<CategoryAccount | null>(null);
  let opening = $state<CategoryAccount | null>(null);
  let adjusting = $state<CategoryAccount | null>(null);
  let note = $state<Note | null>(null);
  let offer = $state<string | null>(null);
  let opener = $state<HTMLElement | null>(null);
  let marked = $state<string | null>(null);
  let toast = $state<{ text: string; refused: boolean; lead?: string } | null>(null);
  const back = () => opener;
  function open(e: Event & { currentTarget: HTMLElement }, what: () => void) {
    opener = e.currentTarget;
    what();
  }
  // A menu item closes its menu, whose trigger then holds the focus the dialog gives back to.
  function fromMenu(trigger: string, what: () => void) {
    opener = document.getElementById(trigger);
    what();
  }
  const done = (text: string, id: string) => ((toast = { text, refused: false }), (note = null), (marked = id), (offer = null));
  /** After Add account: an asset or a liability may be given its opening balance from the toast. */
  function added(text: string, id: string) {
    done(text, id);
    const parent = list?.accounts.find((a) => a.id === adding?.parentId);
    if (parent && (parent.class === 'asset' || parent.class === 'liability') && !parent.inactive) offer = id;
  }
  const handDone: ComponentProps<typeof EntryDialog>['ondone'] = async (r) => {
    if (r.kind === 'unknown') return void (await invalidateAll());
    if (r.kind === 'reload') return location.reload();
    const entryId = r.answer.posted?.entryId;
    const wasEntry = entering !== null;
    const wasAdjust = adjusting !== null;
    const what = entering ?? adjusting ?? opening;
    entering = null;
    opening = null;
    adjusting = null;
    await invalidateAll();
    if (!entryId || !r.answer.posted || !what) return;
    toast = null;
    marked = what.id;
    note = { kind: wasEntry ? 'posted' : wasAdjust ? 'adjustment' : 'opening', jid: journalId(r.answer.posted.journalNumber), text: r.summary.text, amount: r.summary.amount, entryId };
  };
  const entryHref = (entryId: string) => `/transactions?${new URLSearchParams({ entity: entity.id, entry: entryId })}`;
  const optionOf = (a: CategoryAccount) => ({ id: a.id, number: a.number, name: a.name, path: [pathOf(list!, a), a.name].filter(Boolean).join(' › '), class: a.class as 'asset' | 'liability', normalSide: a.normalSide, contra: a.contra, inactive: a.inactive });
  /** A linked account's cash or liability line, as Adjust balance and Set opening balance read it. Its staged drafts are the Custodial Accounts card's to name. */
  const targetOf = (a: CategoryAccount): LinkedTarget => {
    const c = a.custodial!;
    return {
      custodialId: c.id,
      custodialName: c.name,
      institution: c.institution,
      last4: c.numberLast4,
      accountType: c.accountType as LinkedTarget['accountType'],
      account: optionOf(a) as LinkedTarget['account'],
      feedStart: a.feedRanges[0]?.start ?? null,
      adjustFrom: (a.feedRanges.find((r) => r.end === null) ?? a.feedRanges.at(-1))?.start ?? null,
      adjustTo: a.feedRanges.at(-1)?.end ? dayBefore(a.feedRanges.at(-1)!.end!) : null,
      staged: null,
    };
  };
  const linkedOf = (a: CategoryAccount) => (a.custodial && a.canAdjust ? (({ custodialName, institution, last4, accountType, feedStart }) => ({ custodialName, institution, last4, accountType, feedStart, feedStarts: a.feedRanges.map((r) => r.start) }))(targetOf(a)) : null);
  const offered = $derived(offer && list ? (list.accounts.find((a) => a.id === offer) ?? null) : null);

  // Yes then Continue: this dialog gives way to New custodial account, which offers the types that sit where it was opened.
  function toCustodial(types: CustodialType[], row: CategoryAccount | null) {
    custodial = { types, row, known: new Set((list?.accounts ?? []).flatMap((a) => (a.custodial ? [a.custodial.id] : []))) };
    adding = null;
  }
  const typeHelp = (row: CategoryAccount | null): string | undefined =>
    row?.number === '1200' || row?.number === '1300' ? TYPE_HELP.oneBrokerage : row?.number === '1400' ? TYPE_HELP.crypto : row?.number === '2000' || row?.number === '2100' ? TYPE_HELP.card : row ? TYPE_HELP_GENERAL.row : TYPE_HELP_GENERAL.page;
  // The toast names the sub-account the chart made, found once the chart is read again: the custodial account's id is not in the answer.
  $effect(() => {
    const p = pending;
    if (!p || !list) return;
    const hit = rowsOf(list).find((r) => r.custodial && !p.known.has(r.custodial.id) && r.custodial.name === p.name);
    if (!hit) return;
    const up = list.accounts.find((x) => x.id === hit.parentId);
    done(CUSTODIAL_ADDED(hit.name, up ? `${up.number} ${up.name}` : ''), hit.id);
    pending = null;
  });

  async function makeActive(a: CategoryAccount) {
    const r = await setInactive(entity.id, a.id, false);
    if (r.ok) {
      await invalidateAll();
      return done(I.active(`${a.number} ${a.name}`), a.id);
    }
    if (r.code === 'sign_in') return location.assign('/sign-in');
    if (r.code === 'parent_inactive') {
      await invalidateAll();
      toast = { text: I.activeParent(`${a.number} ${a.name}`), refused: true, lead: I.activeParentLead };
      return;
    }
    toast = { text: r.code === 'not_found' ? I.activeRefused(entity.name) : I.activeFailed, refused: true };
  }

  // The lock reads the system row as `listOf` derives it from the server's own predicate, so a viewer sees the owner's locks (POLY-258, K10).
  const lock = (a: CategoryAccount): string | null => ({ legacy: C.lockedLegacy, gains: C.lockedGains, none: null })[lockOf(a) ?? 'none'];
  const parentOf = (a: CategoryAccount) => list?.accounts.find((p) => p.id === a.parentId) ?? null;
  const muted = (a: CategoryAccount) => isMutedRow(a);
  /** The two computed lines sit as Equity's children, one step in (POLY-239). */
  const EQUITY_CHILD = { parentId: 'equity', depth: 0 };
  // POLY-206: balances. Each row's figure is read under its parent by id; the two computed lines follow the last row under Equity.
  const gl = $derived(list?.gl ?? null);
  const byId = $derived(new Map((list?.accounts ?? []).map((a) => [a.id, a])));
  const figureOf = (r: CategoryAccount) => chartFigure(r, r.parentId ? (byId.get(r.parentId) ?? null) : null, gl ? equityExtra(r, gl.equity) : 0n);
  const tailRoot = $derived(rows.find((r) => r.parentId === null && r.class === 'equity')?.id ?? null);
  // After the last row on screen under Equity, while Equity is open and no search narrows the list.
  const tail = $derived(gl && !searching && tailRoot !== null && isOpen(tailRoot) ? equityTail(view.shown.map((v) => v.row)) : null);
  const computed = $derived(gl ? (({ retained, net }) => [
    { key: 'retained', name: G.retained, sub: retained, fig: computedFigure(gl.equity.retainedEarnings) },
    { key: 'net', name: G.net, sub: net, fig: computedFigure(gl.equity.netIncome) },
  ])(computedLabels(gl.asOf, gl.period)) : []);
  const registerHref = (r: CategoryAccount) => withEntity(`/general-ledger/accounts/${r.id}`, entity.id);
  const btn = 'hover:bg-accent focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none';
</script>

<section class="flex flex-col gap-4" aria-labelledby="cat-h">
  <div class="flex flex-wrap items-start justify-between gap-3">
    <h2 id="cat-h" class="sr-only">Chart of accounts</h2>
    {#if list && !bare}<p class="text-muted-foreground m-0 max-w-[70ch] text-sm">{C.pageLine(entity.name)}<a class="underline" href={withEntity('/custodial-accounts', page.data.current ?? null)}>{C.pageLink}</a>.</p>{/if}
    {#if list && bare}<p class="text-muted-foreground m-0 max-w-[70ch] text-sm" data-testid="bare-note">{C.empty(entity.name)}</p>{/if}
    {#if canManage && list}
      <button type="button" aria-haspopup="dialog" class="bg-primary text-primary-foreground {btn} max-md:w-full max-md:justify-center" onclick={(e) => open(e, () => (adding = { parentId: null }))}><Icon name="plus" class="size-4" />{C.add}</button>
    {/if}
  </div>

  {#if list && !canManage}<p class="border-border bg-card m-0 flex items-center gap-2 rounded-md border px-3 py-2 text-sm" data-testid="viewer-note"><Icon name="eye" class="size-4 shrink-0" />{C.viewer(entity.name)}</p>{/if}
  {#if toast}<p role={toast.refused ? 'alert' : 'status'} class="m-0 text-sm {toast.refused ? 'text-destructive' : ''}">{#if toast.refused}<strong>{toast.lead ?? I.activeRefusedLead}</strong> {/if}{toast.text}{#if offered?.canOpen}{' '}<button type="button" aria-haspopup="dialog" class="underline" onclick={(e) => open(e, () => ((opening = offered), (offer = null)))}>{J.setOpening}</button>{/if}</p>{/if}
  {#if note}{#key note}<JournalToast bind:note href={entryHref(note.entryId)} ondismiss={() => (note = null)} />{/key}{/if}

  {#if list && gl}
    {#if nothingPosted(list.accounts, gl.equity)}
      <p class="border-border bg-card m-0 rounded-md border px-3 py-2 text-sm" data-testid="gl-empty-note"><strong>{G.emptyLead}</strong>{G.emptyMid}<a class="underline" href={withEntity('/transactions', entity.id)}>{G.emptyLink}</a>{G.emptyOr}<strong>{G.emptyEntry}</strong>.</p>
    {/if}
    <p class="text-muted-foreground m-0 text-sm" data-testid="gl-asof">{G.asOfLead}<strong class="text-foreground">{longDate(gl.asOf)}</strong>{G.asOfMid}<strong class="text-foreground">{G.ytd}</strong>{G.asOfTail(rangeText(gl.period))}</p>
  {/if}
  {#if list}
    <div class="flex items-center gap-2 max-md:flex-wrap">
      <input type="search" bind:value={query} oninput={() => (searchClosed = new Set())} autocomplete="off" aria-label={F.label} placeholder={F.label} class="border-input bg-card focus-visible:ring-ring w-full max-w-[420px] rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none max-md:max-w-none" />
      {#if !searching}
        <div class="ml-auto flex gap-1 max-md:-ml-2">
          <button type="button" class={btn} onclick={() => setAll(new Set())}>{F.expandAll}</button>
          <button type="button" class={btn} onclick={() => setAll(allClosed(rows))}>{F.collapseAll}</button>
        </div>
      {/if}
    </div>
    <!-- A live region, not role status: the page's toast is its status. -->
    <p aria-live="polite" class="text-muted-foreground m-0 -mt-2 text-[13px] {searching ? '' : 'sr-only'}">
      {#if searching && view.matches > 0}{F.matches(view.matches, query.trim())}{:else if searching}{F.noneLead(query.trim())}<button type="button" class="text-foreground underline underline-offset-2" onclick={() => (query = '')}>{F.noneClear}</button>{F.noneRest}{/if}
    </p>
  {/if}

  <div class="border-border bg-card overflow-hidden rounded-xl border {searching && view.matches === 0 ? 'hidden' : ''}">
    {#if !list}
      <div role="status" aria-busy="true" class="flex flex-col gap-3 p-4" data-testid="loading">
        <span class="sr-only">{C.loading}</span>
        {#each [0, 1, 2, 3, 4, 5] as n (n)}<div class="bg-muted h-6 animate-pulse rounded"></div>{/each}
      </div>
    {:else}
      <table class="w-full text-sm" data-testid="category-table" aria-label={searching ? F.tableFiltered(entity.name) : `${entity.name}’s chart of accounts, by number`}>
        <thead class="text-muted-foreground border-border border-b text-left text-xs max-md:sr-only">
          <tr><th scope="col" class="px-4 py-2 text-left font-medium">Number</th><th scope="col" class="px-2 py-2 text-left font-medium">Account</th><th scope="col" class="px-2 py-2 text-left font-medium">Tax treatment</th>{#if gl}<th scope="col" class="px-2 py-2 text-right font-medium">{G.balance}</th>{/if}<th scope="col" class="w-px px-4 py-2"><span class="sr-only">Actions</span></th></tr>
        </thead>
        <tbody>
          {#each view.shown as { row: r, context } (r.id)}
            {@const note = lock(r)}
            {@const count = under.get(r.id) ?? 0}
            {@const fig = gl ? figureOf(r) : null}
            <tr class="border-border border-b last:border-b-0 max-md:grid max-md:grid-cols-[5.5rem_minmax(0,1fr)_auto] max-md:items-start {shade(r)} {muted(r) || context ? 'text-muted-foreground' : ''} {marked === r.id ? 'bg-[color-mix(in_srgb,var(--positive)_12%,var(--card))]' : ''}" data-context={context ? 'true' : undefined} data-marked={marked === r.id ? 'true' : undefined} class:cat-deep={numW !== null} style:--lvl={r.parentId === null ? 0 : r.depth + 1}>
              <!-- The number starts at the same left edge on every row; depth indents the name, never the number. -->
              <th scope="row" class="{(r.parentId === null || r.isGroup) && !r.inactive && !context ? 'text-foreground' : 'text-muted-foreground'} px-4 py-2 text-left font-mono whitespace-nowrap max-md:pr-0 max-md:pl-3 max-md:col-start-1 max-md:row-start-1">{r.number}</th>
              <td class="py-2 pr-2 pl-[calc(0.5rem+var(--ind))] max-md:pr-1 max-md:col-start-2 max-md:row-start-1 max-md:pl-[calc(0.5rem+var(--ind-sm))]" style:--ind="{nameIndent(r, INDENT_STEP.wide)}px" style:--ind-sm="{nameIndent(r, INDENT_STEP.phone)}px">
                <span class="flex min-w-0 items-start gap-1.5">
                {#if count > 0}
                  <button type="button" class="cat-toggle text-muted-foreground hover:bg-accent focus-visible:ring-ring -ml-1 inline-flex size-6 shrink-0 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:outline-none" aria-expanded={isOpen(r.id)} aria-label="{isOpen(r.id) ? F.collapse : F.expand} {r.number} {r.name}" onclick={() => toggle(r.id)}><Icon name={isOpen(r.id) ? 'chevronDown' : 'chevronRight'} class="size-4" /></button>
                {:else}
                  <!-- DESIGN f7992b36: a row with nothing under it keeps the toggle's room, so a child never starts left of its parent's name. -->
                  <span class="cat-toggle-spacer -ml-1 size-6 shrink-0" aria-hidden="true"></span>
                {/if}
                <span class="min-w-0 pt-0.5">
                <!-- "Less:" is drawn for the eye; a screen reader hears "less" with the figure, and the row keeps the account's own name. -->{#if fig?.less}<span class="text-muted-foreground" aria-hidden="true">{G.less}{' '}</span>{/if}
                {#if gl && r.parentId !== null && !r.isGroup}<a class="hover:underline focus-visible:underline" href={registerHref(r)}>{#each parts(r) as p, i (i)}{#if p.hit}<mark class="text-foreground rounded-sm bg-[color-mix(in_srgb,var(--warning)_30%,transparent)]">{p.text}</mark>{:else}{p.text}{/if}{/each}</a>{:else}{#each parts(r) as p, i (i)}{#if p.hit}<mark class="text-foreground rounded-sm bg-[color-mix(in_srgb,var(--warning)_30%,transparent)]">{p.text}</mark>{:else}{p.text}{/if}{/each}{/if}
                {#if count > 0 && !isOpen(r.id)}<span class="text-muted-foreground ml-1.5 text-xs font-normal whitespace-nowrap">{F.count(count)}</span>{/if}
                {#if r.contra}<span class="ml-1.5"><ContraBadge side={r.normalSide} cls={r.class} /></span>{/if}
                {#if r.inactive}<span class="border-border text-muted-foreground ml-1.5 inline-flex items-center rounded-full border px-2 py-0.5 align-middle text-xs font-normal" title={I.badgeTip}>{I.badge}<span class="sr-only">. {I.badgeTip}</span></span>{/if}
                {#if r.custodial}<span class="border-border text-muted-foreground ml-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 align-middle text-xs font-normal"><Icon name="landmark" class="size-3" />{r.custodial.name}</span>{/if}
                {#if r.isGroup && !groupHasChildren(list, r.group)}<span class="text-muted-foreground block text-xs font-normal">{canManage ? C.emptyGroup : C.emptyGroupViewer}</span>{/if}
                </span>
                </span>
              </td>
              <!-- DESIGN 7f6d0e67: on a phone the second line starts at its name's edge (the indent and the toggle's room). -->
              <td class="px-2 py-2 max-md:col-start-2 max-md:row-start-2 max-md:pt-0 max-md:pl-[calc(0.5rem+var(--ind-sm)+1.625rem)] max-md:empty:hidden" style:--ind-sm="{nameIndent(r, INDENT_STEP.phone)}px">
                {#if r.taxTag}<span class="border-border text-muted-foreground inline-block rounded-full border px-2 py-0.5 text-xs">{tagName(r.taxTag)}</span>{:else if r.group !== '' && !r.isGroup}<span class="text-muted-foreground" aria-label="No tax treatment">–</span>{/if}
              </td>
              {#if fig}
                <td class="px-2 py-2 text-right whitespace-nowrap tabular-nums max-md:col-start-3 max-md:row-start-2 max-md:pt-0 {r.parentId === null || r.isGroup ? 'font-semibold' : ''} {fig.zero ? 'text-muted-foreground' : ''}" data-testid="balance">{#if fig.less}<span class="sr-only">{G.lessSr}{' '}</span>{/if}{fig.text}</td>
              {/if}
              <td class="px-4 py-2 text-right whitespace-nowrap max-md:col-start-3 max-md:row-start-1 max-md:px-1 {fig ? '' : 'max-md:row-span-2'}">
                {#if canManage && (r.canRename || r.canEnter || r.canAdjust)}
                  <ActionsMenu
                    {list}
                    account={r}
                    onadd={() => fromMenu(`am-${r.id}-btn`, () => (adding = { parentId: r.id }))}
                    onentry={() => fromMenu(`am-${r.id}-btn`, () => (entering = r))}
                    onopening={() => fromMenu(`am-${r.id}-btn`, () => (opening = r))}
                    onadjust={() => fromMenu(`am-${r.id}-btn`, () => (adjusting = r))}
                    onedit={() => fromMenu(`am-${r.id}-btn`, () => (editing = r))}
                    oninactive={() => fromMenu(`am-${r.id}-btn`, () => (deactivating = r))}
                    onactive={() => makeActive(r)}
                    onremove={() => fromMenu(`am-${r.id}-btn`, () => (removing = r))}
                    onmove={() => fromMenu(`am-${r.id}-btn`, () => (moving = r))}
                    targets={() => targetsOf(r)}
                  />
                {:else if canManage && r.add}
                  <button type="button" aria-haspopup="dialog" class="{btn} max-md:px-1.5" aria-label={C.addUnder(`${r.number} ${r.name}`)} onclick={(e) => open(e, () => (adding = { parentId: r.id }))}><Icon name="plus" class="size-4" /><span class="max-md:sr-only">{C.add}</span></button>
                {:else if note}
                  <span class="text-muted-foreground inline-flex px-2" title={note}><Icon name="lock" class="size-4" /><span class="sr-only">{note}</span></span>
                {/if}
              </td>
            </tr>
            {#if r.id === tail}
              {#each computed as c (c.key)}
                <tr class="border-border border-b max-md:grid max-md:grid-cols-[5.5rem_minmax(0,1fr)_auto] max-md:items-start" data-testid="computed-line" class:cat-deep={numW !== null} class:cat-nonum={numW !== null} style:--lvl="1">
                  <td class="px-4 py-2 max-md:pr-0 max-md:pl-3"></td>
                  <!-- Level with 3100 and 3200, Equity's children: their indent (nameIndent at the first level), toggle spacer (1.5rem less 0.25rem) and the 0.375rem gap. -->
                  <td class="py-2 pr-2 pl-[calc(0.5rem+var(--ind)+1.625rem)] max-md:pr-1 max-md:col-start-2 max-md:pl-[calc(0.5rem+var(--ind-sm)+1.625rem)]" style:--ind="{nameIndent(EQUITY_CHILD, INDENT_STEP.wide)}px" style:--ind-sm="{nameIndent(EQUITY_CHILD, INDENT_STEP.phone)}px">
                    <span class="flex flex-wrap items-center gap-x-1 pt-0.5"><span>{c.name}</span>{' '}<span class="border-border text-muted-foreground inline-flex items-center gap-1 rounded-full border px-2 py-0.5 align-middle text-xs font-normal" title={G.computedTip}><Icon name="calculator" class="size-3" />{G.computed}<span class="sr-only">. {G.computedTip}</span></span></span>
                    <span class="text-muted-foreground block text-xs">{c.sub}</span>
                  </td>
                  <td class="px-2 py-2 max-md:hidden"></td>
                  <td class="px-2 py-2 text-right whitespace-nowrap tabular-nums max-md:col-start-3 max-md:row-start-2 max-md:pt-0 {c.fig.zero ? 'text-muted-foreground' : ''}" data-testid="balance">{c.fig.text}</td>
                  <td class="px-4 py-2 max-md:hidden"></td>
                </tr>
              {/each}
            {/if}
          {/each}
        </tbody>
      </table>
    {/if}
  </div>

  {#if list}
    <details class="border-border bg-card rounded-xl border px-4 py-3 text-sm">
      <summary class="flex cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden"><Icon name="info" class="size-4" />{C.disclosure}</summary>
      <p class="text-muted-foreground mt-2">{C.disclosureIntro}</p>
      {#each groups as g (g.id)}
        <h3 class="mt-3 text-sm font-semibold">{g.number} {g.name}</h3>
        <dl class="m-0 mt-1 flex flex-col gap-2">
          {#each tagsFor(list.tags, g.group) as t (t.code)}
            <div><dt class="font-medium">{tagName(t.code)}</dt><dd class="text-muted-foreground m-0">{tagGloss(t.code)}</dd></div>
          {/each}
        </dl>
      {/each}
    </details>
  {/if}
</section>

{#if adding && list}
  <AddDialog {entity} {list} parentId={adding.parentId} returnFocus={back} onadded={added} oncustodial={toCustodial} onclose={() => (adding = null)} />
{/if}
{#if custodial}
  <NewAccountDialog
    {entity}
    types={custodial.types}
    typeHelp={typeHelp(custodial.row)}
    fromChart
    returnFocus={back}
    onadded={(name) => (pending = { name, known: custodial!.known })}
    onclose={() => (custodial = null)}
  />
{/if}
{#if editing && list}
  <EditDialog {entity} account={editing} parent={parentOf(editing)} returnFocus={back} onsaved={done} onclose={() => (editing = null)} />
{/if}
{#if deactivating}
  <InactiveDialog {entity} account={deactivating} returnFocus={back} onchanged={done} onclose={() => (deactivating = null)} />
{/if}
{#if moving && list}
  <MoveDialog {entity} {list} account={moving} targets={targetsOf(moving)} {systemKeys} returnFocus={back} onmoved={moved} onclose={(reload) => ((moving = null), reload && invalidateAll())} />
{/if}
{#if removing}
  <RemoveDialog {entity} account={removing} returnFocus={back} onremoved={(t) => (toast = { text: t, refused: false })} onclose={() => (removing = null)} />
{/if}
{#if entering}
  <EntryDialog entity={entity.name} entityId={entity.id} accounts={entryAccounts} startAccount={entering.id} returnFocus={back} onclose={() => (entering = null)} ondone={handDone} />
{/if}
{#if adjusting && list && adjusting.custodial}
  <AdjustDialog entityId={entity.id} entity={entity.name} target={targetOf(adjusting)} accounts={entryAccounts} returnFocus={back} onclose={() => (adjusting = null)} ondone={handDone} />
{/if}
{#if opening && list}
  <OpeningDialog entityId={entity.id} entity={entity.name} account={optionOf(opening)} linked={linkedOf(opening)} returnFocus={back} onclose={() => (opening = null)} ondone={handDone} />
{/if}
