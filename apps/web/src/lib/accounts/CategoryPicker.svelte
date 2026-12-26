<script lang="ts" module>
  /** `contra`: the account's stored side and class, for its badge after the name (POLY-215); null on a plain account; required, so no builder can drop it. */
  export type PickerItem = { id: string; number: string; name: string; path?: string; tag?: string | null; note?: string; contra: { side: 'debit' | 'credit'; cls: 'asset' | 'liability' | 'equity' | 'income' | 'expense' } | null; /** A place a search shows but never chooses: dimmed, with this reason as its third line (Move, POLY-212). */ why?: string; /** Drawn where the path goes when the list gives none ("The group itself"). */ own?: string; /** The stored parent (POLY-262 K3): the tree is built from ids. Null only for a row with no parent among the rows. */ parentId: string | null } & Pick<Groupable, 'group' | 'depth' | 'trail'>;
  import type { Groupable } from './picker';
</script>

<script lang="ts">
  // The one searchable account picker (POLY-262; DESIGN § Chart templates, "The picker, a tree"): a search field over a tree. With nothing typed the
  // accounts sit under their parents, every level drawn and opened the same way; with text typed, one flat list of the matches with their paths.
  // Names only: a number shows only on a match found by its number. Focus stays in the search field and `aria-activedescendant` moves.
  // Plain text only: bank-supplied text never reaches here.
  import './picker.css';
  import type { Snippet } from 'svelte';
  import { tick } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import ContraBadge from './ContraBadge.svelte';
  import { fitInBox } from './fit-in-box';
  import { ACCT_COPY, PICKER_COPY, tagName } from './copy';
  import { isMatch, leadFirst, marked, matchSpans, searchAccounts } from './view';
  import { flatPath, isGrouped, scrollCues, isShort, numberMark, PICKER_STEP, pickerTree, searchItems, showsNumber, startOpenKeys, treeArrow, visibleLines, type PickerNode, type TreeLine, type TreeRow } from './picker';

  let {
    items,
    parents = [],
    value,
    onchoose,
    label,
    listLabel = label,
    placeholder = PICKER_COPY.placeholder,
    searchHint = PICKER_COPY.search,
    clearLabel,
    inline = false,
    inRow = false,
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
    /** The rows above the offered accounts that the picker does not offer (K3): drawn as parents that open and close, never chosen. */
    parents?: readonly TreeRow[];
    /** An account listed first among the matches, ahead of the number order (Adjust balance: 3200 Reconciliation adjustments). */
    leadId?: string | null;
    value: string | null;
    onchoose: (id: string | null) => void;
    label: string;
    /** The tree's own name when it differs from the button's ("Search accounts"). */
    listLabel?: string;
    placeholder?: string;
    /** The search box's placeholder. */
    searchHint?: string;
    /** When given, the list opens with this row, which chooses nothing ("Not mapped: suggest nothing"). */
    clearLabel?: string;
    /** The list opens in the flow instead of floating, for a picker inside a scrolling dialog body that would clip it. */
    inline?: boolean;
    /** In a lines grid (K12): on a desktop the grid row, not the field, is the list's positioning box; the caller places it through `popClass`. */
    inRow?: boolean;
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
    /** Drawn after the name in each row of a flat list. */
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
  let button = $state<HTMLButtonElement | null>(null);
  let search = $state<HTMLInputElement | null>(null);
  let list = $state<HTMLUListElement | null>(null);

  const chosen = $derived(items.find((i) => i.id === value) ?? (current && current.id === value ? current : null));
  const typed = $derived(query.trim() !== '');
  const grouped = $derived(isGrouped(items));
  // A tree with nothing typed, unless the list is short (8 or fewer: one flat list with paths) or built without groups.
  const asTree = $derived(grouped && !typed && !isShort(items));
  const tree = $derived<PickerNode<PickerItem>[]>(grouped ? pickerTree(items as readonly (PickerItem & TreeRow)[], parents) : []);
  let openKeys = $state<Set<string>>(new Set());
  const lines = $derived<TreeLine<PickerItem>[]>(asTree ? visibleLines(tree, openKeys) : []);
  const lineOf = $derived(new Map(lines.map((l) => [l.key, l])));

  type Hit = { key: string; item: PickerItem; path: string; dim: boolean };
  const pathOf = (it: PickerItem) => (grouped ? flatPath(it) : (it.path ?? ''));
  const hits = $derived<Hit[]>(
    asTree
      ? []
      : [
          ...leadFirst(grouped ? (typed ? searchItems(items, query) : searchAccounts(items, '')) : searchAccounts(items, query), typed ? leadId : null).map((item) => ({ key: item.id, item, path: pathOf(item), dim: false })),
          ...(typed ? dimmed.filter((i) => isMatch(i, query)).map((item) => ({ key: `x${item.id}`, item, path: pathOf(item), dim: true })) : []),
        ],
  );
  const offeredHits = $derived(hits.filter((h) => !h.dim).length);
  /** The keyboard order: the clear row, then the rows drawn. */
  const order = $derived<string[]>([...(clearLabel !== undefined ? ['clear'] : []), ...(asTree ? lines.map((l) => l.key) : hits.map((h) => h.key))]);
  let active = $state<string>('');
  let kbd = $state(false);
  const rowId = (key: string) => `${id}-node-${key}`;
  // The search field names a row that is drawn, never a missing one (K6).
  const activeId = $derived(order.includes(active) ? rowId(active) : undefined);

  function keyOfValue(): string | null {
    if (value === null) return clearLabel !== undefined ? 'clear' : null;
    if (asTree) return lines.find((l) => l.node.item?.id === value)?.key ?? null;
    return hits.some((h) => h.key === value) ? value : null;
  }

  async function show() {
    if (disabled) return;
    open = true;
    query = '';
    kbd = false;
    openKeys = startOpenKeys(tree, value, startGroup);
    active = keyOfValue() ?? order[0] ?? '';
    await tick();
    search?.focus();
    reveal();
  }
  /**
   * The chosen row shows when the list opens (DESIGN "Open at first"): its parent right under the held rows with the chosen row below it; when the
   * chosen row would then fall below the list's foot, it is centred in the room under the held rows.
   */
  function reveal() {
    if (!list || value === null) return;
    const row = document.getElementById(rowId(active));
    if (!row) return;
    const held = (el: Element) => {
      let h = 0;
      for (let b = el.parentElement?.closest('.pk-block'); b && list!.contains(b); b = b.parentElement?.closest('.pk-block')) h += (b.querySelector(':scope > ul > li.is-stuck') as HTMLElement | null)?.offsetHeight ?? 0;
      return h;
    };
    const line = lineOf.get(active);
    let up: TreeLine<PickerItem> | undefined;
    if (line) for (let i = lines.indexOf(line) - 1; i >= 0 && !up; i--) if (lines[i]!.level === line.level - 1) up = lines[i];
    const upRow = up ? document.getElementById(rowId(up.key)) : null;
    // A held parent is already on screen: then the chosen row itself goes right under the held rows.
    const target = upRow && !upRow.classList.contains('is-stuck') ? upRow : row;
    const box = list.getBoundingClientRect();
    let delta = target.getBoundingClientRect().top - (box.top + held(target));
    const r = row.getBoundingClientRect();
    if (r.bottom - delta > box.top + list.clientHeight) {
      const h = held(row);
      delta = r.top - (box.top + h + (list.clientHeight - h - r.height) / 2);
    }
    list.scrollTop += delta;
    measure();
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
  function toggle(key: string) {
    const next = new Set(openKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    openKeys = next;
  }
  /** Enter or a press on a row: a row that can be chosen is chosen; a parent that cannot opens or closes; a dimmed place does nothing. */
  function act(key: string) {
    if (key === 'clear') return (onchoose(null), close());
    const line = lineOf.get(key);
    if (asTree && line) {
      if (line.node.item) return (onchoose(line.node.item.id), close());
      if (line.parent) toggle(key);
      return;
    }
    const hit = hits.find((h) => h.key === key);
    if (!hit || hit.dim || hit.item.why) return;
    onchoose(hit.item.id);
    close();
  }
  async function move(to: string) {
    active = to;
    kbd = true;
    await tick();
    document.getElementById(rowId(to))?.scrollIntoView?.({ block: 'nearest' });
  }
  function key(e: KeyboardEvent) {
    const at = order.indexOf(active);
    if (e.key === 'ArrowDown') (e.preventDefault(), void move(order[Math.min(at + 1, order.length - 1)] ?? active));
    else if (e.key === 'ArrowUp') (e.preventDefault(), void move(order[Math.max(at - 1, 0)] ?? active));
    else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && asTree && query === '') {
      e.preventDefault();
      const next = treeArrow(lines, openKeys, active, e.key === 'ArrowRight' ? 'right' : 'left');
      openKeys = next.open;
      void move(next.active);
    } else if (e.key === 'Enter') (e.preventDefault(), kbd = true, act(active));
    else if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), close());
  }
  // The text typed starts the keyboard on the first match; clearing it brings back the tree as it was (K5).
  function typedNow() {
    kbd = false;
    active = order.find((k) => k !== 'clear') ?? order[0] ?? '';
  }

  // A list that scrolls says so at its edges (DESIGN "The picker, a tree"): a shadow at the foot while rows lie below, and at the top while rows lie above.
  let below = $state(false);
  let above = $state(false);
  const measure = () => {
    if (!list) return void ((below = false), (above = false));
    ({ below, above } = scrollCues(list.scrollTop, list.clientHeight, list.scrollHeight));
  };
  // The list's height changes as it opens, as parents open and close and as text is typed: fit it in its box again, as when it opened, then
  // read the cues from the fitted list (the fit caps its height, so a cue read before it is wrong until the first scroll).
  let pop = $state<HTMLElement | null>(null);
  $effect(() => {
    void order.length;
    void openKeys;
    void hits.length;
    if (!open || !pop) return;
    void tick().then(() => {
      pop?.dispatchEvent(new Event('toggle'));
      measure();
    });
  });
  // Any later change of the list's size (the viewport, a disclosure in the foot) reads the cues again.
  $effect(() => {
    if (!open || !list || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => ro.disconnect();
  });
  const keysHint = 'Type to search by name or number. Arrow keys move through the list; Right opens a group, Left closes it; Enter chooses an account.';
</script>

{#snippet branch(nodes: readonly PickerNode<PickerItem>[])}
  {#each nodes as node (node.key)}
    {@const line = lineOf.get(node.key)}
    {#if line}
      {#if line.open && !line.choosable}
        <li role="none" class="pk-block"><ul role="none">{@render treeRow(line, true)}{@render branch(node.children)}{@render emptyRow(node.key)}</ul></li>
      {:else}
        {@render treeRow(line, false)}
        {#if line.open}{@render branch(node.children)}{@render emptyRow(node.key)}{/if}
      {/if}
    {/if}
  {/each}
{/snippet}

{#snippet emptyRow(key: string)}
  {@const e = lineOf.get(`${key}:empty`)}
  {#if e}
    <!-- An open top level with nothing to choose (lead ruling 2026-12-20): one muted line, never chosen. -->
    <!-- svelte-ignore a11y_role_has_required_aria_props -->
    <li role="treeitem" id={rowId(e.key)} aria-level={e.level + 1} aria-disabled="true">
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="pk-row pk-empty-row" class:is-kbd={kbd && active === e.key} onmousemove={() => ((active = e.key), (kbd = false))}>
        <span class="pk-ind" style:--lvl={e.level}></span><span class="pk-spacer" aria-hidden="true"></span><span class="pk-name">{PICKER_COPY.emptyTop}</span>
      </div>
    </li>
  {/if}
{/snippet}

{#snippet treeRow(line: TreeLine<PickerItem>, stuck: boolean)}
  {@const n = line.node}
  {@const isChosen = n.item !== null && n.item.id === value}
  <li
    role="treeitem"
    id={rowId(line.key)}
    aria-level={line.level + 1}
    aria-expanded={line.parent ? line.open : undefined}
    aria-selected={line.choosable ? isChosen : undefined}
    aria-label={n.name + (line.parent && !line.open ? `, ${n.count} ${n.count === 1 ? 'account' : 'accounts'}` : '')}
    class:is-stuck={stuck}
    style:--lvl={stuck ? line.level : undefined}
  >
    <!-- The keyboard is the search field's (aria-activedescendant); a press on a row is the pointer's. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="pk-row" class:is-head={!line.choosable} class:is-active={active === line.key} class:is-kbd={kbd && active === line.key} class:is-chosen={isChosen} title={n.name} onclick={() => act(line.key)} onmousemove={() => ((active = line.key), (kbd = false))}>
      <span class="pk-ind" style:--lvl={line.level}></span>
      {#if line.parent && line.choosable}
        <button type="button" class="pk-chev" tabindex="-1" aria-label="{line.open ? 'Close' : 'Open'} {n.name}" onclick={(e) => (e.stopPropagation(), toggle(line.key))}><Icon name={line.open ? 'chevronDown' : 'chevronRight'} class="size-4" /></button>
      {:else if line.parent}
        <span class="pk-chev" aria-hidden="true"><Icon name={line.open ? 'chevronDown' : 'chevronRight'} class="size-4" /></span>
      {:else}
        <span class="pk-spacer" aria-hidden="true"></span>
      {/if}
      <span class="pk-name truncate" data-testid="pk-name" title={n.name}>{n.name}</span>
      {#if line.parent && !line.open}<span class="pk-count" aria-hidden="true">{n.count}</span>{/if}
      {#if isChosen}<span class="pk-check" aria-hidden="true"><Icon name="check" class="size-4" /></span>{/if}
    </div>
  </li>
{/snippet}

<div class="pk-root" class:pk-in-row={inRow} bind:this={root}>
  <button
    bind:this={button}
    {id}
    type="button"
    {disabled}
    role={trigger ? undefined : 'combobox'}
    aria-haspopup="tree"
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
      <span class="block min-w-0 grow truncate" data-testid="pk-value" title={chosen.name}>{chosen.name}</span>
    {:else}
      <span class="text-muted-foreground block min-w-0 grow truncate">{placeholder}</span>
    {/if}
    {#if !trigger}<Icon name="chevronDown" class="text-muted-foreground size-4 shrink-0" />{/if}
  </button>
  {#if open}
    <div
      class="pk-pop border-border bg-card {inline ? '' : 'absolute z-30'} {popClass ?? 'mt-1 w-full max-w-[calc(100vw-3rem)] md:min-w-[22rem]'} flex flex-col rounded-md border shadow-lg"
      role="presentation"
      bind:this={pop}
      style:--step-wide="{PICKER_STEP.wide}px"
      style:--step-phone="{PICKER_STEP.phone}px"
      use:fitInBox={!inline}
    >
      <div class="border-border relative shrink-0 border-b">
        <span class="text-muted-foreground pointer-events-none absolute inset-y-0 left-3 flex items-center" data-testid="pk-search-icon" aria-hidden="true"><Icon name="search" class="size-4" /></span>
        <input
          bind:this={search}
          bind:value={query}
          oninput={typedNow}
          onkeydown={key}
          type="search"
          autocomplete="off"
          aria-label={PICKER_COPY.search}
          placeholder={searchHint}
          aria-controls="{id}-list"
          aria-describedby="{id}-keys"
          aria-activedescendant={activeId}
          class="w-full bg-transparent py-2 pr-3 pl-9 text-sm focus-visible:outline-none"
        />
      </div>
      <span class="sr-only" id="{id}-keys">{keysHint}</span>
      <div class="combo-list relative flex min-h-0 flex-col" class:combo-list--more-below={below} class:combo-list--more-above={above} data-testid="combo-list">
        <ul bind:this={list} onscroll={measure} id="{id}-list" role="tree" aria-label={listLabel} class="pk-list max-h-80 min-h-0 p-1">
          {#if clearLabel !== undefined}
            <li role="treeitem" id={rowId('clear')} aria-level={1} aria-selected={value === null}>
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div class="pk-row" class:is-active={active === 'clear'} class:is-kbd={kbd && active === 'clear'} onclick={() => act('clear')} onmousemove={() => ((active = 'clear'), (kbd = false))}>
                <span class="pk-name">{clearLabel}</span>{#if value === null}<span class="pk-check" aria-hidden="true"><Icon name="check" class="size-4" /></span>{/if}
              </div>
            </li>
          {/if}
          {#if asTree}
            {@render branch(tree)}
          {:else}
            {#each hits as h (h.key)}
              {@const it = h.item}
              {@const spans = typed ? matchSpans(it, query) : null}
              {@const parts = marked(it.name, spans)}
              {@const num = typed && showsNumber(it, query) ? numberMark(it.number, query) : 0}
              {@const second = h.path || it.own || ''}
              <li
                role="treeitem"
                id={rowId(h.key)}
                aria-level={1}
                aria-selected={h.dim ? undefined : it.id === value}
                aria-disabled={h.dim || it.why ? 'true' : undefined}
                aria-label={it.name}
                aria-describedby={second ? `${rowId(h.key)}-path` : undefined}
              >
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                <div class="pk-hit" class:is-dim={h.dim || !!it.why} class:is-active={active === h.key && !h.dim} class:is-kbd={kbd && active === h.key} title={second ? `${it.name} — ${second}` : it.name} onclick={() => act(h.key)} onmousemove={() => ((active = h.key), (kbd = false))}>
                  <span class="pk-hit-main">
                    <span>{#if num > 0}<span class="pk-hit-num" data-testid="pk-number"><mark>{it.number.slice(0, num)}</mark>{it.number.slice(num)}</span>{/if}<span data-testid="pk-name" title={it.name}>{#each parts as p, i (i)}{#if p.hit}<mark>{p.text}</mark>{:else}{p.text}{/if}{/each}</span>{#if it.contra}{' '}<ContraBadge side={it.contra.side} cls={it.contra.cls} />{/if}</span>
                    {#if second || it.tag}<span class="pk-hit-path" id="{rowId(h.key)}-path">{second}{#if it.tag}<span class="pk-hit-ptag">{second ? ' · ' : ''}{tagName(it.tag)}</span>{/if}</span>{/if}
                    {#if it.why}<span class="pk-hit-why">{it.why}</span>{/if}
                    {#if it.note}<span class="pk-hit-note">{it.note}</span>{/if}
                  </span>
                  {#if it.tag}<span class="pk-hit-tag">{tagName(it.tag)}</span>{/if}
                  {#if badge}<span class="shrink-0">{@render badge(it)}</span>{/if}
                  {#if it.id === value && !h.dim}<span class="pk-check" aria-hidden="true"><Icon name="check" class="size-4" /></span>{/if}
                </div>
              </li>
            {/each}
            {#if offeredHits === 0 && (typed || !grouped)}<li role="none" class="pk-empty">{#if empty}{@render empty(query)}{:else if grouped}{PICKER_COPY.none(query.trim())}{:else}{ACCT_COPY.noMatch(query)}{/if}</li>{/if}
          {/if}
        </ul>
      </div>
      <!-- Why accounts are missing is one closed line, so it never takes the list's room (DESIGN "The picker, a tree"). -->
      {#if why}<details class="picker-why border-border max-h-40 shrink-0 overflow-y-auto border-t px-3 py-2 text-xs" data-testid="picker-why"><summary class="text-muted-foreground flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden">{PICKER_COPY.why}<Icon name="chevronDown" class="why-chevron size-3" /></summary><p class="text-muted-foreground m-0 mt-1">{why}</p></details>{/if}
      {#if foot}<p class="text-muted-foreground border-border m-0 shrink-0 border-t px-3 py-2 text-xs">{foot}</p>{/if}
    </div>
  {/if}
</div>

<style>
  /* The scroll shadows (DESIGN "The picker, a tree"): inset, in --foreground at 30% (60% dark). */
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
    inset: 0;
    pointer-events: none;
    opacity: 0;
    z-index: 4;
  }
  .combo-list::before {
    box-shadow: inset 0 14px 12px -10px color-mix(in srgb, var(--foreground) var(--shade-at), transparent);
  }
  .combo-list::after {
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
