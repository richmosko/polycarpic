<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { afterNavigate } from '$app/navigation';
  import { onMount, tick } from 'svelte';
  import Sidebar from './Sidebar.svelte';
  import type { ShellSession } from './session';

  // The phone's menu sheet (DESIGN § Phone shell): the sidebar itself in a modal dialog. Closed on every load.
  let { open = $bindable(false), session }: { open: boolean; session: ShellSession | null } = $props();

  /** A link was followed: the sheet closes, and focus goes to the new page's title instead of back to Open menu. */
  let followed = false;

  const title = () => document.getElementById('page-title');

  function onnavigate() {
    followed = true;
    open = false;
  }

  afterNavigate(async () => {
    if (!followed) return;
    followed = false;
    open = false;
    await tick();
    title()?.focus();
  });

  // Widening past the fold shows the docked sidebar: the sheet closes.
  onMount(() => {
    const wide = matchMedia('(min-width: 47.5625rem)');
    const close = () => {
      if (wide.matches) open = false;
    };
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  });

  // A swipe to the left on the sheet closes it; the left edge never opens it (iOS Safari keeps that gesture for Back).
  let from: { x: number; y: number } | null = null;
  const down = (e: PointerEvent) => (from = { x: e.clientX, y: e.clientY });
  const move = (e: PointerEvent) => {
    if (!from) return;
    const dx = e.clientX - from.x;
    if (dx < -48 && Math.abs(dx) > Math.abs(e.clientY - from.y) * 1.5) {
      from = null;
      open = false;
    }
  };
  const up = () => (from = null);
</script>

<Dialog.Root bind:open>
  <Dialog.Portal>
    <Dialog.Overlay class="menu-scrim fixed inset-0 z-40" />
    <Dialog.Content
      id="app-menu"
      aria-label="Menu"
      aria-describedby={undefined}
      data-testid="menu-sheet"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        const here = document.querySelector<HTMLElement>('[data-testid="sidebar-sheet"] a[aria-current="page"]');
        (here ?? document.querySelector<HTMLElement>('[data-testid="sidebar-sheet"] a'))?.focus();
      }}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        if (!followed) document.getElementById('menu-trigger')?.focus();
      }}
      onpointerdown={down}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={up}
      class="menu-sheet bg-sidebar text-sidebar-foreground border-sidebar-border fixed top-[calc(env(safe-area-inset-top,0px)+12px)] bottom-[calc(env(safe-area-inset-bottom,0px)+12px)] left-3 z-41 flex w-[min(304px,calc(100vw-72px))] touch-pan-y flex-col rounded-xl border p-3 shadow-[0_24px_48px_-12px_oklch(0_0_0/45%)] outline-none"
    >
      <Dialog.Title class="sr-only">Menu</Dialog.Title>
      <Sidebar {session} variant="sheet" {onnavigate} />
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
