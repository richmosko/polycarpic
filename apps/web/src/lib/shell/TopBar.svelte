<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import EntitySelector from './EntitySelector.svelte';
  import { currentEntity, entityLabel } from './entity-switcher';
  import { NAV } from './nav';

  let {
    ontoggle,
    more,
  }: { ontoggle: () => void; more?: Snippet } = $props();

  const heldLabel = $derived(page.data.held && page.data.session ? entityLabel({ name: page.data.session.user.name, ownPerson: true }) : undefined);
  const entities = $derived<{ id: string; name: string }[]>(page.data.switcher ?? []);
  const title = $derived(NAV.find((n) => n.href === page.url.pathname)?.label ?? 'Polycarpic');
</script>

<header
  data-testid="top-row"
  class="bg-background text-foreground border-border flex h-14 items-center gap-3 border-b px-4"
>
  <button
    type="button"
    onclick={ontoggle}
    aria-label="Toggle sidebar"
    class="focus-visible:ring-ring rounded-md p-2 focus-visible:ring-2 focus-visible:outline-none md:hidden"
  >
    <svg aria-hidden="true" viewBox="0 0 24 24" class="size-5 fill-none stroke-current stroke-2">
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  </button>
  <nav aria-label="Breadcrumb" class="flex-auto shrink-0">
    <ol class="flex items-center gap-2 text-sm">
      <li class="text-muted-foreground"><a href="/dashboard" class="hover:underline">Home</a></li>
      <li aria-hidden="true" class="text-muted-foreground">/</li>
      <li><h1 aria-current="page" class="font-heading truncate text-base font-semibold">{title}</h1></li>
    </ol>
  </nav>
  <EntitySelector {entities} current={currentEntity(entities, page.url)} {heldLabel} />
  {#if more}{@render more()}{/if}
</header>
