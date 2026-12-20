<script lang="ts" module>
  /** A row of a template or of a copy's source as Preview shows it: read-only, no actions. */
  export type PreviewRow = { id: string; parentId: string | null; number: string; name: string; class: 'asset' | 'liability' | 'equity' | 'income' | 'expense'; taxTag: string | null; contra: boolean; normalSide: 'debit' | 'credit' };
</script>

<script lang="ts">
  // Preview <template> / Preview the copy (DESIGN § Chart templates; chart-templates.html #preview-trust, #preview-corp, #preview-copy): a wide
  // dialog (760px; full screen on a phone) over New entity with Find and the collapsible table, read-only. Back and Use this template
  // return to New entity; Use this template also chooses what was previewed.
  import { Dialog } from 'bits-ui';
  import Icon from '../shell/Icon.svelte';
  import ContraBadge from '../accounts/ContraBadge.svelte';
  import { FIND_COPY as F, tagName } from '../accounts/copy';
  import { allClosed, countsUnder, startClosed, visibleRows } from '../accounts/tree';
  import { byNumber, INDENT_STEP, marked, matchSpans, nameIndent } from '../accounts/view';
  import { TPL_COPY as T } from './templates';

  let {
    title,
    subtitle,
    foot,
    load,
    onback,
    onuse,
  }: { title: string; subtitle: string; foot: string; load: () => Promise<PreviewRow[] | null>; onback: () => void; onuse: () => void } = $props();

  let rows = $state<(PreviewRow & { depth: number; isGroup: boolean })[] | null>(null);
  let failed = $state(false);
  $effect(() => {
    let live = true;
    load().then(
      (r) => {
        if (!live) return;
        if (!r) return void (failed = true);
        const byId = new Map(r.map((x) => [x.id, x]));
        const depth = (x: PreviewRow) => {
          let d = -1;
          for (let p = x.parentId ? byId.get(x.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) d++;
          return d;
        };
        // The three expense groups (the rows under the Expenses root) start open, as on the chart.
        const exp = r.find((x) => x.parentId === null && x.class === 'expense')?.id;
        rows = [...r].sort(byNumber).map((x) => ({ ...x, depth: depth(x), isGroup: exp !== undefined && x.parentId === exp }));
        closed = startClosed(rows);
      },
      () => live && (failed = true),
    );
    return () => void (live = false);
  });
  let closed = $state<Set<string>>(new Set());
  let query = $state('');
  let searchClosed = $state<Set<string>>(new Set());
  const searching = $derived(query.trim() !== '');
  const under = $derived(countsUnder(rows ?? []));
  const view = $derived(visibleRows(rows ?? [], searching ? searchClosed : closed, query));
  const isOpen = (id: string) => !(searching ? searchClosed : closed).has(id);
  function toggle(id: string) {
    const next = new Set(searching ? searchClosed : closed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    if (searching) searchClosed = next;
    else closed = next;
  }
  // The chart's indent (view.ts `nameIndent`); the three expense groups are the rows under the Expenses root, drawn in the lighter band.
  const indent = (r: { depth: number }, step: number) => nameIndent(r.depth, step);
  const expensesRoot = $derived(rows?.find((r) => r.parentId === null && r.class === 'expense')?.id ?? null);
  const shade = (r: PreviewRow) => (r.parentId === null ? 'bg-muted/50 font-medium' : r.parentId === expensesRoot ? 'cat-subgroup bg-muted/35 font-medium' : '');
  const parts = (r: { number: string; name: string }) => marked(r.name, searching ? matchSpans(r, query) : null);
  const btn = 'hover:bg-accent focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none';
</script>

<Dialog.Root open={true} onOpenChange={(o) => !o && onback()}>
  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-50 bg-black/40 dark:bg-black/60" />
    <Dialog.Content
      class="bg-card text-card-foreground dark:border-border fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100svh-1.5rem)] w-[min(760px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 overflow-y-auto rounded-lg p-5 shadow-lg md:p-7 dark:border max-md:h-[100dvh] max-md:max-h-none max-md:w-screen max-md:rounded-none"
    >
      <div class="flex items-start justify-between gap-3">
        <Dialog.Title class="text-lg font-semibold">{title}</Dialog.Title>
        <button type="button" class="hover:bg-accent focus-visible:ring-ring -mt-1 -mr-1 rounded-md p-1.5 focus-visible:ring-2 focus-visible:outline-none" aria-label="Close" onclick={onback}><Icon name="x" class="size-4" /></button>
      </div>
      <Dialog.Description class="text-muted-foreground -mt-2 text-[13px]">{subtitle}</Dialog.Description>

      <div class="flex items-center gap-2 max-md:flex-wrap">
        <input type="search" bind:value={query} oninput={() => (searchClosed = new Set())} autocomplete="off" aria-label={F.label} placeholder={F.label} class="border-input bg-card focus-visible:ring-ring w-full max-w-[420px] rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none max-md:max-w-none" />
        {#if !searching}
          <div class="ml-auto flex gap-1 max-md:-ml-2">
            <button type="button" class={btn} onclick={() => (closed = new Set())}>{F.expandAll}</button>
            <button type="button" class={btn} onclick={() => (closed = allClosed(rows ?? []))}>{F.collapseAll}</button>
          </div>
        {/if}
      </div>
      <p aria-live="polite" class="text-muted-foreground m-0 -mt-1 text-[13px] {searching ? '' : 'sr-only'}">
        {#if searching && view.matches > 0}{F.matches(view.matches, query.trim())}{:else if searching}{F.noneLead(query.trim())}<button type="button" class="text-foreground underline underline-offset-2" onclick={() => (query = '')}>{F.noneClear}</button>{F.noneRestPreview}{/if}
      </p>

      <div class="border-border overflow-hidden rounded-xl border {searching && view.matches === 0 ? 'hidden' : ''}">
        {#if !rows}
          <div role="status" aria-busy="true" class="flex flex-col gap-3 p-4">
            {#if failed}<p class="text-muted-foreground m-0 text-sm">{T.previewFailed}</p>{:else}<span class="sr-only">{T.previewLoading}</span>{#each [0, 1, 2, 3] as n (n)}<div class="bg-muted h-6 animate-pulse rounded"></div>{/each}{/if}
          </div>
        {:else}
          <table class="w-full text-sm" aria-label="{title}, by number">
            <thead class="text-muted-foreground border-border border-b text-left text-xs max-md:sr-only">
              <tr><th scope="col" class="px-4 py-2 text-left font-medium">Number</th><th scope="col" class="px-2 py-2 text-left font-medium">Account</th><th scope="col" class="px-2 py-2 text-left font-medium">Tax treatment</th></tr>
            </thead>
            <tbody>
              {#each view.shown as { row: r, context } (r.id)}
                {@const count = under.get(r.id) ?? 0}
                <tr class="border-border border-b last:border-b-0 max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)] max-md:items-start {shade(r)} {context ? 'text-muted-foreground' : ''}">
                  <th scope="row" class="{(r.parentId === null || r.parentId === expensesRoot) && !context ? 'text-foreground' : 'text-muted-foreground'} px-4 py-2 text-left font-mono whitespace-nowrap max-md:px-3">{r.number}</th>
                  <td class="py-2 pr-2 pl-[calc(0.5rem+var(--ind))] max-md:pl-[calc(0.5rem+var(--ind-sm))]" style:--ind="{indent(r, INDENT_STEP.wide)}px" style:--ind-sm="{indent(r, INDENT_STEP.phone)}px">
                    <span class="flex min-w-0 items-start gap-1.5">
                      {#if count > 0}
                        <button type="button" class="text-muted-foreground hover:bg-accent focus-visible:ring-ring -ml-1 inline-flex size-6 shrink-0 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:outline-none" aria-expanded={isOpen(r.id)} aria-label="{isOpen(r.id) ? F.collapse : F.expand} {r.number} {r.name}" onclick={() => toggle(r.id)}><Icon name={isOpen(r.id) ? 'chevronDown' : 'chevronRight'} class="size-4" /></button>
                      {:else}
                        <!-- Every row keeps the toggle's room, as on the chart, so each level is one even step. -->
                        <span class="-ml-1 size-6 shrink-0" aria-hidden="true"></span>
                      {/if}
                      <span class="min-w-0 pt-0.5">
                        {#each parts(r) as p, i (i)}{#if p.hit}<mark class="text-foreground rounded-sm bg-[color-mix(in_srgb,var(--warning)_30%,transparent)]">{p.text}</mark>{:else}{p.text}{/if}{/each}
                        {#if r.contra}<span class="ml-1.5"><ContraBadge side={r.normalSide} cls={r.class} /></span>{/if}
                        {#if count > 0 && !isOpen(r.id)}<span class="text-muted-foreground ml-1.5 text-xs font-normal whitespace-nowrap">{F.count(count)}</span>{/if}
                      </span>
                    </span>
                  </td>
                  <td class="px-2 py-2 max-md:col-start-2 max-md:pt-0 max-md:empty:hidden">
                    {#if r.taxTag}<span class="border-border text-muted-foreground inline-block rounded-full border px-2 py-0.5 text-xs">{tagName(r.taxTag)}</span>{/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>
      <p class="text-muted-foreground m-0 text-[13px]">{foot}</p>
      <div class="mt-1 flex justify-end gap-2">
        <button type="button" class={btn} onclick={onback}>{T.back}</button>
        <button type="button" class="bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none" onclick={onuse}>{T.use}</button>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
