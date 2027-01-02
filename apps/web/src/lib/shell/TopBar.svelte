<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import EntitySelector from './EntitySelector.svelte';
  import Icon from './Icon.svelte';
  import { useUnread } from '../notifications/unread.svelte';
  import { entityLabel } from './entity-switcher';
  import { pageTitle } from './nav';
  import type { SwitcherEntry } from './shell-data';

  // Above 760px one line: breadcrumb left, entity selector right. Below it two tiers (DESIGN § Phone shell): Open menu left and the
  // entity selector right, then the page title on its own line.
  let {
    onmenu,
    menuOpen = false,
    more,
    onsearch,
  }: { onmenu: () => void; menuOpen?: boolean; more?: Snippet; onsearch?: (opener: HTMLElement) => void } = $props();
  const unread = useUnread();

  const heldLabel = $derived(page.data.held && page.data.session ? entityLabel({ name: page.data.session.user.name, ownPerson: true }) : undefined);
  const entities = $derived<SwitcherEntry[]>(page.data.switcher ?? []);
  const title = $derived(pageTitle(page.url.pathname, page.status));
  // DESIGN 0.58.1: on a phone, a register's breadcrumb is its page title, so the bar's title is kept for screen readers only.
  const crumbTitled = $derived(page.status < 400 && page.url.pathname.startsWith('/general-ledger/accounts/'));
</script>

<header
  data-testid="top-row"
  class="bg-background text-foreground flex h-14 items-center gap-3 px-4
    max-md:h-auto max-md:flex-wrap max-md:gap-x-2 max-md:gap-y-0.5 max-md:px-3 max-md:pt-[calc(env(safe-area-inset-top,0px)+6px)] max-md:pb-1"
>
  <button
    type="button"
    id="menu-trigger"
    onclick={onmenu}
    aria-label="Open menu"
    aria-describedby={unread.count > 0 ? 'menu-unread' : undefined}
    aria-haspopup="dialog"
    aria-expanded={menuOpen}
    aria-controls="app-menu"
    class="focus-visible:ring-ring relative -ml-1 hidden size-11 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none max-md:order-1 max-md:flex"
  >
    <Icon name="menu" class="size-5" />
    <!-- POLY-193: on a phone the avatar is inside the menu, so the closed button carries a dot, with no number. -->
    {#if unread.count > 0}<span data-testid="unread-dot" aria-hidden="true" class="bg-primary ring-background absolute top-2 right-2 size-2 rounded-full ring-2"></span><span id="menu-unread" hidden>Unread notifications</span>{/if}
  </button>
  <nav aria-label="Breadcrumb" class="flex-auto shrink-0 max-md:order-3 max-md:px-1 {onsearch ? 'max-md:basis-[calc(100%-54px)]' : 'max-md:basis-full'} {crumbTitled ? 'max-md:sr-only' : ''}">
    <ol class="flex items-center gap-2 text-sm">
      <li class="min-w-0">
        <h1 id="page-title" tabindex="-1" aria-current="page" class="font-heading truncate text-base font-semibold outline-none max-md:text-[26px] max-md:leading-[34px] max-md:tracking-[-0.015em]">{title}</h1>
      </li>
    </ol>
  </nav>
  {#if onsearch}
    <!-- A phone's way into search (DESIGN § Phone shell, tier 2): at the right end of the page title. Wider screens use the sidebar row and ⌘K. -->
    <button
      type="button"
      data-testid="search-trigger"
      aria-label="Search"
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K"
      onclick={(e) => onsearch(e.currentTarget)}
      class="search-trigger focus-visible:ring-ring -mr-1.5 ml-auto hidden size-11 shrink-0 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none max-md:order-4 max-md:flex"
    >
      <Icon name="search" class="size-5" />
    </button>
  {/if}
  <div class="flex min-w-0 items-center max-md:order-2 max-md:ml-auto max-md:gap-0.5">
    <EntitySelector {entities} current={page.data.current ?? null} cluster={page.data.cluster ?? null} {heldLabel} locked={page.data.locked ?? 0} />
    {#if more}{@render more()}{/if}
  </div>
</header>
