<script lang="ts">
  // The General Ledger's three sections (general-ledger.html): one tab row, one panel visible at a time, the tab carried by the URL hash (ARCH §2.4).
  // No hash or `#chart` is the chart; a `#je-…` hash selects Journal entries, which finds the row itself.
  import type { Snippet } from 'svelte';
  import { parseJeHash } from '../gl/journal';
  import '../transactions/transactions.css';

  let { chart, map, journal }: { chart: Snippet; map: Snippet; journal: Snippet } = $props();

  const TABS = [
    ['list', 'Chart of accounts'],
    ['map', 'Balance sheet map'],
    ['journal', 'Journal entries'],
  ] as const;
  type Id = (typeof TABS)[number][0];
  const fromHash = (h: string): Id => (parseJeHash(h) !== null ? 'journal' : (TABS.find(([id]) => `#${id}` === h)?.[0] ?? 'list'));
  let tab = $state<Id>('list');
  $effect(() => {
    tab = fromHash(location.hash);
    const on = () => (tab = fromHash(location.hash));
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  });
  function pick(id: Id) {
    tab = id;
    history.replaceState(history.state, '', id === 'list' ? location.pathname + location.search : `#${id}`);
  }
  function key(e: KeyboardEvent, i: number) {
    const to = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    pick(TABS[to]![0]);
    document.getElementById(`gl-tab-${TABS[to]![0]}`)?.focus();
  }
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
  {:else if tab === 'map'}
    <div id="gl-panel-map" role="tabpanel" aria-labelledby="gl-tab-map" tabindex="-1">{@render map()}</div>
  {:else}
    <div id="gl-panel-journal" role="tabpanel" aria-labelledby="gl-tab-journal" tabindex="-1">{@render journal()}</div>
  {/if}
</div>
