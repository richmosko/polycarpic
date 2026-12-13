<script lang="ts">
  // The actions menu of a linked account's card (DESIGN § Entries on linked accounts, Where it starts): Adjust balance and Set opening balance.
  // Set opening balance stays listed, aria-disabled with its reason under it, when the account has an opening balance or no import yet.
  import { DropdownMenu } from 'bits-ui';
  import MenuAction from '../entities/MenuAction.svelte';
  import { ENTRY_MENU as J } from '../journal/copy';
  import Icon from '../shell/Icon.svelte';
  import type { LinkedCard } from './linked';

  let { id, name, linked, onadjust, onopening }: { id: string; name: string; linked: LinkedCard; onadjust: () => void; onopening: () => void } = $props();

  const uid = $derived(`cm-${id}`);
  const taken = $derived(linked.opening !== null);
  const noFeed = $derived(linked.feedStart === null);
  const unavailable = $derived(taken || noFeed);
  /** A dialog takes the focus; the menu must not take it back to its trigger as it closes. */
  let chose = false;
  const item = 'flex cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13px] outline-none data-highlighted:bg-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-50';
  function pick(go: () => void, off = false) {
    if (off) return;
    chose = true;
    go();
  }
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger
    id="{uid}-btn"
    aria-label="Actions for {name}"
    title="Actions"
    class="hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring inline-flex size-7 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none max-md:size-11"
  >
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
      class="bg-popover text-popover-foreground border-popover-border z-40 w-[288px] max-w-[calc(100vw-1.5rem)] rounded-md border p-1.5 text-left shadow-lg"
    >
      <DropdownMenu.Item closeOnSelect={!noFeed} onSelect={() => pick(onadjust, noFeed)} class={item}>
        {#snippet child({ props })}<MenuAction item={props} unavailable={noFeed} reasonId="{uid}-adjust-why"><Icon name="scale" class="text-muted-foreground size-4 shrink-0" />{J.adjust}</MenuAction>{/snippet}
      </DropdownMenu.Item>
      {#if noFeed}
        <p id="{uid}-adjust-why" class="text-muted-foreground m-0 px-2 pt-0.5 pb-1.5 text-xs">{J.adjustNoImports}</p>
      {/if}
      <DropdownMenu.Item closeOnSelect={!unavailable} onSelect={() => pick(onopening, unavailable)} class={item}>
        {#snippet child({ props })}<MenuAction item={props} {unavailable} reasonId="{uid}-opening-why"><Icon name="flag" class="text-muted-foreground size-4 shrink-0" />{J.setOpening}</MenuAction>{/snippet}
      </DropdownMenu.Item>
      {#if unavailable}
        <p id="{uid}-opening-why" class="text-muted-foreground m-0 px-2 pt-0.5 pb-1.5 text-xs">{linked.opening ? J.openingTaken(linked.opening.journalNumber) : J.openingNoImports}</p>
      {/if}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>
