<script lang="ts">
  // General Ledger › Chart of accounts (chart-of-accounts.html: loading, list, empty, viewer, empty-viewer, tax-treatments, add, custodial, rename, menu, remove, inactive).
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import NewAccountDialog from '../custodial/NewAccountDialog.svelte';
  import Icon from '../shell/Icon.svelte';
  import { withEntity } from '../shell/shell-data';
  import { setInactive } from './api';
  import ActionsMenu from './ActionsMenu.svelte';
  import AddDialog from './AddDialog.svelte';
  import { ACCT_COPY as C, GROUP_NAMES, tagGloss, tagName } from './copy';
  import { CUSTODIAL_ADDED, INACTIVE_COPY as I, TYPE_HELP, TYPE_HELP_GENERAL } from './copy-manage';
  import InactiveDialog from './InactiveDialog.svelte';
  import RemoveDialog from './RemoveDialog.svelte';
  import RenameDialog from './RenameDialog.svelte';
  import type { CategoryAccount, CategoryList, CustodialType } from './types';
  import { groupHasChildren, isBare, rowsOf, tagsFor } from './view';

  let { list, entity, canEdit }: { list: CategoryList | null; entity: { id: string; name: string }; canEdit: boolean } = $props();

  const canManage = $derived(canEdit);
  const rows = $derived(list ? rowsOf(list) : []);
  const bare = $derived(list ? isBare(list) : false);
  const groups = $derived(list ? list.accounts.filter((a) => a.isGroup).sort((a, b) => (a.number < b.number ? -1 : 1)) : []);

  let adding = $state<{ parentId: string | null } | null>(null);
  let custodial = $state<{ types: CustodialType[]; row: CategoryAccount | null; known: Set<string> } | null>(null);
  let pending = $state<{ name: string; known: Set<string> } | null>(null);
  let renaming = $state<CategoryAccount | null>(null);
  let deactivating = $state<CategoryAccount | null>(null);
  let removing = $state<CategoryAccount | null>(null);
  let opener = $state<HTMLElement | null>(null);
  let marked = $state<string | null>(null);
  let toast = $state<{ text: string; refused: boolean } | null>(null);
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
  const done = (text: string, id: string) => ((toast = { text, refused: false }), (marked = id));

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
    toast = { text: r.code === 'not_found' ? I.activeRefused(entity.name) : I.activeFailed, refused: true };
  }

  const lock = (a: CategoryAccount): string | null => (a.canRename ? null : a.systemKey === 'legacy_expenses' ? C.lockedLegacy : a.systemKey ? C.lockedGains : null);
  const parentOf = (a: CategoryAccount) => list?.accounts.find((p) => p.id === a.parentId) ?? null;
  const muted = (a: CategoryAccount) => a.inactive || (a.group === '' && a.parentId !== null && !a.canRename);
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
  {#if toast}<p role={toast.refused ? 'alert' : 'status'} class="m-0 text-sm {toast.refused ? 'text-destructive' : ''}">{#if toast.refused}<strong>{I.activeRefusedLead}</strong> {/if}{toast.text}</p>{/if}

  <div class="border-border bg-card overflow-hidden rounded-xl border">
    {#if !list}
      <div role="status" aria-busy="true" class="flex flex-col gap-3 p-4" data-testid="loading">
        <span class="sr-only">{C.loading}</span>
        {#each [0, 1, 2, 3, 4, 5] as n (n)}<div class="bg-muted h-6 animate-pulse rounded"></div>{/each}
      </div>
    {:else}
      <table class="w-full text-sm" data-testid="category-table" aria-label="{entity.name}’s chart of accounts, by number">
        <thead class="text-muted-foreground border-border border-b text-left text-xs max-md:sr-only">
          <tr><th scope="col" class="px-4 py-2 text-left font-medium">Number</th><th scope="col" class="px-2 py-2 text-left font-medium">Account</th><th scope="col" class="px-2 py-2 text-left font-medium">Tax treatment</th><th scope="col" class="w-px px-4 py-2"><span class="sr-only">Actions</span></th></tr>
        </thead>
        <tbody>
          {#each rows as r (r.id)}
            {@const note = lock(r)}
            <tr class="border-border border-b last:border-b-0 max-md:grid max-md:grid-cols-[5.5rem_minmax(0,1fr)_auto] max-md:items-start {r.parentId === null ? 'bg-muted/50 font-medium' : ''} {muted(r) ? 'text-muted-foreground' : ''} {marked === r.id ? 'bg-[color-mix(in_srgb,var(--positive)_12%,var(--card))]' : ''}">
              <!-- The number starts at the same left edge on every row; depth indents the name, never the number. -->
              <th scope="row" class="{r.parentId === null && !r.inactive ? 'text-foreground' : 'text-muted-foreground'} px-4 py-2 text-left font-mono whitespace-nowrap max-md:px-3 max-md:col-start-1 max-md:row-start-1">{r.number}</th>
              <td class="px-2 py-2 max-md:col-start-2 max-md:row-start-1" style:padding-left="{r.parentId === null ? 0.5 : 0.5 + (r.depth + 1) * 1.25}rem">
                {r.name}
                {#if r.inactive}<span class="border-border text-muted-foreground ml-1.5 inline-flex items-center rounded-full border px-2 py-0.5 align-middle text-xs font-normal" title={I.badgeTip}>{I.badge}<span class="sr-only">. {I.badgeTip}</span></span>{/if}
                {#if r.custodial}<span class="border-border text-muted-foreground ml-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 align-middle text-xs font-normal"><Icon name="landmark" class="size-3" />{r.custodial.name}</span>{/if}
                {#if r.isGroup && !groupHasChildren(list, r.group)}<span class="text-muted-foreground block text-xs font-normal">{canManage ? C.emptyGroup : C.emptyGroupViewer}</span>{/if}
              </td>
              <td class="px-2 py-2 max-md:col-start-2 max-md:row-start-2 max-md:pt-0 max-md:empty:hidden">
                {#if r.taxTag}<span class="border-border text-muted-foreground inline-block rounded-full border px-2 py-0.5 text-xs">{tagName(r.taxTag)}</span>{:else if r.group !== '' && !r.isGroup}<span class="text-muted-foreground" aria-label="No tax treatment">–</span>{/if}
              </td>
              <td class="px-4 py-2 text-right whitespace-nowrap max-md:col-start-3 max-md:row-start-1 max-md:row-span-2 max-md:px-2">
                {#if canManage && r.canRename}
                  <ActionsMenu
                    {list}
                    account={r}
                    onadd={() => fromMenu(`am-${r.id}-btn`, () => (adding = { parentId: r.id }))}
                    onrename={() => fromMenu(`am-${r.id}-btn`, () => (renaming = r))}
                    oninactive={() => fromMenu(`am-${r.id}-btn`, () => (deactivating = r))}
                    onactive={() => makeActive(r)}
                    onremove={() => fromMenu(`am-${r.id}-btn`, () => (removing = r))}
                  />
                {:else if canManage && r.add}
                  <button type="button" aria-haspopup="dialog" class="{btn} max-md:px-1.5" aria-label={C.addUnder(`${r.number} ${r.name}`)} onclick={(e) => open(e, () => (adding = { parentId: r.id }))}><Icon name="plus" class="size-4" /><span class="max-md:sr-only">{C.add}</span></button>
                {:else if note}
                  <span class="text-muted-foreground inline-flex px-2" title={note}><Icon name="lock" class="size-4" /><span class="sr-only">{note}</span></span>
                {/if}
              </td>
            </tr>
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
        <h3 class="mt-3 text-sm font-semibold">{GROUP_NAMES[g.group] ?? `${g.number} ${g.name}`}</h3>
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
  <AddDialog {entity} {list} parentId={adding.parentId} returnFocus={back} onadded={done} oncustodial={toCustodial} onclose={() => (adding = null)} />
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
{#if renaming && list}
  <RenameDialog {entity} account={renaming} parent={parentOf(renaming)} returnFocus={back} onrenamed={done} onclose={() => (renaming = null)} />
{/if}
{#if deactivating}
  <InactiveDialog {entity} account={deactivating} returnFocus={back} onchanged={done} onclose={() => (deactivating = null)} />
{/if}
{#if removing}
  <RemoveDialog {entity} account={removing} returnFocus={back} onremoved={(t) => (toast = { text: t, refused: false })} onclose={() => (removing = null)} />
{/if}
