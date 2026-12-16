<script lang="ts">
  // Header search (DESIGN § Search, styled-screens/search.html; POLY-225 ruling §4, §5). One dialog over any signed-in page, opened from the
  // sidebar's Search row, ⌘K / Ctrl K and the phone's search button (the layout owns `open` and the opener). The field is a combobox over a
  // listbox; the active row is aria-activedescendant, so focus stays in the field.
  // SC4: the query lives in this component's memory and the POST body only: never a URL, history state, storage, snapshot or the title. The
  // input has no name and sits in no form. SC5: 200ms after the last keystroke, and each new query aborts the one before; an aborted request
  // never shows the error.
  import { Dialog } from 'bits-ui';
  import { afterNavigate, goto } from '$app/navigation';
  import { tick, untrack } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import {
    accountHref,
    accountSub,
    capLine,
    categoryText,
    dateText,
    entityName,
    failureOf,
    GROUP_HEAD,
    journalHref,
    journalId,
    journalQuery,
    labelled,
    marked,
    noMatch,
    noTokens,
    postedAmount,
    postedHref,
    postedTitle,
    scopeLine,
    sendable,
    showLabel,
    signed,
    tokens,
    tone,
    unpostedHref,
    type AccountHit,
    type JournalHit,
    type PostedHit,
    type SearchAnswer,
    type SearchGroup,
    type UnpostedHit,
  } from './view';

  // `seats`: the shell's entity list, so the foot says what will be searched before the first answer names it (DESIGN § Search).
  let { open = $bindable(false), opener = null, seats = [] }: { open: boolean; opener?: HTMLElement | null; seats?: readonly { id: string; name: string }[] } = $props();

  let input = $state<HTMLInputElement | null>(null);
  let text = $state('');
  /** The request to send: written by the debounce timer, the Show row and Try again; each write sends once. */
  let ask = $state<{ q: string; group: SearchGroup | null } | null>(null);
  /** The last whole answer, the query it answers, and a group shown up to 50. */
  let answer = $state<SearchAnswer | null>(null);
  let answered = $state('');
  let more = $state<{ group: SearchGroup; rows: (AccountHit | PostedHit | UnpostedHit)[]; total: number } | null>(null);
  let pending = $state(false);
  let slow = $state(false);
  let failed = $state(false);
  let active = $state(0);
  /** A row was opened: the page changes, so focus goes to the new page's title, not back to the opener. */
  let followed = false;
  let controller: AbortController | null = null;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let skeleton: ReturnType<typeof setTimeout> | undefined;

  const uid = $props.id();
  const listId = `${uid}-list`;
  const optId = (i: number) => `${uid}-opt-${i}`;

  // The query is kept until the page changes (DESIGN § Search).
  afterNavigate((n) => {
    if (n.from && n.to && n.from.url.pathname + n.from.url.search === n.to.url.pathname + n.to.url.search) return;
    reset();
    text = '';
  });

  function reset() {
    clearTimeout(debounce);
    clearTimeout(skeleton);
    controller?.abort();
    controller = null;
    answer = null;
    answered = '';
    more = null;
    pending = false;
    slow = false;
    failed = false;
    active = 0;
  }

  function oninput() {
    clearTimeout(debounce);
    if (!sendable(text)) {
      reset();
      return;
    }
    const q = text;
    debounce = setTimeout(() => (ask = { q, group: null }), 200);
  }

  $effect(() => {
    const a = ask;
    if (a) untrack(() => void send(a.q, a.group));
  });

  async function send(q: string, group: SearchGroup | null) {
    controller?.abort();
    const c = new AbortController();
    controller = c;
    pending = true;
    failed = false;
    clearTimeout(skeleton);
    skeleton = setTimeout(() => (slow = true), 300);
    try {
      const r = await fetch('/api/v1/me/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(group ? { q, group } : { q }),
        signal: c.signal,
        cache: 'no-store',
      });
      if (!r.ok) throw new Error(String(r.status));
      const body = (await r.json()) as SearchAnswer;
      if (controller !== c) return;
      if (group) {
        const rows = body[group];
        more = { group, rows, total: body.totals[group] };
      } else {
        answer = body;
        answered = q;
        more = null;
        active = 0;
      }
    } catch (e) {
      if (controller !== c || failureOf(e) === null) return;
      failed = true;
    } finally {
      if (controller === c) {
        controller = null;
        pending = false;
        clearTimeout(skeleton);
        slow = false;
      }
    }
  }

  function retry() {
    if (sendable(text)) ask = { q: text, group: null };
    input?.focus();
  }

  type Item = { kind: 'account' | 'posted' | 'unposted' | 'journal'; href: string; entityId: string } | { kind: 'more'; group: SearchGroup };
  type Section = { group: SearchGroup | 'journal'; head: string; total: number; rows: { item: Item; i: number; hit: AccountHit | PostedHit | UnpostedHit | JournalHit }[]; show: SearchGroup | null; cap: string | null };

  const view = $derived.by(() => {
    const items: Item[] = [];
    const sections: Section[] = [];
    if (!answer) return { items, sections };
    if (answer.journalEntry.length) {
      const sec: Section = { group: 'journal', head: 'Journal entry', total: answer.journalEntry.length, rows: [], show: null, cap: null };
      for (const j of answer.journalEntry) {
        const item: Item = { kind: 'journal', href: journalHref(j), entityId: j.entityId };
        sec.rows.push({ item, i: items.length, hit: j });
        items.push(item);
      }
      sections.push(sec);
      return { items, sections };
    }
    for (const group of ['accounts', 'posted', 'unposted'] as const) {
      const expanded = more?.group === group ? more : null;
      const rows = (expanded ? expanded.rows : answer[group]) as (AccountHit | PostedHit | UnpostedHit)[];
      if (rows.length === 0) continue;
      const total = expanded ? expanded.total : answer.totals[group];
      const sec: Section = { group, head: GROUP_HEAD[group], total, rows: [], show: null, cap: null };
      for (const hit of rows) {
        const item: Item =
          group === 'accounts'
            ? { kind: 'account', href: accountHref(hit as AccountHit), entityId: hit.entityId }
            : group === 'posted'
              ? { kind: 'posted', href: postedHref(hit as PostedHit), entityId: hit.entityId }
              : { kind: 'unposted', href: unpostedHref(hit as UnpostedHit), entityId: hit.entityId };
        sec.rows.push({ item, i: items.length, hit });
        items.push(item);
      }
      if (expanded) sec.cap = capLine(group, rows.length, total);
      else if (total > rows.length) {
        sec.show = group;
        items.push({ kind: 'more', group });
      }
      sections.push(sec);
    }
    return { items, sections };
  });

  const toks = $derived(tokens(answered));
  const jnum = $derived(journalQuery(answered));
  const showSkeleton = $derived(pending && slow && !answer);
  const phase = $derived(
    !sendable(text) ? 'open' : failed ? 'error' : showSkeleton ? 'loading' : answer ? (noTokens(answer) ? 'open' : noMatch(answer) ? 'no-match' : 'results') : 'waiting',
  );
  const searched = $derived(answer && answer.entities.length ? labelled(answer.entities, seats) : seats);
  const scope = $derived(scopeLine(searched));

  function moreIndex(group: SearchGroup): number {
    return view.items.findIndex((it) => it.kind === 'more' && it.group === group);
  }

  function choose(i: number) {
    const item = view.items[i];
    if (!item) return;
    if (item.kind === 'more') {
      active = i;
      ask = { q: answered, group: item.group };
      return;
    }
    void follow(item.href);
  }

  async function follow(href: string) {
    followed = true;
    open = false;
    await goto(href);
    await tick();
    document.getElementById('page-title')?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    const n = view.items.length;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      active = Math.min(active + 1, n - 1);
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      active = Math.max(active - 1, 0);
    } else if (e.key === 'Enter' && n && phase === 'results') {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Escape') {
      // Escape in a search field would also clear it; the query stays (DESIGN § Search).
      e.preventDefault();
      open = false;
    }
  }

  // Keep the active row in view as the arrows move it.
  $effect(() => {
    const id = optId(active);
    if (!open || phase !== 'results') return;
    untrack(() => document.getElementById(id)?.scrollIntoView({ block: 'nearest' }));
  });

  // A closed dialog has nothing in flight; the debounce and the request stop with it.
  $effect(() => {
    if (!open)
      untrack(() => {
        clearTimeout(debounce);
        if (controller) {
          controller.abort();
          controller = null;
          pending = false;
          slow = false;
        }
      });
  });

  function onOpenChange(o: boolean) {
    open = o;
  }
