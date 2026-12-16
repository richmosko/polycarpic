<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { page } from '$app/state';
  import AvatarMenu from './AvatarMenu.svelte';
  import Icon from './Icon.svelte';
  import { inSection, NAV } from './nav';
  import type { ShellSession } from './session';
  import { withEntity } from './shell-data';

  // `rail:` variants (app.css) key on <html data-sidebar="collapsed">, set by hooks.server.ts from the
  // `sidebar:state` cookie, so the first paint is right with no script.
  // `sheet` is the same sidebar as the phone's menu sheet (DESIGN § Phone shell): always expanded, never reads or writes the remembered state.
  let {
    session,
    collapsed = false,
    ontoggle,
    variant = 'docked',
    onnavigate,
    onsearch,
    shortcut = '⌘K',
  }: {
    session: ShellSession | null;
    collapsed?: boolean;
    ontoggle?: () => void;
    variant?: 'docked' | 'sheet';
    onnavigate?: () => void;
    /** Opens the search dialog (DESIGN § Search); the docked sidebar only, since a phone has its own button in the top row. */
    onsearch?: (opener: HTMLElement) => void;
    shortcut?: string;
  } = $props();

  const sheet = $derived(variant === 'sheet');
</script>

<svelte:element
  this={sheet ? 'div' : 'aside'}
  data-testid={sheet ? 'sidebar-sheet' : 'sidebar'}
  id={sheet ? undefined : 'app-sidebar'}
  aria-label={sheet ? undefined : 'Sidebar'}
  class={sheet
    ? 'flex h-full flex-col'
    : 'bg-sidebar text-sidebar-foreground border-sidebar-border hidden w-60 flex-col rounded-xl border md:sticky md:z-auto md:m-4 md:mr-0 md:flex md:h-[calc(100svh-2rem)] md:shrink-0 rail:w-16'}
>
  {#if sheet}
    <div class="flex items-center py-1.5 pr-1 pl-2.5 pb-3.5">
      <span class="text-sidebar-brand shrink-0"><Icon name="mark" class="size-6" stroke={1.5} /></span>
      <span aria-hidden="true" class="font-heading ml-2.5 flex-1 truncate text-lg font-semibold">Polycarpic</span>
      <Dialog.Close
        aria-label="Close menu"
        class="hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-sidebar-ring -my-2 -mr-1.5 flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <Icon name="x" class="size-5" />
      </Dialog.Close>
    </div>
  {:else}
    <div class="flex p-2">
      <button
        type="button"
        onclick={ontoggle}
        aria-expanded={!collapsed}
        data-testid="sidebar-toggle"
        class="hover:bg-sidebar-accent focus-visible:ring-sidebar-ring group relative flex w-full items-center gap-2 rounded-md p-2 text-left focus-visible:ring-2 focus-visible:outline-none"
      >
        <span
          data-testid="brand-mark"
          class="text-sidebar-brand shrink-0 rail:group-hover:hidden rail:group-focus-visible:hidden"
        >
          <Icon name="mark" class="size-6" stroke={1.5} />
        </span>
        <!-- Rail only, on hover or keyboard focus: the expand cue replaces the mark (DESIGN sidebar-flow). -->
        <span
          aria-hidden="true"
          data-testid="rail-expand-icon"
          class="bg-sidebar-accent hidden shrink-0 rounded-md rail:group-focus-visible:inline-flex rail:group-hover:inline-flex"
        >
          <Icon name="panelOpen" class="size-6" />
        </span>
        <span
          role="tooltip"
          data-testid="rail-expand-tooltip"
          class="bg-foreground text-background absolute top-1/2 left-full z-30 ml-3 hidden -translate-y-1/2 rounded-md px-2 py-1 text-xs whitespace-nowrap rail:group-focus-visible:block rail:group-hover:block"
          >Expand sidebar</span
        >
        <span class="sr-only">{collapsed ? 'Expand sidebar' : 'Collapse sidebar'}</span>
        <span aria-hidden="true" class="font-heading flex-1 truncate text-lg font-semibold rail:hidden">Polycarpic</span>
        <Icon name="panelClose" class="size-5 shrink-0 rail:hidden" />
      </button>
    </div>
  {/if}
  <nav aria-label="Main" class="flex-1 overflow-y-auto {sheet ? 'pt-1' : 'p-2'}">
    <ul class="flex flex-col {sheet ? 'gap-0.5' : 'gap-1'}">
      {#if !sheet && onsearch}
        <li>
          <!-- A button that opens the dialog, never a page, so it is never the current item. -->
          <button
            type="button"
            data-testid="search-open"
            aria-haspopup="dialog"
            aria-keyshortcuts="Meta+K Control+K"
            onclick={(e) => onsearch(e.currentTarget)}
            class="hover:bg-sidebar-accent focus-visible:ring-sidebar-ring flex w-full items-center gap-3 rounded-md p-2 text-left text-sm focus-visible:ring-2 focus-visible:outline-none"
          >
            <Icon name="search" class="size-5 shrink-0" />
            <!-- On the rail the word is hidden only from sight, so the button keeps its name from its own text (no aria-label to mismatch it). -->
            <span class="truncate rail:sr-only">Search</span>
            <kbd aria-hidden="true" class="border-sidebar-foreground/30 ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-sm border px-1.5 text-[11px] leading-none font-medium whitespace-nowrap opacity-80 rail:hidden">{shortcut}</kbd>
          </button>
        </li>
      {/if}
      {#each NAV as item (item.href)}
        {@const current = inSection(item.href, page.url.pathname) && page.status < 400}
        <li>
          <a
            href={withEntity(item.href, page.data.current ?? null)}
            aria-label={item.label}
            aria-current={current ? 'page' : undefined}
            onclick={sheet ? onnavigate : undefined}
            class="hover:bg-sidebar-accent focus-visible:ring-sidebar-ring flex items-center rounded-md focus-visible:ring-2 focus-visible:outline-none
              {sheet ? 'min-h-[46px] gap-3.5 px-3 text-[15px]' : 'gap-3 p-2 text-sm'}
              {current ? 'bg-sidebar-accent text-sidebar-accent-foreground font-semibold' : ''}"
          >
            <Icon name={item.icon} class="size-5 shrink-0" />
            <span class="truncate {sheet ? '' : 'rail:hidden'}">{item.label}</span>
          </a>
        </li>
      {/each}
    </ul>
  </nav>
  <div class="border-sidebar-border relative border-t {sheet ? 'pt-2.5' : 'p-2'}">
    <AvatarMenu {session} placement={sheet ? 'up' : 'right'} {onnavigate} />
  </div>
</svelte:element>
