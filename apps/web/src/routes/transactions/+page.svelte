<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import SectionNav from '../../lib/connections/SectionNav.svelte';
  import { TXN_SECTIONS } from '../../lib/accounts/sections';
  import TransactionsView from '../../lib/transactions/TransactionsView.svelte';
  import type { ReviewData } from '../../lib/transactions/types';

  let { data } = $props();

  // A person with no current entity has nothing to read.
  const NONE: ReviewData = { forReview: [], posted: [], counts: { forReview: 0, posted: 0 }, lastImportAt: null, canPost: false, accounts: [], accountParents: [], entryAccounts: [] };

  // The read is streamed: the skeleton shows until it first arrives, and a later reload keeps what is on screen until the new one does.
  let shown = $state.raw<{ entityId: string | null; data: ReviewData } | null>(null);
  // The entity whose last read failed, if one did.
  let failedFor = $state<string | null>(null);
  async function settle(review: Promise<ReviewData>, entityId: string | null): Promise<ReviewData | null> {
    try {
      const next = await review;
      if (review === data.review) {
        shown = { entityId, data: next };
        failedFor = null;
      }
      return next;
    } catch {
      if (review === data.review) failedFor = entityId;
      return null;
    }
  }
  $effect(() => {
    const { review, entityId } = data;
    if (review) void settle(review, entityId);
  });
  const current = $derived(data.review === null ? NONE : shown && shown.entityId === data.entityId ? shown.data : null);

  async function reload(posted?: string, entry?: string): Promise<ReviewData | null> {
    const url = new URL(page.url.href);
    if (posted) url.searchParams.set('posted', posted);
    else url.searchParams.delete('posted');
    if (entry) url.searchParams.set('entry', entry);
    else url.searchParams.delete('entry');
    try {
      await goto(url, { replace: true, reset: false, refreshAll: true });
    } catch {
      failedFor = data.entityId;
      return null;
    }
    return data.review ? settle(data.review, data.entityId) : NONE;
  }
</script>

<svelte:head><title>Transactions · Polycarpic</title></svelte:head>

<SectionNav label="Transactions" sections={TXN_SECTIONS} />

{#key data.entityId}
  <TransactionsView data={current} entityId={data.entityId ?? ''} entity={data.entityName} role={data.role} {reload} entry={data.entry} review={page.url.searchParams.get('review')} failed={failedFor !== null && failedFor === data.entityId} />
{/key}
