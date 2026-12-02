<script lang="ts">
  import { DropdownMenu } from 'bits-ui';
  import Icon from '../shell/Icon.svelte';
  import MenuAction from './MenuAction.svelte';
  import { CO_OWNER_REASON, type RowAction } from './copy';
  import { OFFERS_BLOCKED, type OfferAction } from './offers';

  let {
    id,
    name,
    actions,
    offer = null,
    onchoose,
    onoffer,
  }: { id: string; name: string; actions: RowAction[]; offer?: OfferAction | null; onchoose: (action: RowAction) => void; onoffer: () => void } = $props();

  const lowers = $derived(actions.filter((a) => a.kind === 'lower'));
  const removal = $derived(actions.find((a) => a.kind === 'remove'));
  const blocked = $derived(actions.some((a) => a.unavailable));
  const reasonId = $derived(`${id}-why`);
  /** The confirm takes the focus; the menu must not take it back to its trigger as it closes. */
  let chose = false;

  const item = 'flex cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13px] outline-none data-highlighted:bg-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-50';
  function pick(a: RowAction) {
    if (a.unavailable) return;
    chose = true;
    onchoose(a);
  }
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger {id} aria-label="Actions for {name}" class="hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring flex size-7 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none">
    <Icon name="more" class="size-4" />
  </DropdownMenu.Trigger>
  <DropdownMenu.Portal>
    <DropdownMenu.Content
      align="end"
      sideOffset={4}
      onCloseAutoFocus={(e) => {
        if (chose) e.preventDefault();
        chose = false;
      }}
      class="bg-popover text-popover-foreground border-popover-border z-40 w-[220px] rounded-md border p-1.5 shadow-lg"
    >
      <!-- An unavailable action stays reachable by keyboard, so its reason is read (aria-disabled, not disabled). -->
      {#if offer}
        {@const o = offer}
        <DropdownMenu.Item
          closeOnSelect={!o.unavailable}
          onSelect={() => {
            if (o.unavailable) return;
            chose = true;
            onoffer();
          }}
          class={item}
        >
          {#snippet child({ props })}
            <MenuAction item={props} unavailable={o.unavailable} reasonId="{id}-offer-why">
              <Icon name="user-plus" class="text-muted-foreground size-4 shrink-0" />{o.label}
            </MenuAction>
          {/snippet}
        </DropdownMenu.Item>
        {#if o.unavailable}<p id="{id}-offer-why" class="text-muted-foreground px-2 pt-1 pb-0.5 text-xs">{OFFERS_BLOCKED}</p>{/if}
      {/if}
      {#each lowers as a (a.label)}
        <DropdownMenu.Item closeOnSelect={!a.unavailable} onSelect={() => pick(a)} class={item}>
          {#snippet child({ props })}
            <MenuAction item={props} unavailable={a.unavailable} {reasonId}>
              <Icon name="arrow-down" class="text-muted-foreground size-4 shrink-0" />{a.label}
            </MenuAction>
          {/snippet}
        </DropdownMenu.Item>
      {/each}
      {#if lowers.length || blocked}
        <DropdownMenu.Separator class="bg-border my-1 h-px" />
      {/if}
      {#if blocked}
        <p id={reasonId} class="text-muted-foreground px-2 pt-1 pb-0.5 text-xs">{CO_OWNER_REASON}</p>
      {/if}
      {#if removal}
        <DropdownMenu.Item closeOnSelect={!removal.unavailable} onSelect={() => pick(removal)} class="{item} text-destructive">
          {#snippet child({ props })}
            <MenuAction item={props} unavailable={removal.unavailable} {reasonId}>
              <Icon name="user-x" class="size-4 shrink-0" />{removal.label}
            </MenuAction>
          {/snippet}
        </DropdownMenu.Item>
      {/if}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>
