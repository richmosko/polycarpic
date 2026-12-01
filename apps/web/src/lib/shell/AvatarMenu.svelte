<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { DropdownMenu } from 'bits-ui';
  import NotificationsPanel from '../notifications/NotificationsPanel.svelte';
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
  const ic = 'size-4 shrink-0 text-muted-foreground';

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
    class="bg-popover text-popover-foreground border-border z-50 border p-1 shadow-md {up ? 'rounded-lg' : 'min-w-48 rounded-md'}"
  >
    <DropdownMenu.Item disabled aria-disabled="true" class="text-muted-foreground gap-2.5 rounded px-3 py-1.5 text-sm {row}"><Icon name="user" class={ic} />Profile</DropdownMenu.Item>
    <DropdownMenu.Item
      onSelect={() => {
        onnavigate?.();
        goto(withEntity('/settings/sessions', page.data.current ?? null));
      }}
      class="gap-2.5 rounded px-3 py-1.5 text-sm {row}"><Icon name="settings" class={ic} />Settings</DropdownMenu.Item>
    {#if session}
      <DropdownMenu.Item
        onSelect={() => {
          opening = true;
          notifications = true;
        }}
        class="data-highlighted:bg-accent gap-2.5 rounded px-3 py-1.5 text-sm {row}"><Icon name="bell" class={ic} />Notifications</DropdownMenu.Item>
    {/if}
    <DropdownMenu.Item disabled aria-disabled="true" class="text-muted-foreground gap-2.5 rounded px-3 py-1.5 text-sm {row}"><Icon name="sliders" class={ic} />Preferences</DropdownMenu.Item>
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
      <DropdownMenu.Group>
        <DropdownMenu.GroupHeading class="text-muted-foreground flex items-center gap-2.5 px-3 py-1 text-xs"
          ><Icon name="moon" class={ic} />Theme</DropdownMenu.GroupHeading
        >
        <DropdownMenu.RadioGroup value={theme} onValueChange={setTheme}>
          {#each themes as [option, text] (option)}
            <DropdownMenu.RadioItem
              value={option}
              closeOnSelect={false}
              class="data-highlighted:bg-accent rounded px-3 py-1.5 text-sm data-[state=checked]:font-semibold"
            >
              {#snippet children({ checked })}
                <span class="inline-flex w-4 shrink-0 items-center" data-testid="theme-check">
                  {#if checked}<Icon name="check" class="size-4" />{/if}
                </span>
                {text}
              {/snippet}
            </DropdownMenu.RadioItem>
          {/each}
        </DropdownMenu.RadioGroup>
      </DropdownMenu.Group>
      <DropdownMenu.Item
        disabled
        aria-disabled="true"
        class="text-muted-foreground rounded px-3 py-1.5 text-sm">Shortcuts</DropdownMenu.Item
      >
    {/if}
    {#if session}
      <DropdownMenu.Separator class="bg-border my-1 h-px" />
      <DropdownMenu.Item onSelect={logOut} class="text-destructive gap-2.5 rounded px-3 py-1.5 text-sm {row}"><Icon name="log-out" class="size-4 shrink-0" />Log out</DropdownMenu.Item>
    {/if}
  </DropdownMenu.Content>
{/snippet}

<DropdownMenu.Root>
  <DropdownMenu.Trigger
    class="group hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent flex w-full items-center rounded-md text-left text-sm focus-visible:ring-2 focus-visible:outline-none {up ? 'min-h-14 gap-2.5 px-3 py-2' : 'gap-3 p-2'}"
  >
    <span
      aria-hidden="true"
      class="bg-sidebar-border flex shrink-0 items-center justify-center rounded-full font-medium {up ? 'size-[34px] text-[13px]' : 'size-8 text-xs'}"
      >{initial}</span
    >
    <span class="sr-only">{name}</span>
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
  <NotificationsPanel onclose={() => (notifications = false)} />
{/if}
