<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import EntitySelector from './EntitySelector.svelte';
  import Icon from './Icon.svelte';
  import { entityLabel } from './entity-switcher';
  import { NAV } from './nav';
  import { withEntity, type SwitcherEntry } from './shell-data';

  // Above 760px one line: breadcrumb left, entity selector right. Below it two tiers (DESIGN § Phone shell): Open menu left and the
  // entity selector right, then the page title on its own line.
  let {
    onmenu,
    menuOpen = false,
    more,
  }: { onmenu: () => void; menuOpen?: boolean; more?: Snippet } = $props();

  const heldLabel = $derived(page.data.held && page.data.session ? entityLabel({ name: page.data.session.user.name, ownPerson: true }) : undefined);
  const entities = $derived<SwitcherEntry[]>(page.data.switcher ?? []);
  const title = $derived(NAV.find((n) => n.href === page.url.pathname)?.label ?? 'Polycarpic');
</script>

<header
  data-testid="top-row"
  class="bg-background text-foreground border-border flex h-14 items-center gap-3 border-b px-4
    max-md:h-auto max-md:flex-wrap max-md:gap-x-2 max-md:gap-y-0.5 max-md:border-b-0 max-md:px-3 max-md:pt-[calc(env(safe-area-inset-top,0px)+6px)] max-md:pb-1"
>
  <button
    type="button"
    id="menu-trigger"
    onclick={onmenu}
    aria-label="Open menu"
    aria-haspopup="dialog"
    aria-expanded={menuOpen}
    aria-controls="app-menu"
    class="focus-visible:ring-ring -ml-1 hidden size-11 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none max-md:order-1 max-md:flex"
  >
    <Icon name="menu" class="size-5" />
  </button>
  <nav aria-label="Breadcrumb" class="flex-auto shrink-0 max-md:order-3 max-md:basis-full max-md:px-1">
    <ol class="flex items-center gap-2 text-sm">
      <li class="text-muted-foreground max-md:hidden"><a href={withEntity('/dashboard', page.data.current ?? null)} class="hover:underline">Home</a></li>
      <li aria-hidden="true" class="text-muted-foreground max-md:hidden">/</li>
      <li class="min-w-0">
        <h1 id="page-title" tabindex="-1" aria-current="page" class="font-heading truncate text-base font-semibold outline-none max-md:text-[26px] max-md:leading-[34px] max-md:tracking-[-0.015em]">{title}</h1>
      </li>
    </ol>
  </nav>
  <div class="flex min-w-0 items-center max-md:order-2 max-md:ml-auto max-md:gap-0.5">
    <EntitySelector {entities} current={page.data.current ?? null} cluster={page.data.cluster ?? null} {heldLabel} />
    {#if more}{@render more()}{/if}
  </div>
</header>
