<script lang="ts">
  // General Ledger's top-row More menu (DESIGN: general-ledger.html, export.html#reached-from): "Export this entity…" opens Settings › Export for the
  // current entity. Shown to owners only; the page and the API check the role again.
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { DropdownMenu } from 'bits-ui';
  import Icon from '../shell/Icon.svelte';
  import { withEntity } from '../shell/shell-data';

  const owns = $derived(page.data.switcher?.find((e: { id: string }) => e.id === page.data.current)?.role === 'owner');
  const item = 'flex cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13px] outline-none data-highlighted:bg-accent';
</script>

{#if owns}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger aria-label="More actions" title="More" class="hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring ml-1 flex size-9 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none max-md:size-11">
      <Icon name="more-vertical" class="size-4" />
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content align="end" sideOffset={4} class="bg-popover text-popover-foreground border-popover-border z-40 w-[220px] rounded-md border p-1.5 shadow-lg">
        <DropdownMenu.Item class={item} onSelect={() => goto(withEntity('/settings/export', page.data.current ?? null))}>
          <Icon name="download" class="text-muted-foreground size-4 shrink-0" />Export this entity…
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
{/if}
