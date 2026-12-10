<script lang="ts">
  import CategoriesView from '../../lib/categories/CategoriesView.svelte';
  import GlTabs from '../../lib/categories/GlTabs.svelte';
  import type { CategoryList } from '../../lib/categories/types';
  import { listOf } from '../../lib/categories/view';
  import EmptyState from '../../lib/shell/EmptyState.svelte';

  let { data } = $props();

  // The read is streamed: the skeleton shows until it first arrives, and a later read (after an add or a rename) keeps what is on screen until the new one does.
  let shown = $state.raw<{ entityId: string; list: CategoryList; canEdit: boolean } | null>(null);
  let failedFor = $state<string | null>(null);
  $effect(() => {
    const { chart, entityId } = data;
    if (!chart || !entityId) return;
    chart.then(
      (tree) => {
        if (chart !== data.chart) return;
        shown = { entityId, list: listOf(tree), canEdit: tree.canEdit };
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
          <CategoriesView list={current?.list ?? null} entity={{ id: data.entityId!, name: data.entityName }} canEdit={current?.canEdit ?? false} />
        {/if}
      {/snippet}
    </GlTabs>
  {/key}
{/if}
