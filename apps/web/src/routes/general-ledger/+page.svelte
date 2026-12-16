<script lang="ts">
  import CategoriesView from '../../lib/accounts/CategoriesView.svelte';
  import GlTabs from '../../lib/accounts/GlTabs.svelte';
  import '../../lib/gl/gl.css';
  import JournalTab from '../../lib/gl/JournalTab.svelte';
  import MapTab from '../../lib/gl/MapTab.svelte';
  import type { CategoryList } from '../../lib/accounts/types';
  import { listOf } from '../../lib/accounts/view';
  import type { EntryAccount } from '../../lib/journal/types';
  import EmptyState from '../../lib/shell/EmptyState.svelte';

  let { data } = $props();

  // The read is streamed: the skeleton shows until it first arrives, and a later read (after an add or a rename) keeps what is on screen until the new one does.
  let shown = $state.raw<{ entityId: string; list: CategoryList; canEdit: boolean; entryAccounts: EntryAccount[] } | null>(null);
  let failedFor = $state<string | null>(null);
  $effect(() => {
    const { chart, entityId, entryAccounts } = data;
    if (!chart || !entityId) return;
    // The hand-entry account list comes with the chart; if it fails, the dialogs open with nothing to choose from.
    const accounts = (entryAccounts ?? Promise.resolve([] as EntryAccount[])).catch(() => [] as EntryAccount[]);
    Promise.all([chart, accounts]).then(
      ([tree, entry]) => {
        if (chart !== data.chart) return;
        shown = { entityId, list: listOf(tree), canEdit: tree.canEdit, entryAccounts: entry };
        failedFor = null;
      },
      () => {
        if (chart === data.chart) failedFor = entityId;
      },
    );
  });
  const current = $derived(shown && shown.entityId === data.entityId ? shown : null);
</script>

<svelte:head><title>General Ledger · Polycarpic</title></svelte:head>

{#if !data.entityId}
  <EmptyState title="General Ledger" />
{:else}
  {#key data.entityId}
    <GlTabs>
      {#snippet chart()}
        {#if failedFor === data.entityId}
          <p role="alert" class="text-sm"><strong>Couldn’t load the chart of accounts.</strong> Nothing was changed. Reload the page to try again.</p>
        {:else}
          <CategoriesView list={current?.list ?? null} entity={{ id: data.entityId!, name: data.entityName }} canEdit={current?.canEdit ?? false} entryAccounts={current?.entryAccounts ?? []} />
        {/if}
      {/snippet}
      {#snippet map()}
        {#if failedFor === data.entityId}
          <p role="alert" class="text-sm"><strong>Couldn’t load the chart of accounts.</strong> Nothing was changed. Reload the page to try again.</p>
        {:else if current?.list.gl}
          <MapTab rows={current.list.accounts} gl={current.list.gl} entityId={data.entityId!} entityName={data.entityName} />
        {:else}
          <div class="card gl" role="status" aria-busy="true"><span class="sr-only">Loading the map</span><div class="skeleton h-[240px]"></div></div>
        {/if}
      {/snippet}
      {#snippet journal()}
        <JournalTab entityId={data.entityId!} />
      {/snippet}
    </GlTabs>
  {/key}
{/if}
