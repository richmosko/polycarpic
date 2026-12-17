<script lang="ts">
  // The actions menu of an account the manager may change (chart-of-accounts.html #menu, #menu-used, #menu-balance, #menu-parent, #menu-inactive).
  // An action the account can't take stays listed and reachable by keyboard, aria-disabled, with its reason under it (the page picks the words from the rows under it).
  import { DropdownMenu } from 'bits-ui';
  import MenuAction from '../entities/MenuAction.svelte';
  import Icon from '../shell/Icon.svelte';
  import { MENU_COPY as M } from './copy-manage';
  import { ENTRY_MENU as J } from '../journal/copy';
  import type { CategoryAccount, CategoryList } from './types';
  import { menuReasons } from './view';
  import type { MoveTargets } from '@poly/ledger/chart';
  import { MOVE_COPY as MV } from './copy-move';
  import { menuBlock } from './move';

  let {
    list,
    account,
    onadd,
    onentry,
    onopening,
    onadjust,
    onedit,
    oninactive,
    onactive,
    onremove,
    onmove,
    targets,
  }: {
    list: CategoryList;
    account: CategoryAccount;
    onadd: () => void;
    /** New journal entry on this account. */
    onentry: () => void;
    /** Set opening balance. */
    onopening: () => void;
    /** Adjust balance, on a linked account's cash or liability line (POLY-216). */
    onadjust: () => void;
    /** Edit account: the name and the contra switch (POLY-215). */
    onedit: () => void;
    oninactive: () => void;
    onactive: () => void;
    onremove: () => void;
    /** Move (POLY-212), on a row whose `canMove` is true. */
    onmove: () => void;
    /** Where it could go; read when the menu opens, never for every row of the chart. */
    targets: () => MoveTargets;
  } = $props();

  const reasons = $derived(menuReasons(list, account));
  const label = $derived(`${account.number} ${account.name}`);
  const uid = $derived(`am-${account.id}`);
  const offActive = $derived(!account.canReactivate);
  const offInactive = $derived(reasons.inactive !== null);
  const offRemove = $derived(reasons.remove !== null);
  const canAdd = $derived(!account.inactive && account.add !== null);
  // A number as long as the chart allows takes no account under it: Add stays listed, disabled, with its reason (POLY-212 §7, #menu-add-deep).
  const addDeep = $derived(!account.inactive && account.add === null && account.number.length > 16);
  // Read only when the menu's content renders, that is when it opens.
  const move = $derived(account.canMove ? menuBlock(list.accounts, account, targets()) : null);
  // An account that takes hand entries leads with New journal entry on it and, when it is an asset or a liability, Set opening balance (POLY-211).
  const canEnter = $derived(account.canEnter === true && !account.inactive);
  const linked = $derived(account.canAdjust === true);
  const canOpenAny = $derived((canEnter && (account.class === 'asset' || account.class === 'liability')) || linked);
  const openTaken = $derived(account.canOpen !== true);
  const manage = $derived(account.canRename);
  /** A dialog takes the focus; the menu must not take it back to its trigger as it closes. */
  let chose = false;

  const item = 'flex cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13px] outline-none data-highlighted:bg-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-50';
  const why = 'text-muted-foreground m-0 px-2 pt-0.5 pb-1.5 text-xs';
  function pick(go: () => void, unavailable = false) {
    if (unavailable) return;
    chose = true;
    go();
  }
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger id="{uid}-btn" aria-label={M.trigger(label)} title={M.tooltip} class="hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring inline-flex size-7 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none">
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
      class="bg-popover text-popover-foreground border-popover-border z-40 max-h-[var(--bits-dropdown-menu-content-available-height)] w-[288px] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-md border p-1.5 text-left shadow-lg"
    >
      {#if linked}
        <DropdownMenu.Item onSelect={() => pick(onadjust)} class={item}>
          {#snippet child({ props })}<MenuAction item={props} unavailable={false} reasonId=""><Icon name="scale" class="text-muted-foreground size-4 shrink-0" />{J.adjust}</MenuAction>{/snippet}
        </DropdownMenu.Item>
      {/if}
      {#if canEnter}
        <DropdownMenu.Item onSelect={() => pick(onentry)} class={item}>
          {#snippet child({ props })}<MenuAction item={props} unavailable={false} reasonId=""><Icon name="notebook-pen" class="text-muted-foreground size-4 shrink-0" />{J.entryOnAccount}</MenuAction>{/snippet}
        </DropdownMenu.Item>
      {/if}
      {#if canOpenAny}
        <DropdownMenu.Item closeOnSelect={!openTaken} onSelect={() => pick(onopening, openTaken)} class={item}>
          {#snippet child({ props })}<MenuAction item={props} unavailable={openTaken} reasonId="{uid}-opening-why"><Icon name="flag" class="text-muted-foreground size-4 shrink-0" />{J.setOpening}</MenuAction>{/snippet}
        </DropdownMenu.Item>
        {#if openTaken}<p id="{uid}-opening-why" class={why}>{account.opening ? J.openingTaken(account.opening.journalNumber) : ''}</p>{/if}
      {/if}
      {#if (canEnter || linked) && manage}<DropdownMenu.Separator class="bg-border my-1 h-px" />{/if}
      {#if manage}
      {#if canAdd}
        <DropdownMenu.Item onSelect={() => pick(onadd)} class={item}>
          {#snippet child({ props })}<MenuAction item={props} unavailable={false} reasonId=""><Icon name="plus" class="text-muted-foreground size-4 shrink-0" />{M.addUnder}</MenuAction>{/snippet}
        </DropdownMenu.Item>
      {:else if addDeep}
        <DropdownMenu.Item closeOnSelect={false} onSelect={() => pick(onadd, true)} class={item}>
          {#snippet child({ props })}<MenuAction item={props} unavailable={true} reasonId="{uid}-add-why"><Icon name="plus" class="text-muted-foreground size-4 shrink-0" />{M.addUnder}</MenuAction>{/snippet}
        </DropdownMenu.Item>
        <p id="{uid}-add-why" class={why}>{MV.addDeep}</p>
      {/if}
      <DropdownMenu.Item onSelect={() => pick(onedit)} class={item}>
        {#snippet child({ props })}<MenuAction item={props} unavailable={false} reasonId=""><Icon name="pencil" class="text-muted-foreground size-4 shrink-0" />{M.edit}</MenuAction>{/snippet}
      </DropdownMenu.Item>
      {#if account.canMove}
        <DropdownMenu.Item closeOnSelect={move === null} onSelect={() => pick(onmove, move !== null)} class={item}>
          {#snippet child({ props })}<MenuAction item={props} unavailable={move !== null} reasonId="{uid}-move-why"><Icon name="corner-down-right" class="text-muted-foreground size-4 shrink-0" />{MV.item}</MenuAction>{/snippet}
        </DropdownMenu.Item>
        {#if move}<p id="{uid}-move-why" class={why}>{move.text}</p>{/if}
      {/if}
      <DropdownMenu.Separator class="bg-border my-1 h-px" />
      {#if account.inactive}
        <DropdownMenu.Item closeOnSelect={!offActive} onSelect={() => pick(onactive, offActive)} class={item}>
          {#snippet child({ props })}<MenuAction item={props} unavailable={offActive} reasonId="{uid}-active-why"><Icon name="archive-restore" class="text-muted-foreground size-4 shrink-0" />{M.makeActive}</MenuAction>{/snippet}
        </DropdownMenu.Item>
        {#if reasons.active}<p id="{uid}-active-why" class={why}>{M[reasons.active]}</p>{/if}
      {:else}
        <DropdownMenu.Item closeOnSelect={!offInactive} onSelect={() => pick(oninactive, offInactive)} class={item}>
          {#snippet child({ props })}<MenuAction item={props} unavailable={offInactive} reasonId="{uid}-inactive-why"><Icon name="archive" class="text-muted-foreground size-4 shrink-0" />{M.makeInactive}</MenuAction>{/snippet}
        </DropdownMenu.Item>
        {#if reasons.inactive}<p id="{uid}-inactive-why" class={why}>{M[reasons.inactive]}</p>{/if}
      {/if}
        <DropdownMenu.Item closeOnSelect={!offRemove} onSelect={() => pick(onremove, offRemove)} class="{item} text-destructive">
          {#snippet child({ props })}<MenuAction item={props} unavailable={offRemove} reasonId="{uid}-remove-why"><Icon name="trash" class="size-4 shrink-0" />{M.remove}</MenuAction>{/snippet}
        </DropdownMenu.Item>
        {#if reasons.remove}<p id="{uid}-remove-why" class={why}>{M[reasons.remove]}</p>{/if}
      {/if}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>
