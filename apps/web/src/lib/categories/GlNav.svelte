<script lang="ts">
  import { page } from '$app/state';
  import { withEntity } from '../shell/shell-data';

  // The General Ledger section row (DESIGN spec § Categories and tax treatments, "Where it lives"): plain links to fixed in-app paths; the current one is marked.
  // Ledger is the landing and keeps today's placeholder until the General Ledger screens issue adds its tabs here.
  const sections: [string, string][] = [
    ['Ledger', '/general-ledger'],
    ['Categories', '/general-ledger/categories'],
    ['Bank categories', '/general-ledger/bank-categories'],
  ];
  const link = 'border-b-2 border-transparent px-0.5 pt-2 pb-2.5 -mb-px text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=page]:border-primary aria-[current=page]:font-semibold aria-[current=page]:text-foreground';
</script>

<nav aria-label="General Ledger" class="border-border mb-5 flex gap-5 overflow-x-auto border-b [scrollbar-width:none]">
  {#each sections as [label, path] (path)}
    <a href={withEntity(path, page.data.current ?? null)} aria-current={page.url.pathname === path ? 'page' : undefined} class={link}>{label}</a>
  {/each}
</nav>
