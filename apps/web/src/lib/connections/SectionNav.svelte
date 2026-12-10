<script lang="ts">
  import { page } from '$app/state';
  import { withEntity } from '../shell/shell-data';

  // A page's section row (DESIGN 5.19, Settings' `.subnav` pattern): plain links to fixed in-app paths; the current one is marked.
  // Custodial Accounts (Accounts, Connections) by default; Transactions passes its own (Transactions, Rules).
  let {
    label = 'Custodial Accounts',
    sections = [
      ['Accounts', '/custodial-accounts'],
      ['Connections', '/custodial-accounts/connections'],
    ],
  }: { label?: string; sections?: readonly (readonly [string, string])[] } = $props();
  const link = 'border-b-2 border-transparent px-0.5 pt-2 pb-2.5 -mb-px text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=page]:border-primary aria-[current=page]:font-semibold aria-[current=page]:text-foreground';
</script>

<nav aria-label={label} class="border-border mb-5 flex gap-5 overflow-x-auto border-b [scrollbar-width:none]">
  {#each sections as [text, path] (path)}
    <a href={withEntity(path, page.data.current ?? null)} aria-current={page.url.pathname === path ? 'page' : undefined} class={link}>{text}</a>
  {/each}
</nav>
