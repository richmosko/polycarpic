<script lang="ts">
  // General Ledger › Categories (categories.html: loading, list, empty, viewer, empty-viewer, tax-treatments, add and rename dialogs).
  import { page } from '$app/state';
  import Icon from '../shell/Icon.svelte';
  import { withEntity } from '../shell/shell-data';
  import AddDialog from './AddDialog.svelte';
  import { CAT_COPY as C, GROUP_NAMES, tagGloss, tagName } from './copy';
  import RenameDialog from './RenameDialog.svelte';
  import type { CategoryAccount, CategoryList } from './types';
  import { groupHasChildren, rowsOf, tagsFor } from './view';

  let { list, entity, canEdit }: { list: CategoryList | null; entity: { id: string; name: string }; canEdit: boolean } = $props();

  const canManage = $derived(canEdit);
  const rows = $derived(list ? rowsOf(list) : []);
  const bare = $derived(list ? !list.accounts.some((a) => a.group !== '' && !a.isGroup && !a.systemKey) : false);
  const groups = $derived(list ? list.accounts.filter((a) => a.isGroup).sort((a, b) => (a.number < b.number ? -1 : 1)) : []);

  let adding = $state<{ parentId: string | null } | null>(null);
  let renaming = $state<CategoryAccount | null>(null);
  let opener = $state<HTMLElement | null>(null);
  let marked = $state<string | null>(null);
  let toast = $state<string | null>(null);
  const back = () => opener;
  function open(e: Event & { currentTarget: HTMLElement }, what: () => void) {
    opener = e.currentTarget;
    what();
  }
  const done = (text: string, id: string) => ((toast = text), (marked = id));

  const lock = (a: CategoryAccount): string | null => (a.canRename ? null : a.systemKey === 'legacy_expenses' ? C.lockedLegacy : a.systemKey ? C.lockedGains : null);
  const parentOf = (a: CategoryAccount) => list?.accounts.find((p) => p.id === a.parentId) ?? null;
  const btn = 'hover:bg-accent focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none';
</script>

<section class="flex flex-col gap-4" aria-labelledby="cat-h">
  <div class="flex flex-wrap items-start justify-between gap-3">
    <h2 id="cat-h" class="sr-only">Categories</h2>
    {#if list && !bare}<p class="text-muted-foreground m-0 max-w-[70ch] text-sm">{C.pageLine(entity.name)}<a class="underline" href={withEntity('/custodial-accounts', page.data.current ?? null)}>{C.pageLink}</a>.</p>{/if}
    {#if list && bare}<p class="text-muted-foreground m-0 max-w-[70ch] text-sm" data-testid="bare-note">{C.empty(entity.name)}</p>{/if}
    {#if canManage && list}
      <button type="button" aria-haspopup="dialog" class="bg-primary text-primary-foreground {btn} max-md:w-full max-md:justify-center" onclick={(e) => open(e, () => (adding = { parentId: null }))}><Icon name="plus" class="size-4" />{C.add}</button>
    {/if}
  </div>

  {#if list && !canManage}<p class="border-border bg-card m-0 flex items-center gap-2 rounded-md border px-3 py-2 text-sm" data-testid="viewer-note"><Icon name="eye" class="size-4 shrink-0" />{C.viewer(entity.name)}</p>{/if}
  {#if toast}<p role="status" class="m-0 text-sm">{toast}</p>{/if}

  <div class="border-border bg-card overflow-hidden rounded-xl border">
    {#if !list}
      <div role="status" aria-busy="true" class="flex flex-col gap-3 p-4" data-testid="loading">
        <span class="sr-only">{C.loading}</span>
        {#each [0, 1, 2, 3, 4, 5] as n (n)}<div class="bg-muted h-6 animate-pulse rounded"></div>{/each}
      </div>
    {:else}
      <table class="w-full text-sm" data-testid="category-table" aria-label="{entity.name}’s chart of accounts, by number">
        <thead class="text-muted-foreground border-border border-b text-left text-xs max-md:sr-only">
          <tr><th scope="col" class="px-4 py-2 font-medium">Number</th><th scope="col" class="px-2 py-2 font-medium">Account</th><th scope="col" class="px-2 py-2 font-medium">Tax treatment</th><th scope="col" class="w-px px-4 py-2"><span class="sr-only">Actions</span></th></tr>
        </thead>
        <tbody>
          {#each rows as r (r.id)}
            {@const note = lock(r)}
            <tr class="border-border border-b last:border-b-0 max-md:grid max-md:grid-cols-[5.5rem_minmax(0,1fr)_auto] max-md:items-start {r.parentId === null ? 'bg-muted/50 font-medium' : ''} {r.group === '' && r.parentId !== null ? 'text-muted-foreground' : ''} {marked === r.id ? 'bg-[color-mix(in_srgb,var(--positive)_12%,var(--card))]' : ''}">
              <th scope="row" class="{r.parentId === null ? 'text-foreground' : 'text-muted-foreground'} px-4 py-2 font-mono whitespace-nowrap max-md:px-3 max-md:col-start-1 max-md:row-start-1">{r.number}</th>
              <td class="px-2 py-2 max-md:col-start-2 max-md:row-start-1 {r.group === '' && r.parentId !== null ? 'text-muted-foreground' : ''}" style:padding-left="{r.parentId === null ? 0.5 : 0.5 + (r.depth + 1) * 1.25}rem">
                {r.name}
                {#if r.custodial}<span class="border-border text-muted-foreground ml-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 align-middle text-xs font-normal"><Icon name="landmark" class="size-3" />{r.custodial.name}</span>{/if}
                {#if r.isGroup && !groupHasChildren(list, r.group)}<span class="text-muted-foreground block text-xs font-normal">{canManage ? C.emptyGroup : C.emptyGroupViewer}</span>{/if}
              </td>
              <td class="px-2 py-2 max-md:col-start-2 max-md:row-start-2 max-md:pt-0 max-md:empty:hidden">
                {#if r.taxTag}<span class="border-border text-muted-foreground inline-block rounded-full border px-2 py-0.5 text-xs">{tagName(r.taxTag)}</span>{:else if r.group !== '' && !r.isGroup}<span class="text-muted-foreground" aria-label="No tax treatment">–</span>{/if}
              </td>
              <td class="px-4 py-2 text-right whitespace-nowrap max-md:col-start-3 max-md:row-start-1 max-md:row-span-2 max-md:px-2">
                {#if canManage && r.isGroup}
                  <button type="button" aria-haspopup="dialog" class="{btn} max-md:px-1.5" aria-label="Add a category under {r.number} {r.name}" onclick={(e) => open(e, () => (adding = { parentId: r.id }))}><Icon name="plus" class="size-4" /><span class="max-md:sr-only">{C.add}</span></button>
                {:else if note}
                  <span class="text-muted-foreground inline-flex px-2" title={note}><Icon name="lock" class="size-4" /><span class="sr-only">{note}</span></span>
                {:else if canManage && r.canRename}
                  <button type="button" aria-haspopup="dialog" class={btn} aria-label={C.rename(`${r.number} ${r.name}`)} title="Rename" onclick={(e) => open(e, () => (renaming = r))}><Icon name="pencil" class="size-4" /></button>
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
  <AddDialog {entity} {list} parentId={adding.parentId} returnFocus={back} onadded={done} onclose={() => (adding = null)} />
{/if}
{#if renaming && list}
  <RenameDialog {entity} account={renaming} parent={parentOf(renaming)} returnFocus={back} onrenamed={done} onclose={() => (renaming = null)} />
{/if}
