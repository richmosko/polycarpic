<script lang="ts" module>
  /** `contra`: the account's stored side and class, for its badge after the name (POLY-215); null on a plain account; required, so no builder can drop it. */
  export type PickerItem = { id: string; number: string; name: string; path?: string; tag?: string | null; note?: string; contra: { side: 'debit' | 'credit'; cls: 'asset' | 'liability' | 'equity' | 'income' | 'expense' } | null };
</script>

<script lang="ts">
  // The one searchable category combobox (spec "The category picker"): a search field over a listbox; each option shows the check when chosen,
  // the number, the name, its group path and its tax treatment. Arrow keys move, Enter chooses, Esc closes. Plain text only: bank-supplied text never reaches here.
  import type { Snippet } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import ContraBadge from './ContraBadge.svelte';
  import { place } from '../shell/place';
  import { ACCT_COPY, PICKER_COPY, tagName } from './copy';
  import { leadFirst, searchAccounts } from './view';

  let {
    items,
    value,
    onchoose,
    label,
    listLabel = label,
    placeholder = PICKER_COPY.placeholder,
    searchHint = PICKER_COPY.search,
    clearLabel,
    inline = false,
    disabled = false,
    invalid = false,
    describedby,
    id,
    empty,
    foot,
    badge,
    current = null,
    leadId = null,
    trigger,
    triggerClass,
    flip = false,
    popClass,
  }: {
    items: readonly PickerItem[];
    /** An account listed first among the matches, ahead of the number order (Adjust balance: 3200 Reconciliation adjustments). */
    leadId?: string | null;
    value: string | null;
    onchoose: (id: string | null) => void;
    label: string;
    /** The listbox's own name when it differs from the button's ("Search accounts"). */
    listLabel?: string;
    placeholder?: string;
    /** The search box's placeholder. */
    searchHint?: string;
    /** When given, the list opens with this option, which chooses nothing ("Not mapped: suggest nothing"). */
    clearLabel?: string;
    /** The list opens in the flow instead of floating, for a picker inside a scrolling dialog body that would clip it. */
    inline?: boolean;
    disabled?: boolean;
    invalid?: boolean;
    describedby?: string;
    id: string;
    /** What a search with no match says, when it has more to say than "nothing matches" (it gets the query). */
    empty?: Snippet<[string]>;
    /** A line under the list. */
    foot?: string;
    /** Drawn after the name on the button and in the tag column of each option. */
    badge?: Snippet<[PickerItem]>;
    /** The chosen account when it is not among `items` (an account that no longer takes entries still shows on its line). */
    current?: PickerItem | null;
    /** Drawn inside the button instead of the chosen item (Posted's Category cell, POLY-219 D1): the cell is then a plain button that opens the list, as drawn; `triggerClass` replaces the button's own look. */
    trigger?: Snippet;
    triggerClass?: string;
    /** Open above the button when there is no room below (DESIGN § Correcting an imported entry, Placement). */
    flip?: boolean;
    /** Replaces the list's width and placement classes. */
    popClass?: string;
  } = $props();

  let open = $state(false);
  let query = $state('');
  let active = $state(0);
  let button = $state<HTMLButtonElement | null>(null);
  let search = $state<HTMLInputElement | null>(null);

  const chosen = $derived(items.find((i) => i.id === value) ?? (current && current.id === value ? current : null));
  const shown = $derived(leadFirst(searchAccounts(items, query), leadId));
  // The clear option, when there is one, is entry 0 of the keyboard order.
  const count = $derived(shown.length + (clearLabel ? 1 : 0));

  function show() {
    if (disabled) return;
    open = true;
    query = '';
    active = 0;
    queueMicrotask(() => search?.focus());
  }
  // An outside click closes the list (DESIGN § Correcting an imported entry, Dismissing): nothing is chosen, focus stays where it went.
  let root = $state<HTMLElement | null>(null);
  $effect(() => {
    if (!open || inline) return;
    const away = (e: PointerEvent) => {
      if (root && !root.contains(e.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  });
  function close(refocus = true) {
    open = false;
    if (refocus) button?.focus();
  }
  function choose(i: number) {
    const clear = clearLabel !== undefined;
    if (clear && i === 0) onchoose(null);
    else {
      const it = shown[clear ? i - 1 : i];
      if (!it) return;
      onchoose(it.id);
    }
    close();
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') (e.preventDefault(), (active = Math.min(active + 1, count - 1)));
    else if (e.key === 'ArrowUp') (e.preventDefault(), (active = Math.max(active - 1, 0)));
    else if (e.key === 'Enter') (e.preventDefault(), choose(active));
    else if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), close());
  }
  const row = 'flex w-full items-baseline gap-2 px-3 py-2 text-left text-sm max-md:flex-wrap';
</script>

<div class="relative" bind:this={root}>
  <button
    bind:this={button}
    {id}
    type="button"
    {disabled}
    role={trigger ? undefined : 'combobox'}
    aria-haspopup="listbox"
    aria-controls="{id}-list"
    aria-expanded={open}
    aria-label={label}
    data-invalid={invalid ? 'true' : undefined}
    aria-invalid={invalid ? 'true' : undefined}
    aria-describedby={describedby}
    onclick={() => (open ? close(false) : show())}
    class={triggerClass ??
      'border-input bg-card focus-visible:ring-ring flex w-full items-center justify-between gap-2 data-[invalid=true]:border-destructive rounded-md border px-3 py-2 text-left text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50'}
  >
    {#if trigger}
      {@render trigger()}
    {:else if chosen}
      <span class="flex min-w-0 flex-1 items-center gap-1.5"><span class="min-w-0 truncate"><span class="text-muted-foreground font-mono">{chosen.number}</span> {chosen.name}</span></span>
    {:else}
      <span class="text-muted-foreground">{placeholder}</span>
    {/if}
    {#if !trigger}<Icon name="chevronDown" class="text-muted-foreground size-4 shrink-0" />{/if}
  </button>
  {#if open}
    <div class="border-border bg-card {inline ? '' : 'absolute z-30'} {popClass ?? 'mt-1 w-full max-w-[calc(100vw-3rem)] md:min-w-[22rem]'} rounded-md border shadow-lg" role="presentation" use:place={{ gap: 4, enabled: flip && !inline }}>
      <input
        bind:this={search}
        bind:value={query}
        oninput={() => (active = 0)}
        onkeydown={key}
        type="search"
        autocomplete="off"
        aria-label={PICKER_COPY.search}
        placeholder={searchHint}
        aria-controls="{id}-list"
        aria-activedescendant="{id}-opt-{active}"
        class="border-border w-full border-b bg-transparent px-3 py-2 text-sm focus-visible:outline-none"
      />
      <ul id="{id}-list" role="listbox" aria-label={listLabel} class="max-h-64 overflow-y-auto py-1">
        {#if clearLabel}
          <li role="option" id="{id}-opt-0" aria-selected={value === null} class:bg-accent={active === 0}>
            <button type="button" tabindex="-1" class={row} onclick={() => choose(0)} onmousemove={() => (active = 0)}>{clearLabel}</button>
          </li>
        {/if}
        {#each shown as it, n (it.id)}
          {@const idx = clearLabel ? n + 1 : n}
          <li role="option" id="{id}-opt-{idx}" aria-selected={it.id === value} class:bg-accent={active === idx}>
            <button type="button" tabindex="-1" class={row} onclick={() => choose(idx)} onmousemove={() => (active = idx)}>
              <span class="w-4 shrink-0">{#if it.id === value}<Icon name="check" class="size-4" />{/if}</span>
              <span class="text-muted-foreground w-24 shrink-0 text-left font-mono">{it.number}</span>
              <span class="min-w-0 flex-1">
                <span class="block">{it.name}{#if it.contra}{' '}<ContraBadge side={it.contra.side} cls={it.contra.cls} />{/if}</span>
                {#if it.path}<span class="text-muted-foreground block text-xs">{it.path}</span>{/if}
                {#if it.note}<span class="text-muted-foreground block text-xs italic">{it.note}</span>{/if}
              </span>
              {#if it.tag}<span class="text-muted-foreground shrink-0 text-xs max-md:basis-full max-md:pl-6">{tagName(it.tag)}</span>{/if}
              {#if badge}<span class="shrink-0">{@render badge(it)}</span>{/if}
            </button>
          </li>
        {/each}
        {#if shown.length === 0}<li class="text-muted-foreground px-3 py-2 text-sm">{#if empty}{@render empty(query)}{:else}{ACCT_COPY.noMatch(query)}{/if}</li>{/if}
      </ul>
      {#if foot}<p class="text-muted-foreground border-border m-0 border-t px-3 py-2 text-xs">{foot}</p>{/if}
    </div>
  {/if}
</div>
