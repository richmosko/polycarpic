<script lang="ts">
  import { onMount } from 'svelte';
  import { beforeNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { onNavigation } from '../lib/notifications/offer';
  import '../app.css';
  import { readSidebar, writeSidebar } from '../lib/shell/sidebar-state';
  import { writeEntityHint } from '../lib/shell/entity-hint';
  import MenuSheet from '../lib/shell/MenuSheet.svelte';
  import Sidebar from '../lib/shell/Sidebar.svelte';
  import TopBar from '../lib/shell/TopBar.svelte';

  let { children, data } = $props();

  // A press held for the invitation page lives for that one navigation only.
  beforeNavigate((n) => onNavigation(n.type, n.to?.url.pathname ?? null));

  // The passkey offer and the invitation page are pages in Sign in's split layout, with one thing on them: no app shell (DESIGN 5.16, 5.17).
  const bare = $derived(page.url.pathname === '/passkey-offer' || page.url.pathname === '/invitation' || page.url.pathname.startsWith('/invitation/'));

  // The look follows <html data-sidebar> (set by the server from the cookie); this state only drives labels.
  let collapsed = $state(false);
  let menuOpen = $state(false);

  // The last-viewed entity is a per-device hint, written here for the resolved id only (POLY-133 R5): never for a held user, who has none.
  $effect(() => {
    if (data.current) writeEntityHint(data.current);
  });

  onMount(() => {
    collapsed = readSidebar();
  });

  function toggleCollapsed() {
    collapsed = !collapsed;
    writeSidebar(collapsed);
  }
</script>

{#if data.session && !bare}
  <div class="bg-background text-foreground flex min-h-screen">
    <Sidebar session={data.session} {collapsed} ontoggle={toggleCollapsed} />
    <MenuSheet bind:open={menuOpen} session={data.session} />
    <main id="main" class="flex min-w-0 flex-1 flex-col">
      <TopBar onmenu={() => (menuOpen = true)} {menuOpen} />
      <div class="flex-1 p-6 max-md:px-4 max-md:pt-3 max-md:pb-[calc(env(safe-area-inset-bottom,0px)+24px)]">
        {@render children()}
      </div>
    </main>
  </div>
{:else}
  <!-- Signed out, or the offer: no app chrome, only the page. -->
  <main id="main" class="bg-background text-foreground min-h-screen p-6">
    {@render children()}
  </main>
{/if}
