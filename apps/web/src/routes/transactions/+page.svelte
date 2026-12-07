<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import TransactionsView from '../../lib/transactions/TransactionsView.svelte';
  import type { ReviewData } from '../../lib/transactions/types';

  let { data } = $props();

  // A person with no current entity has nothing to read.
  const NONE: ReviewData = { forReview: [], posted: [], counts: { forReview: 0, posted: 0 }, lastImportAt: null, canPost: false, accounts: [] };

  // The read is streamed: the skeleton shows until it first arrives, and a later reload keeps what is on screen until the new one does.
  let shown = $state.raw<{ entityId: string | null; data: ReviewData } | null>(null);
  $effect(() => {
    const { review, entityId } = data;
    void review?.then((d) => {
      if (review === data.review) shown = { entityId, data: d };
    });
  });
  const current = $derived(data.review === null ? NONE : shown && shown.entityId === data.entityId ? shown.data : null);

  async function reload(posted?: string): Promise<ReviewData> {
    const url = new URL(page.url.href);
    if (posted) url.searchParams.set('posted', posted);
    else url.searchParams.delete('posted');
    await goto(url, { replace: true, reset: false, refreshAll: true });
    const next = (await data.review) ?? NONE;
    shown = { entityId: data.entityId, data: next };
    return next;
  }
</script>

<svelte:head><title>Transactions · Polycarpic</title></svelte:head>

{#key data.entityId}
  <TransactionsView data={current} entityId={data.entityId ?? ''} entity={data.entityName} role={data.role} {reload} />
{/key}
