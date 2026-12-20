<script lang="ts">
  import type { PickerItem } from '../../../lib/accounts/CategoryPicker.svelte';
  import BankView from '../../../lib/accounts/BankView.svelte';
  import type { BankList } from '../../../lib/accounts/bank';
  import { chartParents, placeIn, type TreeRow } from '../../../lib/accounts/picker';
  import { TXN_SECTIONS } from '../../../lib/accounts/sections';
  import SectionNav from '../../../lib/connections/SectionNav.svelte';
  import EmptyState from '../../../lib/shell/EmptyState.svelte';
  import type { ChartTree } from '@poly/ledger/chart';

  let { data } = $props();

  // The read is streamed; after a save the page keeps what is on screen until the new read arrives, and a row is redrawn from it (the stale case too).
  let shown = $state.raw<{ entityId: string; list: BankList; accounts: PickerItem[]; parents: TreeRow[] } | null>(null);
  let failedFor = $state<string | null>(null);

  /** The categories a mapping may point at: postable categories, under the group they sit in (its stored name), grouped (POLY-209 ruling §5). */
  function pickable(chart: ChartTree): PickerItem[] {
    return chart.accounts
      .filter((a) => a.postable && a.group !== null && a.taxTag !== null)
      .map((a) => {
        const place = placeIn(chart.accounts, a);
        return { id: a.id, number: a.number, name: a.name, path: `${place.group.number} ${place.group.name}`, tag: a.taxTag, contra: a.contra ? { side: a.normalSide, cls: a.class } : null, parentId: a.parentId, ...place };
      });
  }
  $effect(() => {
    const { bank, entityId } = data;
    if (!bank || !entityId) return;
    bank.then(
      (b) => {
        if (bank !== data.bank) return;
        shown = { entityId, list: b.list, accounts: pickable(b.chart), parents: chartParents(b.chart.accounts) };
        failedFor = null;
      },
      () => {
        if (bank === data.bank) failedFor = entityId;
      },
    );
  });
  const current = $derived(shown && shown.entityId === data.entityId ? shown : null);
</script>

<svelte:head><title>Rules · Polycarpic</title></svelte:head>

<SectionNav label="Transactions" sections={TXN_SECTIONS} />

{#if !data.entityId}
  <EmptyState title="Rules" />
{:else}
  {#key data.entityId}
    {#if failedFor === data.entityId}
      <p role="alert" class="text-sm"><strong>Couldn’t load the bank categories.</strong> Nothing was changed. Reload the page to try again.</p>
    {:else}
      <BankView list={current?.list ?? null} entity={{ id: data.entityId, name: data.entityName }} accounts={current?.accounts ?? []} parents={current?.parents ?? []} providers={data.providers} />
    {/if}
  {/key}
{/if}
