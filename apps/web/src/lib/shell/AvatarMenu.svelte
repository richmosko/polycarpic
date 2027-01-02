<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { DropdownMenu } from 'bits-ui';
  import NotificationsPanel from '../notifications/NotificationsPanel.svelte';
  import { unreadLabel } from '../notifications/notices';
  import { useUnread } from '../notifications/unread.svelte';
  import Icon from './Icon.svelte';
  import type { ShellSession } from './session';
  import { withEntity } from './shell-data';
  import { applyTheme, readTheme, type Theme } from './theme';

  // `up`: inside the phone's menu sheet (DESIGN § Phone shell): opens upward at the sheet's width, 44px items, Theme as a segmented row.
  let { session, placement = 'right', onnavigate }: { session: ShellSession | null; placement?: 'right' | 'up'; onnavigate?: () => void } = $props();
  const up = $derived(placement === 'up');
  const themes = [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto']] as const;

  let theme = $state<Theme>(readTheme());
  const name = $derived(session?.user.name ?? 'Account');
  const initial = $derived(name.slice(0, 1).toUpperCase());

  const row = $derived(up ? 'flex min-h-11 items-center' : 'flex items-center');
  const ic = 'size-4 shrink-0';
  const on = 'data-highlighted:bg-accent data-highlighted:text-accent-foreground cursor-pointer select-none';
  const off = 'text-muted-foreground aria-disabled:cursor-not-allowed select-none';

  // POLY-193: the unread count, on the avatar and at the end of the Notifications row. The number is drawn from data-count, so the
  // avatar's text stays the initial and the row's name stays "Notifications"; the avatar button's name says the count.
  const unread = useUnread();
  const badge = $derived(session ? unreadLabel(unread.count) : null);
  const pill = 'bg-primary text-primary-foreground min-w-4 rounded-full px-1 text-center text-[10px] leading-4 font-semibold';

  let notifications = $state(false);
  /** The panel takes the focus; the menu must not take it back to its trigger as it closes. */
  let opening = false;

  async function logOut() {
    await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    location.assign('/sign-in');
  }

  function setTheme(value: string) {
    theme = value as Theme;
    applyTheme(theme);
  }
</script>

{#snippet menu()}
  <DropdownMenu.Content
    onCloseAutoFocus={(e) => {
      if (opening) e.preventDefault();
      opening = false;
    }}
    side={up ? 'top' : 'right'}
    align={up ? 'start' : 'end'}
    sideOffset={up ? 8 : 12}
    style={up ? 'width: var(--bits-dropdown-menu-anchor-width)' : undefined}
    class="bg-popover text-popover-foreground border-popover-border z-50 border p-1 shadow-[0_8px_24px_oklch(0_0_0/20%)] dark:shadow-[0_12px_32px_oklch(0_0_0/60%)] {up ? 'rounded-lg' : 'min-w-48 rounded-md'}"
  >
    <DropdownMenu.Item disabled aria-disabled="true" class="{off} gap-2.5 rounded px-3 py-1.5 text-sm {row}"><Icon name="user" class={ic} />Profile</DropdownMenu.Item>
    <DropdownMenu.Item
      aria-current={page.url.pathname === '/settings' || page.url.pathname.startsWith('/settings/') ? 'page' : undefined}
      onSelect={() => {
        onnavigate?.();
        goto(withEntity('/settings/second-step', page.data.current ?? null));
      }}
      class="{on} gap-2.5 rounded px-3 py-1.5 text-sm {row}"><Icon name="settings" class={ic} />Settings</DropdownMenu.Item>
    {#if session}
      <DropdownMenu.Item
        onSelect={() => {
          opening = true;
          notifications = true;
        }}
        class="{on} gap-2.5 rounded px-3 py-1.5 text-sm {row}"><Icon name="bell" class={ic} />Notifications{#if badge}<span data-testid="unread-row" aria-hidden="true" data-count={badge} class="{pill} ml-auto after:content-[attr(data-count)]"></span>{/if}</DropdownMenu.Item>
    {/if}
    <DropdownMenu.Item disabled aria-disabled="true" class="{off} gap-2.5 rounded px-3 py-1.5 text-sm {row}"><Icon name="sliders" class={ic} />Preferences</DropdownMenu.Item>
    {#if up}
      <div role="group" aria-label="Theme" class="flex min-h-11 items-center gap-2.5 py-1 pr-1 pl-3 text-sm">
        <Icon name="moon" class={ic} />
        <span class="flex-1">Theme</span>
        <div role="radiogroup" aria-label="Theme" class="bg-muted flex rounded-md p-0.5">
          {#each themes as [option, text] (option)}
            <button
              type="button"
              role="radio"
              aria-checked={theme === option}
              onclick={() => setTheme(option)}
              class="focus-visible:ring-ring rounded px-2.5 py-1.5 text-xs focus-visible:ring-2 focus-visible:outline-none {theme === option ? 'bg-card text-card-foreground font-semibold shadow-sm' : 'text-muted-foreground'}"
            >{text}</button>
          {/each}
        </div>
      </div>
    {:else}
      <div class="flex items-center gap-2.5 py-1 pr-1 pl-3 text-sm">
        <Icon name="moon" class={ic} />
        <span id="theme-label" class="flex-1">Theme</span>
        <DropdownMenu.RadioGroup value={theme} onValueChange={setTheme} aria-labelledby="theme-label" class="bg-muted flex rounded-md p-0.5">
          {#each themes as [option, text] (option)}
            <DropdownMenu.RadioItem
              value={option}
              closeOnSelect={false}
              class="data-highlighted:bg-accent cursor-pointer select-none text-muted-foreground data-[state=checked]:bg-card data-[state=checked]:text-card-foreground rounded px-2.5 py-1.5 text-xs data-[state=checked]:font-semibold data-[state=checked]:shadow-sm"
            >{text}</DropdownMenu.RadioItem>
          {/each}
        </DropdownMenu.RadioGroup>
      </div>
      <DropdownMenu.Item
        disabled
        aria-disabled="true"
        class="{off} gap-2.5 rounded px-3 py-1.5 text-sm {row}"><Icon name="keyboard" class={ic} />Keyboard shortcuts</DropdownMenu.Item
      >
    {/if}
    {#if session}
      <DropdownMenu.Separator class="bg-border my-1 h-px" />
      <DropdownMenu.Item onSelect={logOut} class="data-highlighted:bg-accent dark:data-highlighted:bg-[color-mix(in_srgb,var(--destructive)_15%,var(--popover))] text-destructive cursor-pointer select-none gap-2.5 rounded px-3 py-1.5 text-sm {row}"><Icon name="log-out" class="size-4 shrink-0" />Log out</DropdownMenu.Item>
    {/if}
  </DropdownMenu.Content>
{/snippet}

<DropdownMenu.Root>
  <DropdownMenu.Trigger
    class="group hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent flex w-full items-center rounded-md text-left text-sm focus-visible:ring-2 focus-visible:outline-none {up ? 'min-h-14 gap-2.5 px-3 py-2' : 'gap-3 p-2'}"
  >
    <span
      aria-hidden="true"
      class="bg-secondary text-secondary-foreground relative flex shrink-0 items-center justify-center rounded-full font-medium {up ? 'size-[34px] text-[13px]' : 'size-8 text-xs'}"
      >{initial}{#if badge}<span data-testid="unread-avatar" data-count={badge} class="{pill} ring-sidebar absolute -top-1.5 -right-2 ring-2 after:content-[attr(data-count)]"></span>{/if}</span
    >
    <span class="sr-only">{name}{#if badge}, {badge} unread notifications{/if}</span>
    <span aria-hidden="true" class="truncate {up ? 'flex-1 text-[15px] font-medium' : 'rail:hidden'}">{name}</span>
    {#if up}<Icon name="chevronDown" class="size-4 shrink-0 opacity-70 rotate-180 transition-transform group-data-[state=open]:rotate-0" />{/if}
  </DropdownMenu.Trigger>
  {#if up}
    {@render menu()}
  {:else}
    <DropdownMenu.Portal>{@render menu()}</DropdownMenu.Portal>
  {/if}
</DropdownMenu.Root>

{#if notifications}
  <NotificationsPanel onclose={() => (notifications = false)} onread={unread.clear} />
{/if}
