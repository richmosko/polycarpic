<script lang="ts">
  // The actions menu of a custodial card by its feed state (DESIGN § Custodial accounts and their feeds): New journal entry, Adjust balance (only with a feed, past or present),
  // Set opening balance (listed aria-disabled with its reason once one exists) and, on an open feed, Move feed start.
  import { DropdownMenu } from 'bits-ui';
  import MenuAction from '../entities/MenuAction.svelte';
  import { ENTRY_MENU as J } from '../journal/copy';
  import Icon from '../shell/Icon.svelte';
  import { feedState, menuNotes } from './feed';
  import type { LinkedCard } from './linked';

  let { id, name, linked, onadjust, onopening, onentry, onmove }: { id: string; name: string; linked: LinkedCard; onadjust: () => void; onopening: () => void; onentry: () => void; onmove: () => void } = $props();

  const uid = $derived(`cm-${id}`);
  const state = $derived(feedState(linked.feed));
  const notes = $derived(menuNotes(linked.feed));
  const taken = $derived(linked.opening !== null);
  // No Adjust balance without a feed, past or present: there is no bank balance to reconcile against.
  const noAdjust = $derived(state === 'new' || state === 'unfed');
  const canMove = $derived(state === 'fed' && linked.feed.canMove);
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
      <DropdownMenu.Item onSelect={() => pick(onentry)} class={item}>
        <Icon name="notebook-pen" class="text-muted-foreground size-4 shrink-0" />{J.entryOnAccount}
      </DropdownMenu.Item>
      {#if notes.entry}<p class="text-muted-foreground m-0 px-2 pt-0.5 pb-1.5 text-xs">{notes.entry}</p>{/if}
      {#if !noAdjust}
        <DropdownMenu.Item onSelect={() => pick(onadjust)} class={item}>
          <Icon name="scale" class="text-muted-foreground size-4 shrink-0" />{J.adjust}
        </DropdownMenu.Item>
        {#if notes.adjust}<p class="text-muted-foreground m-0 px-2 pt-0.5 pb-1.5 text-xs">{notes.adjust}</p>{/if}
      {/if}
      <DropdownMenu.Item closeOnSelect={!taken} onSelect={() => pick(onopening, taken)} class={item}>
        {#snippet child({ props })}<MenuAction item={props} unavailable={taken} reasonId="{uid}-opening-why"><Icon name="flag" class="text-muted-foreground size-4 shrink-0" />{J.setOpening}</MenuAction>{/snippet}
      </DropdownMenu.Item>
      {#if linked.opening}
        <p id="{uid}-opening-why" class="text-muted-foreground m-0 px-2 pt-0.5 pb-1.5 text-xs">{J.openingTaken(linked.opening.journalNumber)}</p>
      {/if}
      {#if canMove}
        <DropdownMenu.Separator class="bg-border -mx-1.5 my-1.5 h-px" />
        <DropdownMenu.Item onSelect={() => pick(onmove)} class={item}>
          <Icon name="calendar-range" class="text-muted-foreground size-4 shrink-0" />Move feed start…
        </DropdownMenu.Item>
        {#if notes.move}<p class="text-muted-foreground m-0 px-2 pt-0.5 pb-1.5 text-xs">{notes.move}</p>{/if}
      {/if}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>
