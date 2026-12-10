<script lang="ts">
  // The General Ledger's three sections (chart-of-accounts.html): one tab row, one panel visible at a time, the tab carried by the URL hash (ARCH §2.4).
  // Balance sheet map and Journal entries are placeholders in this loop, with an onward link each.
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import { withEntity } from '../shell/shell-data';
  import '../transactions/transactions.css';

  let { chart }: { chart: Snippet } = $props();

  const TABS = [
    ['list', 'Chart of accounts'],
    ['map-placeholder', 'Balance sheet map'],
    ['journal-placeholder', 'Journal entries'],
  ] as const;
  type Id = (typeof TABS)[number][0];
  const fromHash = (h: string): Id => (TABS.find(([id]) => `#${id}` === h)?.[0] ?? 'list');
  let tab = $state<Id>('list');
  $effect(() => {
    tab = fromHash(location.hash);
    const on = () => (tab = fromHash(location.hash));
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  });
  function pick(id: Id) {
    tab = id;
    history.replaceState(null, '', id === 'list' ? location.pathname + location.search : `#${id}`);
  }
  function key(e: KeyboardEvent, i: number) {
    const to = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    pick(TABS[to]![0]);
    document.getElementById(`gl-tab-${TABS[to]![0]}`)?.focus();
  }
  const cur = $derived(page.data.current ?? null);
</script>

<div class="txn">
  <div class="txn-toolbar">
    <div class="tabs" role="tablist" aria-label="General Ledger sections">
      {#each TABS as [id, label], i (id)}
        <button class="tab" class:active={tab === id} id="gl-tab-{id}" type="button" role="tab" aria-selected={tab === id} aria-controls="gl-panel-{id}" tabindex={tab === id ? 0 : -1} onclick={() => pick(id)} onkeydown={(e) => key(e, i)}>{label}</button>
      {/each}
    </div>
  </div>

  {#if tab === 'list'}
    <div id="gl-panel-list" role="tabpanel" aria-labelledby="gl-tab-list" tabindex="-1">{@render chart()}</div>
  {:else if tab === 'map-placeholder'}
    <div class="card empty-state cat-empty" id="gl-panel-map-placeholder" role="tabpanel" aria-labelledby="gl-tab-map-placeholder">
      <p class="card-title text-base font-semibold">Balance sheet map</p>
      <p class="card-sub">Not available yet. Each account's balance is on Custodial Accounts.</p>
      <p class="card-sub"><a class="underline" href={withEntity('/custodial-accounts', cur)}>Open Custodial Accounts</a></p>
    </div>
  {:else}
    <div class="card empty-state cat-empty" id="gl-panel-journal-placeholder" role="tabpanel" aria-labelledby="gl-tab-journal-placeholder">
      <p class="card-title text-base font-semibold">Journal entries</p>
      <p class="card-sub">Not available yet. Every posted entry is on Transactions, in the Posted tab, with its Journal ID.</p>
      <p class="card-sub"><a class="underline" href={withEntity('/transactions', cur)}>Open Posted</a></p>
    </div>
  {/if}
</div>
