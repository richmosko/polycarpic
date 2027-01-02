<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { afterNavigate, beforeNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import DashboardMoreMenu from '../lib/dashboard/DashboardMoreMenu.svelte';
  import ExportMoreMenu from '../lib/export/ExportMoreMenu.svelte';
  import { onNavigation } from '../lib/notifications/offer';
  import '../app.css';
  import { readSidebar, writeSidebar } from '../lib/shell/sidebar-state';
  import { writeEntityHint } from '../lib/shell/entity-hint';
  import { lockedSetUp } from '../lib/second-step/locked.svelte';
  import SecondStepSetup from '../lib/second-step/SecondStepSetup.svelte';
  import UnlockedLine from '../lib/second-step/UnlockedLine.svelte';
  import EmptyState from '../lib/shell/EmptyState.svelte';
  import { NAV, pageTitle } from '../lib/shell/nav';
  import MenuSheet from '../lib/shell/MenuSheet.svelte';
  import SearchDialog from '../lib/search/SearchDialog.svelte';
  import { isApple, shortcutHit } from '../lib/search/view';
  import Sidebar from '../lib/shell/Sidebar.svelte';
  import TopBar from '../lib/shell/TopBar.svelte';
  import { provideUnread } from '../lib/notifications/unread.svelte';

  let { children, data } = $props();

  // A press held for the invitation page lives for that one navigation only.
  beforeNavigate((n) => onNavigation(n.type, n.to?.url.pathname ?? null));

  // The passkey offer and the invitation page are pages in Sign in's split layout, with one thing on them: no app shell (DESIGN 5.16, 5.17).
  const bare = $derived(page.url.pathname === '/passkey-offer' || page.url.pathname === '/invitation' || page.url.pathname.startsWith('/invitation/'));

  // POLY-166: every entity is locked, so each entity page is the set-up prompt. Chosen here and nowhere else; an error page stays itself.
  const nothingUsable = $derived((data.locked ?? 0) > 0 && data.switcher?.length === 0 && page.status < 400 && NAV.some((n) => n.href === page.url.pathname));
  // The "entities are open" line belongs to the page set-up was finished on.
  afterNavigate((n) => {
    if (n.from && n.from.url.pathname !== n.to?.url.pathname) lockedSetUp.unlocked = 0;
  });
  async function closeSetUp() {
    const opener = lockedSetUp.open?.opener;
    lockedSetUp.open = null;
    await tick();
    if (!lockedSetUp.unlocked) opener?.focus();
  }

  // The look follows <html data-sidebar> (set by the server from the cookie); this state only drives labels.
  let collapsed = $state(false);
  let menuOpen = $state(false);
  provideUnread(() => data.unread ?? 0);

  // Search (DESIGN § Search): one dialog from the sidebar row, the phone's button and ⌘K (Ctrl K off Apple platforms). Focus goes back to
  // whatever opened it.
  let searchOpen = $state(false);
  let searchOpener = $state<HTMLElement | null>(null);
  let apple = $state(true);
  function openSearch(opener: HTMLElement | null) {
    searchOpener = opener;
    menuOpen = false;
    searchOpen = true;
  }
  function onshortcut(e: KeyboardEvent) {
    if (!data.session || bare || e.defaultPrevented || !shortcutHit(e, apple)) return;
    e.preventDefault();
    if (searchOpen) searchOpen = false;
    else openSearch(document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);
  }

  // The last-viewed entity is a per-device hint, written here for the resolved id only (POLY-133 R5): never for a held user, who has none.
  $effect(() => {
    if (data.current) writeEntityHint(data.current);
  });

  onMount(() => {
    collapsed = readSidebar();
    apple = isApple(navigator.platform || navigator.userAgent);
  });

  function toggleCollapsed() {
    collapsed = !collapsed;
    writeSidebar(collapsed);
  }
</script>

<svelte:window onkeydown={onshortcut} />

{#snippet more()}<ExportMoreMenu />{/snippet}
{#snippet dashboardMore()}<DashboardMoreMenu />{/snippet}

{#if data.session && !bare}
  <div class="bg-background text-foreground flex min-h-screen">
    <Sidebar session={data.session} {collapsed} ontoggle={toggleCollapsed} onsearch={openSearch} shortcut={apple ? '⌘K' : 'Ctrl K'} />
    <MenuSheet bind:open={menuOpen} session={data.session} />
    <SearchDialog bind:open={searchOpen} opener={searchOpener} seats={data.switcher ?? []} />
    <main id="main" class="flex min-w-0 flex-1 flex-col">
      <TopBar onmenu={() => (menuOpen = true)} {menuOpen} onsearch={openSearch} more={page.status >= 400 ? undefined : page.url.pathname === '/general-ledger' ? more : page.url.pathname === '/dashboard' && data.current ? dashboardMore : undefined} />
      <div class="flex-1 p-6 max-md:px-4 max-md:pt-3 max-md:pb-[calc(env(safe-area-inset-bottom,0px)+24px)]">
        {#if lockedSetUp.unlocked > 0 && !data.locked}
          <UnlockedLine count={lockedSetUp.unlocked} ondismiss={() => (lockedSetUp.unlocked = 0)} />
        {/if}
        {#if nothingUsable}
          <EmptyState title={pageTitle(page.url.pathname, page.status)} locked={data.locked} />
        {:else}
          {@render children()}
        {/if}
      </div>
    </main>
  </div>
  <!-- Outside the page: it stays open while its own set-up unlocks the entities and the page under it redraws. -->
  {#if lockedSetUp.open}
    {@const start = lockedSetUp.open}
    <SecondStepSetup resume={start.resume} hasPassword={start.hasPassword} onfinish={closeSetUp} onclose={closeSetUp} />
  {/if}
{:else}
  <!-- Signed out, or the offer: no app chrome, only the page. -->
  <main id="main" class="bg-background text-foreground min-h-screen p-6">
    {@render children()}
  </main>
{/if}