</script>

{#snippet marks(value: string, list: readonly string[])}{#each marked(value, list) as piece, k (k)}{#if piece.mark}<mark>{piece.text}</mark>{:else}{piece.text}{/if}{/each}{/snippet}

{#snippet entity(id: string)}
  {@const name = entityName(searched, id)}
  {#if name}<span class="srch-entity"><span class="srch-entity-av" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span><span class="sr-only">in </span><span class="srch-entity-name">{name}</span></span>{/if}
{/snippet}

{#snippet row(item: Item, i: number, hit: AccountHit | PostedHit | UnpostedHit | JournalHit)}
  {#if item.kind !== 'more'}
    <a
      class="srch-row"
      class:is-active={i === active}
      role="option"
      id={optId(i)}
      href={item.href}
      tabindex="-1"
      aria-selected={i === active}
      data-testid="search-row"
      data-kind={item.kind}
      data-entity={item.entityId}
      data-sveltekit-preload-data="off"
      onclick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        void follow(item.href);
      }}
    >
      {#if item.kind === 'account'}
        {@const a = hit as AccountHit}
        {@const sub = accountSub(a)}
        <span class="srch-icon"><Icon name={a.custodial ? 'custodial' : 'ledger'} class="size-4" /></span>
        <span class="srch-main">
          <span class="srch-title">{@render marks(a.name, toks)}{#if a.inactive}<span class="srch-badge">Inactive</span>{/if}</span>
          <span class="srch-sub"
            ><span class="mono">{@render marks(a.number, toks)}</span> ·
            {#if sub.kind === 'custodial'}{sub.type}{#if sub.last4}{' '}<span title="Account number ending {sub.last4}">··{sub.last4}</span>{/if}{#if sub.institution}{' '}· {sub.institution}{/if}{:else}{sub.path}{/if}</span
          >
        </span>
        <span class="srch-side">{@render entity(a.entityId)}</span>
      {:else if item.kind === 'unposted'}
        {@const u = hit as UnpostedHit}
        <span class="srch-icon srch-icon--pending"><Icon name="inbox" class="size-4" /></span>
        <span class="srch-main">
          <span class="srch-title">{@render marks(u.payee ?? 'No payee', toks)}</span>
          <span class="srch-sub">For review{#if u.bankCategory}{' '}· bank’s category {u.bankCategory}{/if}</span>
          <span class="srch-meta">{dateText(u.postedDate)} · no Journal ID yet{#if u.bankAccount}{' '}· {u.bankAccount}{/if}</span>
        </span>
        <span class="srch-side"><span class="srch-amount {tone(u.amount)}">{signed(u.amount)}</span>{@render entity(u.entityId)}</span>
      {:else}
        {@const p = hit as PostedHit}
        <span class="srch-icon"><Icon name="transactions" class="size-4" /></span>
        <span class="srch-main">
          <span class="srch-title">{@render marks(postedTitle(p), toks)}</span>
          <span class="srch-sub"
            >{categoryText(p.categories)}{#if p.memoMatch}{' '}· <span class="srch-memo">“{@render marks(p.memoMatch, toks)}”</span>{:else if p.kind === 'hand'}{' '}· entry by hand{/if}</span
          >
          <span class="srch-meta"
            >{dateText(p.postedDate)} · <span class="mono">{#if item.kind === 'journal' && jnum}<mark>{journalId(p.journalNumber)}</mark>{:else}{journalId(p.journalNumber)}{/if}</span
            >{#if p.bankAccount}{' '}· {p.bankAccount}{/if}</span
          >
        </span>
        {@const amt = postedAmount(p)}
        <span class="srch-side"><span class="srch-amount {amt.tone}">{amt.text}</span>{@render entity(p.entityId)}</span>
      {/if}
    </a>
  {/if}
{/snippet}

{#snippet skeletonRow()}
  <div class="srch-row srch-skel" aria-hidden="true">
    <span class="sk sk-icon"></span>
    <span class="srch-main"><span class="sk sk-line w-[46%]"></span><span class="sk sk-line sk-sm w-[72%]"></span></span>
    <span class="srch-side"><span class="sk sk-line sk-sm w-[88px]"></span></span>
  </div>
{/snippet}

<Dialog.Root {open} {onOpenChange}>
  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-40 bg-black/40 dark:bg-black/60" data-testid="search-scrim" />
    <Dialog.Content
      aria-label="Search"
      aria-describedby={undefined}
      data-testid="search-dialog"
      escapeKeydownBehavior="ignore"
      class="search-dialog {phase === 'error' ? 'is-error' : ''}"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        followed = false;
        input?.focus();
        input?.select();
      }}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        if (!followed && opener?.isConnected) opener.focus();
      }}
      onkeydown={(e: KeyboardEvent) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault();
          open = false;
        }
      }}
    >
      <Dialog.Title class="sr-only">Search</Dialog.Title>
      <div class="search-field">
        <Icon name="search" class="size-5 shrink-0 text-muted-foreground" />
        <input
          bind:this={input}
          bind:value={text}
          {oninput}
          {onkeydown}
          class="search-input"
          type="search"
          placeholder="Search accounts and transactions"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          spellcheck="false"
          maxlength="100"
          enterkeyhint="search"
          role="combobox"
          aria-label="Search"
          aria-expanded={phase === 'results'}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={phase === 'results' && view.items.length ? optId(active) : undefined}
          aria-busy={pending ? 'true' : undefined}
          data-testid="search-input"
        />
        <kbd class="kbd search-esc" aria-hidden="true">Esc</kbd>
        <button type="button" class="search-cancel" data-testid="search-cancel" onclick={() => (open = false)}>Cancel</button>
      </div>
      <div class="search-body" id={listId} role="listbox" aria-label="Results" aria-busy={pending ? 'true' : undefined} data-testid="search-listbox">
        {#if phase === 'waiting'}
          <!-- Asked, not answered yet: nothing until 300ms, then the skeleton. -->
        {:else if phase === 'open'}
          <div class="search-msg" data-testid="search-empty">
            <p class="search-msg-title">Find an account or a transaction</p>
            <p>Type an account’s name or number, or a payee, description, memo or Journal ID. Transactions waiting for review are found too.</p>
          </div>
        {:else if phase === 'loading'}
          <div class="srch-group" data-testid="search-loading">
            <div class="srch-group-head"><span class="sk sk-line sk-sm w-[72px]"></span></div>
            {@render skeletonRow()}{@render skeletonRow()}{@render skeletonRow()}
          </div>
        {:else if phase === 'error'}
          <div class="search-msg" data-testid="search-error">
            <Icon name="circle-alert" class="size-6" />
            <p class="search-msg-title">Search didn’t finish</p>
            <p>The connection dropped or the server didn’t answer. Your search is still in the box.</p>
            <button type="button" class="search-retry" data-testid="search-retry" onclick={retry}>Try again</button>
          </div>
          <span class="sr-only" role="alert">Search didn’t finish.</span>
        {:else if phase === 'no-match'}
          <div class="search-msg" data-testid="search-no-match">
            <Icon name="search" class="size-6" />
            <p class="search-msg-title">Nothing matches “{answered.trim()}”</p>
            <p>Search looks at account names and numbers, and at the payee, description and memo of every transaction, posted or waiting for review.</p>
          </div>
          <span class="sr-only" role="status">No results.</span>
        {:else}
          {#each view.sections as sec (sec.group)}
            <div class="srch-group" role="group" aria-labelledby="{uid}-g-{sec.group}" data-testid="search-group-{sec.group}">
              <div class="srch-group-head" id="{uid}-g-{sec.group}">{sec.head} <span class="srch-count">{sec.total}</span></div>
              {#each sec.rows as r (r.i)}{@render row(r.item, r.i, r.hit)}{/each}
              {#if sec.show}
                {@const mi = moreIndex(sec.show)}
                <button
                  type="button"
                  class="srch-more"
                  class:is-active={mi === active}
                  role="option"
                  id={optId(mi)}
                  tabindex="-1"
                  aria-selected={mi === active}
                  data-testid="search-show-{sec.show}"
                  onclick={() => choose(mi)}>{showLabel(sec.show, sec.total)}</button
                >
              {/if}
              {#if sec.cap}<p class="srch-cap" data-testid="search-cap">{sec.cap}</p>{/if}
            </div>
          {/each}
        {/if}
        {#if pending}<span class="sr-only" role="status">Searching…</span>{/if}
      </div>
      <div class="search-foot">
        <span class="search-scope" data-testid="search-scope">{scope}</span>
        <span class="search-keys" aria-hidden="true"><kbd class="kbd">↑</kbd><kbd class="kbd">↓</kbd> move <kbd class="kbd">Enter</kbd> open <kbd class="kbd">Esc</kbd> close</span>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  /* Ported from docs/DESIGN/screen.css § Search, tokens only. */
  :global(.search-dialog) {
    position: fixed;
    top: 12vh;
    left: 50%;
    z-index: 50;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    width: min(640px, calc(100vw - 48px));
    max-height: 76vh;
    background: var(--popover);
    color: var(--popover-foreground);
    border: 1px solid var(--popover-border);
    border-radius: var(--radius-lg);
    box-shadow: 0 16px 48px color-mix(in srgb, var(--foreground) 22%, transparent);
    overflow: hidden;
    outline: none;
  }
  .kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 20px;
    height: 20px;
    padding: 0 5px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--muted);
    color: var(--muted-foreground);
    font: 500 11px/1 var(--font-sans);
    white-space: nowrap;
  }
  .search-field {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 14px;
    border-bottom: 1px solid var(--border);
  }
  .search-input {
    flex: 1;
    min-width: 0;
    height: 52px;
    border: 0;
    outline: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 16px;
  }
  .search-input::placeholder { color: var(--muted-foreground); }
  .search-input::-webkit-search-cancel-button { display: none; }
  .search-cancel {
    display: none;
    align-items: center;
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--foreground);
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
  }
  .search-cancel:hover { background: var(--accent); }
  .search-body { flex: 1; min-height: 0; overflow-y: auto; padding: 6px 8px 8px; }
  .search-foot {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 14px;
    border-top: 1px solid var(--border);
    font-size: 12px;
    color: var(--muted-foreground);
  }
  /* The only place that names what was searched: it wraps, never cut (DESIGN § Search, Its entity). */
  .search-scope { min-width: 0; overflow-wrap: anywhere; }
  .search-keys { display: inline-flex; align-items: center; gap: 4px; flex: none; }
  .search-keys .kbd:not(:first-child) { margin-left: 6px; }
  .search-keys .kbd + .kbd:nth-child(2) { margin-left: 2px; }
  .srch-group + .srch-group { margin-top: 6px; }
  .srch-group-head {
    position: sticky;
    top: -6px;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 8px 4px;
    background: var(--popover);
    font-size: 12px;
    font-weight: 600;
    color: var(--muted-foreground);
  }
  .srch-count { font-weight: 400; font-variant-numeric: tabular-nums; }
  .srch-row {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr) auto;
    align-items: center;
    gap: 10px;
    padding: 8px;
    border-radius: var(--radius-md);
    color: inherit;
    text-decoration: none;
    outline: none;
  }
  .srch-row.is-active, a.srch-row:hover { background: var(--accent); color: var(--accent-foreground); }
  .srch-icon {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-md);
    background: var(--secondary);
    color: var(--secondary-foreground);
  }
  .srch-icon--pending { background: transparent; box-shadow: inset 0 0 0 1px var(--border); color: var(--muted-foreground); }
  .srch-main { display: flex; flex-direction: column; min-width: 0; }
  .srch-title { font-size: 14px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .srch-badge {
    display: inline-block;
    margin-left: 6px;
    padding: 0 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 11px;
    font-weight: 500;
    color: var(--muted-foreground);
    vertical-align: 1px;
  }
  .srch-sub, .srch-meta { font-size: 12px; color: var(--muted-foreground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .srch-row.is-active .srch-sub, .srch-row.is-active .srch-meta, a.srch-row:hover .srch-sub, a.srch-row:hover .srch-meta { color: inherit; opacity: 0.78; }
  .mono { font-family: var(--font-mono); }
  .srch-memo { font-style: italic; }
  .srch-side { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; min-width: 0; }
  .srch-amount { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: 13px; white-space: nowrap; }
  .srch-amount.positive { color: var(--positive); }
  .srch-entity { display: inline-flex; align-items: center; gap: 5px; max-width: 150px; font-size: 12px; color: var(--muted-foreground); }
  .srch-row.is-active .srch-entity, a.srch-row:hover .srch-entity { color: inherit; }
  .srch-entity-av {
    display: grid;
    place-items: center;
    flex: none;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--secondary);
    color: var(--secondary-foreground);
    font-size: 9px;
    font-weight: 600;
  }
  .srch-entity-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  :global(.search-dialog) mark { background: color-mix(in srgb, var(--warning) 24%, transparent); color: inherit; font-weight: 600; border-radius: 2px; }
  .srch-more {
    display: block;
    width: 100%;
    margin-top: 2px;
    padding: 8px 8px 8px 46px;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--foreground);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
  }
  .srch-more:hover, .srch-more.is-active { background: var(--accent); color: var(--accent-foreground); }
  .srch-cap { margin: 6px 8px 2px 46px; font-size: 12px; color: var(--muted-foreground); }
  .srch-skel { cursor: default; }
  .sk { display: block; border-radius: var(--radius-sm); background: var(--muted); animation: sk-pulse 1.4s ease-in-out infinite; }
  .sk-icon { width: 28px; height: 28px; border-radius: var(--radius-md); }
  .sk-line { height: 12px; margin: 3px 0; }
  .sk-sm { height: 10px; }
  @keyframes sk-pulse { 50% { opacity: 0.55; } }
  @media (prefers-reduced-motion: reduce) { .sk { animation: none; } }
  .search-msg {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 28px 24px 24px;
    text-align: center;
    font-size: 13px;
    color: var(--muted-foreground);
  }
  .search-msg p { margin: 0; max-width: 44ch; }
  .search-msg .search-msg-title { font-size: 14px; font-weight: 600; color: var(--foreground); }
  :global(.search-dialog.is-error) .search-msg > :global(svg) { color: var(--destructive); }
  .search-retry {
    margin-top: 10px;
    height: 32px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--background);
    color: var(--foreground);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
  }
  .search-retry:hover { background: var(--accent); }
  .search-retry:focus-visible, .search-cancel:focus-visible, .srch-more:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
  :global(.dark .search-dialog) { box-shadow: 0 16px 48px color-mix(in srgb, var(--background) 60%, transparent); }

  @media (max-width: 760px) {
    :global(.search-dialog) {
      top: 0;
      left: 0;
      transform: none;
      width: 100vw;
      height: 100dvh;
      max-height: none;
      border: 0;
      border-radius: 0;
      box-shadow: none;
    }
    .search-field { padding: calc(env(safe-area-inset-top, 0px) + 4px) 8px 4px 14px; }
    .search-esc, .search-keys { display: none; }
    .search-cancel { display: inline-flex; }
    .srch-row { grid-template-areas: 'i m a' 'i e e'; row-gap: 2px; align-items: start; }
    .srch-icon { grid-area: i; }
    .srch-main { grid-area: m; }
    .srch-side { display: contents; }
    .srch-amount { grid-area: a; padding-top: 1px; }
    .srch-entity { grid-area: e; max-width: none; }
    .srch-skel .srch-side { display: none; }
  }
</style>
