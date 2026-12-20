<script lang="ts" module>
  /** `contra`: the account's stored side and class, for its badge after the name (POLY-215); null on a plain account; required, so no builder can drop it. */
  export type PickerItem = { id: string; number: string; name: string; path?: string; tag?: string | null; note?: string; contra: { side: 'debit' | 'credit'; cls: 'asset' | 'liability' | 'equity' | 'income' | 'expense' } | null; /** A place a search shows but never chooses: dimmed, with this reason as its third line (Move, POLY-212). */ why?: string; /** Drawn where the path goes when the list gives none ("The group itself"). */ own?: string } & Pick<Groupable, 'group' | 'depth' | 'trail'>;
  import type { Groupable } from './picker';
</script>

<script lang="ts">
  // The one searchable category combobox (spec "The category picker"): a search field over a listbox; each option shows the check when chosen,
  // the number, the name, its group path and its tax treatment. Arrow keys move, Enter chooses, Esc closes. Plain text only: bank-supplied text never reaches here.
  import type { Snippet } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import ContraBadge from './ContraBadge.svelte';
  import { fitInBox } from './fit-in-box';
  import { ACCT_COPY, PICKER_COPY, tagName } from './copy';
  import { isMatch, leadFirst, marked, matchSpans, searchAccounts } from './view';
  import { entries, flatPath, isBalanceGroup, isGrouped, startOpen, type Entry } from './picker';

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
    why,
    badge,
    current = null,
    leadId = null,
    trigger,
    triggerClass,
    popClass,
    dimmed = [],
    startGroup = null,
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
    /** Why some accounts are not listed: a closed one-line disclosure under the list that opens to this text. */
    why?: string;
    /** Drawn after the name on the button and in the tag column of each option. */
    badge?: Snippet<[PickerItem]>;
    /** The chosen account when it is not among `items` (an account that no longer takes entries still shows on its line). */
    current?: PickerItem | null;
    /** Drawn inside the button instead of the chosen item (Posted's Category cell, POLY-219 D1): the cell is then a plain button that opens the list, as drawn; `triggerClass` replaces the button's own look. */
    trigger?: Snippet;
    triggerClass?: string;
    /** Replaces the list's width and placement classes. */
    popClass?: string;
    /** Places a search lists after its matches, dimmed and `aria-disabled`, each with its `why` (Move's left-out places). */
    dimmed?: readonly PickerItem[];
    /** The group the list opens on when nothing is chosen yet (Move: the account's own class or group). */
    startGroup?: string | null;
  } = $props();

  let open = $state(false);
  let query = $state('');
  let active = $state(0);
  let button = $state<HTMLButtonElement | null>(null);
  let search = $state<HTMLInputElement | null>(null);

  const chosen = $derived(items.find((i) => i.id === value) ?? (current && current.id === value ? current : null));
  // Grouped (ruling §5) when every item carries its group: headers with nothing typed, one flat list with paths when typing.
  const grouped = $derived(isGrouped(items));
  let open_ = $state<Set<string>>(new Set());
  let showBalance = $state(false);
  const lines = $derived<Entry<PickerItem>[]>(
    grouped
      ? (() => {
          const all = entries(items, { query, open: open_, showBalance });
          if (!query.trim() || !leadId) return all;
          const opts = all.filter((e): e is Extract<Entry<PickerItem>, { kind: 'opt' }> => e.kind === 'opt');
          const order = leadFirst(opts.map((e) => e.item), leadId);
          return order.map((it) => opts.find((e) => e.item.id === it.id)!);
        })()
      : leadFirst(searchAccounts(items, query), leadId).map((item) => ({ kind: 'opt', key: item.id, item, depth: 0, path: item.path ?? '' })),
  );
  // A search lists the left-out places that match after the places it offers, in the order given (the account itself first).
  const dimLines = $derived<Entry<PickerItem>[]>(query.trim() && dimmed.length > 0 ? dimmed.filter((i) => isMatch(i, query)).map((item) => ({ kind: 'opt', key: `x${item.id}`, item, depth: 0, path: grouped ? flatPath(item) : (item.path ?? '') })) : []);
  const allLines = $derived([...lines, ...dimLines]);
  const options = $derived(allLines.filter((e) => e.kind === 'opt').length);
  // The clear option, when there is one, is entry 0 of the keyboard order.
  const count = $derived(allLines.length + (clearLabel ? 1 : 0));

  function show() {
    if (disabled) return;
    open = true;
    query = '';
    active = 0;
    ({ open: open_, showBalance } = startOpen(items, value));
    if (value === null && startGroup !== null) {
      open_ = new Set([startGroup]);
      showBalance = isBalanceGroup({ number: startGroup, name: '' });
    }
    // Grouped, the chosen account is the active line (its group is open), so the highlight starts where the value is.
    if (grouped) {
      const at = entries(items, { query: '', open: open_, showBalance }).findIndex((e) => e.kind === 'opt' && e.item.id === value);
      if (at >= 0) active = at + (clearLabel ? 1 : 0);
    }
    queueMicrotask(() => {
      search?.focus();
      // Its value's row shows when the list opens (DESIGN 0.54.4).
      const list = document.getElementById(`${id}-list`);
      const at = document.getElementById(`${id}-opt-${active}`);
      if (value !== null && list && at) list.scrollTop += at.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 2;
    });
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
      const e = allLines[clear ? i - 1 : i];
      if (!e) return;
      // A left-out place is there to say why; it chooses nothing and the list stays open.
      if (e.kind === 'opt' && e.item.why) return;
      // A header opens or closes its group and the balance-sheet line shows its groups; neither chooses.
      if (e.kind === 'grp') return toggleGroup(e.group.number);
      if (e.kind === 'sect') return void (showBalance = true);
      onchoose(e.item.id);
    }
    close();
  }
  function toggleGroup(n: string) {
    const next = new Set(open_);
    if (next.has(n)) next.delete(n);
    else next.add(n);
    open_ = next;
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') (e.preventDefault(), (active = Math.min(active + 1, count - 1)));
    else if (e.key === 'ArrowUp') (e.preventDefault(), (active = Math.max(active - 1, 0)));
    else if (e.key === 'Enter') (e.preventDefault(), choose(active));
    else if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), close());
  }
  // A list that scrolls says so at its edges (DESIGN "The picker, grouped"): a shadow at the foot while rows lie below, and under the
  // sticky header while rows lie above. `head` is that header's height, so the top shadow starts under it.
  let list = $state<HTMLUListElement | null>(null);
  let below = $state(false);
  let above = $state(false);
  let head = $state(0);
  const measure = () => {
    below = list !== null && list.scrollTop + list.clientHeight < list.scrollHeight - 1;
    above = list !== null && list.scrollTop > 0;
    head = list?.querySelector<HTMLElement>('li.sticky')?.offsetHeight ?? 0;
  };
  $effect(() => {
    void allLines.length;
    if (open && list) measure();
  });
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
    <div class="border-border bg-card {inline ? '' : 'absolute z-30'} {popClass ?? 'mt-1 w-full max-w-[calc(100vw-3rem)] md:min-w-[22rem]'} flex flex-col rounded-md border shadow-lg" role="presentation" use:fitInBox={!inline}>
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
        class="border-border w-full shrink-0 border-b bg-transparent px-3 py-2 text-sm focus-visible:outline-none"
      />
      <div class="combo-list relative flex min-h-0 flex-col" class:combo-list--more-below={below} class:combo-list--more-above={above} style:--head="{head}px" data-testid="combo-list">
      <ul bind:this={list} onscroll={measure} id="{id}-list" role="listbox" aria-label={listLabel} class="{grouped ? 'max-h-80' : 'max-h-64'} min-h-0 overflow-y-auto py-1">
        {#if clearLabel}
          <li role="option" id="{id}-opt-0" aria-selected={value === null} class:bg-accent={active === 0}>
            <button type="button" tabindex="-1" class={row} onclick={() => choose(0)} onmousemove={() => (active = 0)}>{clearLabel}</button>
          </li>
        {/if}
        {#each allLines as line, n (line.key)}
          {@const idx = clearLabel ? n + 1 : n}
          {#if line.kind === 'sect'}
            <li role="presentation" id="{id}-opt-{idx}" class="text-muted-foreground px-3 pt-2 pb-1 text-xs font-medium {active === idx ? 'bg-accent' : ''}">{PICKER_COPY.balanceLine(line.count)}<button type="button" tabindex="-1" class="text-foreground underline underline-offset-2" onclick={() => choose(idx)} onmousemove={() => (active = idx)}>{PICKER_COPY.balanceShow}</button></li>
          {:else if line.kind === 'grp'}
            <!-- The top level over the expense groups (DESIGN "The picker, grouped"): a caption, not a control and not a line of the keyboard order. -->
            {#if line.cap}<li role="presentation" class="text-muted-foreground px-3 pt-2.5 pb-0.5 text-[11px] font-semibold tracking-[.04em] uppercase" data-testid="combo-cap">{line.cap}</li>{/if}
            <li role="presentation" class="bg-card sticky top-0 z-[1]">
              <button type="button" tabindex="-1" id="{id}-opt-{idx}" aria-expanded={line.open} class="{row} items-start! font-semibold {active === idx ? 'bg-accent' : ''}" onclick={() => choose(idx)} onmousemove={() => (active = idx)}>
                <Icon name={line.open ? 'chevronDown' : 'chevronRight'} class="text-muted-foreground mt-0.5 size-4 shrink-0" />
                <span class="w-24 shrink-0 text-left font-mono">{line.group.number}</span>{' '}<span class="min-w-0 flex-1">{line.group.name}</span>
                <span class="text-muted-foreground shrink-0 text-xs font-normal">{line.count}</span>
              </button>
            </li>
          {:else}
          {@const it = line.item}
          {@const parts = marked(it.name, query.trim() ? matchSpans(it, query) : null)}
          <li role="option" id="{id}-opt-{idx}" aria-selected={it.id === value} aria-disabled={it.why ? 'true' : undefined} class:bg-accent={active === idx && !it.why}>
            <button type="button" tabindex="-1" class="{row} {it.why ? 'text-muted-foreground cursor-default' : ''}" onclick={() => choose(idx)} onmousemove={() => (active = idx)}>
              <span class="w-4 shrink-0">{#if it.id === value}<Icon name="check" class="size-4" />{/if}</span>
              <span class="text-muted-foreground min-w-24 shrink-0 text-left font-mono whitespace-nowrap">{it.number}</span>{' '}<span class="min-w-0 flex-1" style:padding-left={line.depth > 0 ? `${line.depth}rem` : undefined}>
                <span class="block {it.why ? 'text-muted-foreground' : ''}">{#each parts as p, i (i)}{#if p.hit}<mark class="text-foreground rounded-sm bg-[color-mix(in_srgb,var(--warning)_30%,transparent)]">{p.text}</mark>{:else}{p.text}{/if}{/each}{#if it.contra}{' '}<ContraBadge side={it.contra.side} cls={it.contra.cls} />{/if}</span>
                {#if line.path || it.own}<span class="text-muted-foreground block text-xs">{line.path || it.own}</span>{/if}
                {#if it.why}<span class="text-muted-foreground mt-0.5 block text-xs leading-snug whitespace-normal">{it.why}</span>{/if}
                <!-- On a phone the tax badge sits in the name column, under the path (DESIGN § Chart templates, "The picker, grouped"). -->
                {#if it.tag}<span class="text-muted-foreground block text-xs md:hidden">{tagName(it.tag)}</span>{/if}
                {#if it.note}<span class="text-muted-foreground block text-xs italic">{it.note}</span>{/if}
              </span>
              {#if it.tag}<span class="text-muted-foreground shrink-0 text-xs max-md:hidden">{tagName(it.tag)}</span>{/if}
              {#if badge}<span class="shrink-0">{@render badge(it)}</span>{/if}
            </button>
          </li>
          {/if}
        {/each}
        {#if options === 0 && (query.trim() || !grouped)}<li class="text-muted-foreground px-3 py-2 text-sm">{#if empty}{@render empty(query)}{:else if grouped}{PICKER_COPY.none(query.trim())}{:else}{ACCT_COPY.noMatch(query)}{/if}</li>{/if}
      </ul>
      </div>
      <!-- Why accounts are missing is one closed line, so it never takes the list's room (DESIGN "The picker, grouped"). -->
      {#if why}<details class="picker-why border-border max-h-40 shrink-0 overflow-y-auto border-t px-3 py-2 text-xs" data-testid="picker-why"><summary class="text-muted-foreground flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden">{PICKER_COPY.why}<Icon name="chevronDown" class="why-chevron size-3" /></summary><p class="text-muted-foreground m-0 mt-1">{why}</p></details>{/if}
      {#if foot}<p class="text-muted-foreground border-border m-0 shrink-0 border-t px-3 py-2 text-xs">{foot}</p>{/if}
    </div>
  {/if}
</div>

<style>
  /* The scroll shadows (DESIGN "The picker, grouped"): inset, in --foreground at 30% (60% dark); the top one sits under the sticky header. */
  .combo-list {
    --shade-at: 30%;
  }
  :global(.dark) .combo-list {
    --shade-at: 60%;
  }
  .combo-list::before,
  .combo-list::after {
    content: '';
    position: absolute;
    inset-inline: 0;
    pointer-events: none;
    opacity: 0;
  }
  .combo-list::before {
    top: var(--head, 0px);
    bottom: 0;
    z-index: 2;
    box-shadow: inset 0 14px 12px -10px color-mix(in srgb, var(--foreground) var(--shade-at), transparent);
  }
  .combo-list::after {
    top: 0;
    bottom: 0;
    z-index: 2;
    box-shadow: inset 0 -14px 12px -10px color-mix(in srgb, var(--foreground) var(--shade-at), transparent);
  }
  .combo-list--more-above::before,
  .combo-list--more-below::after {
    opacity: 1;
  }
  details[open] :global(.why-chevron) {
    transform: rotate(180deg);
  }
</style>
