<script lang="ts">
  // General Ledger › Journal entries (general-ledger.html #journal …): every posted entry header in a date range, sorted and paged, read on its own
  // with its own loading, error, none and empty states. A `#je-` hash (and the `focus` the link carries) opens that entry's row.
  import { tick, untrack } from 'svelte';
  import { JOURNAL_SORTS, LEDGER_PAGE_SIZES, type JournalList, type LedgerEntry } from '@poly/ledger/chart';
  import { formatMoney } from '../format/money';
  import Icon from '../shell/Icon.svelte';
  import { withEntity } from '../shell/shell-data';
  import { journalId } from '../transactions/requests';
  import { readEntry, readJournal } from './api';
  import EntryDetail from './EntryDetail.svelte';
  import { rangeText } from './figures';
  import { anchorOf, linkLine, monthOf, parseJeHash, PRESET_LABEL, PRESETS, presetRange, rangeFault, rangeLabel, sameNumber, SORT_LABEL, type Preset } from './journal';
  import { isMutedStatus, postedByText, rowDate, statusOf } from './register';

  let { entityId }: { entityId: string } = $props();

  const today = new Date().toISOString().slice(0, 10);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  let preset = $state<Preset | null>('month');
  let range = $state(presetRange('month', today));
  let sort = $state<(typeof JOURNAL_SORTS)[number]>('date_desc');
  let pageNo = $state(1);
  let size = $state<number>(LEDGER_PAGE_SIZES[0]);
  let focus = $state<string | null>(null);
  let wanted = $state<string | null>(null);

  let list = $state.raw<JournalList | null>(null);
  let failed = $state(false);
  let loading = $state(true);
  let opened = $state<Set<string>>(new Set());
  let lit = $state<string | null>(null);
  let seq = 0;

  async function load() {
    const n = ++seq;
    loading = true;
    failed = false;
    const r = await readJournal(entityId, { from: range.from, to: range.to, sort, page: pageNo, size, focus });
    if (n !== seq) return;
    if (!r.ok && r.code === 'sign_in') return location.assign('/sign-in');
    loading = false;
    if (!r.ok) return void (failed = true);
    list = r.data;
    pageNo = r.data.page;
    focus = null;
    await showWanted();
  }

  /** Opens, lights and scrolls to the row the hash names, when it is on this page. */
  async function showWanted() {
    if (!wanted || !list) return;
    const row = list.rows.find((r) => sameNumber(r.journalNumber, wanted!));
    if (!row) return;
    opened = new Set([...opened, row.entryId]);
    lit = row.entryId;
    await tick();
    document.getElementById(anchorOf(row.journalNumber))?.scrollIntoView({ block: 'center' });
  }

  // On arrival: the `focus` id the link carries finds the entry's page; an entry dated outside this month widens the range to its month.
  async function arrive() {
    wanted = parseJeHash(location.hash);
    const f = new URL(location.href).searchParams.get('focus');
    if (f && UUID.test(f) && wanted) {
      const e = await readEntry(entityId, f);
      if (e.ok && sameNumber(e.data.journalNumber, wanted)) {
        focus = f;
        if (e.data.postingDate < range.from || e.data.postingDate > range.to) {
          preset = null;
          range = monthOf(e.data.postingDate);
        }
      }
    }
    await load();
  }
  $effect(() => {
    // Nothing read here may re-run it: the reads are kicked off untracked, and a later hash only finds its row.
    untrack(() => void arrive());
    const on = () => {
      wanted = parseJeHash(location.hash);
      void showWanted();
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  });

  function reread(reset = true) {
    if (reset) pageNo = 1;
    opened = new Set();
    lit = null;
    void load();
  }
  function toggle(id: string) {
    const next = new Set(opened);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    opened = next;
  }

  // The date range control: presets, or two days.
  let rangeOpen = $state(false);
  let fromText = $state('');
  let toText = $state('');
  let fault = $state<string | null>(null);
  let rangeBtn = $state<HTMLButtonElement | null>(null);
  function openRange() {
    rangeOpen = !rangeOpen;
    fromText = preset === 'all' ? '' : range.from;
    toText = preset === 'all' ? '' : range.to;
    fault = null;
  }
  function pick(p: Preset) {
    preset = p;
    range = presetRange(p, today);
    rangeOpen = false;
    rangeBtn?.focus();
    reread();
  }
  function apply() {
    fault = rangeFault(fromText, toText);
    if (fault) return;
    preset = null;
    range = { from: fromText, to: toText };
    rangeOpen = false;
    rangeBtn?.focus();
    reread();
  }
  const showAll = () => pick('all');
  const label = $derived(rangeLabel(preset, range));
  const pages = $derived(list ? Math.max(1, Math.ceil(list.total / list.size)) : 1);
  /** The count of every entry at any date, when the read sends it. */
  const all = $derived(list?.allTotal ?? null);
  const correctHref = (e: LedgerEntry) => `/transactions?${new URLSearchParams({ entity: entityId, entry: e.entryId })}`;
  const count = $derived(list ? (all !== null ? `${list.total.toLocaleString('en-US')} of ${all.toLocaleString('en-US')} entries` : `${list.total.toLocaleString('en-US')} ${list.total === 1 ? 'entry' : 'entries'}`) : '');
</script>

<section class="card gl" style:padding="0" aria-labelledby="je-title">
  <div class="jl-bar">
    <h2 class="jl-title" id="je-title">Journal entries</h2>
    {#if list && !loading}<span class="jl-count">{count}</span>{/if}
    <span class="ml-auto flex flex-wrap items-center gap-2 max-md:ml-0">
      <span class="gl-range-wrap">
        <button bind:this={rangeBtn} class="gl-btn" type="button" aria-haspopup="dialog" aria-expanded={rangeOpen} aria-label="Date range: {label}" onclick={openRange}><Icon name="calendar" class="size-4" />{label}<Icon name="chevronDown" class="size-4" /></button>
        {#if rangeOpen}
          <div class="gl-date-pop" role="dialog" aria-label="Choose a date range" tabindex="-1" onkeydown={(e) => e.key === 'Escape' && ((rangeOpen = false), rangeBtn?.focus())}>
            <div class="flex flex-col gap-1" role="group" aria-label="Presets">
              {#each PRESETS as p (p)}<button type="button" class="gl-btn justify-start" aria-pressed={preset === p} onclick={() => pick(p)}>{PRESET_LABEL[p]}{#if preset === p}<Icon name="check" class="ml-auto size-4" />{/if}</button>{/each}
            </div>
            <div class="flex flex-col gap-2">
              <label>From<input type="date" bind:value={fromText} min="1000-01-01" /></label>
              <label>To<input type="date" bind:value={toText} min="1000-01-01" /></label>
              <button type="button" class="gl-btn" onclick={apply}>Apply</button>
            </div>
            {#if fault}<p class="gl-range-err" role="alert">{fault}</p>{/if}
          </div>
        {/if}
      </span>
      <select class="show-n-select" aria-label="Sort entries" bind:value={sort} onchange={() => reread()}>
        {#each JOURNAL_SORTS as s (s)}<option value={s}>{SORT_LABEL[s]}</option>{/each}
      </select>
      <select class="show-n-select" aria-label="Entries per page" bind:value={size} onchange={() => reread()}>
        {#each LEDGER_PAGE_SIZES as n (n)}<option value={n}>Show {n}</option>{/each}
      </select>
    </span>
  </div>

  {#if failed}
    <div class="gl-load-error" role="alert">
      <Icon name="alert" class="size-5" />
      <span><strong>Couldn’t load these entries.</strong>{' '}The server didn’t answer. The entries are safe; only this list didn’t load.{' '}<button type="button" class="gl-btn" onclick={() => reread(false)}>Try again</button></span>
    </div>
  {:else if loading || !list}
    <div class="table-wrap" role="status" aria-busy="true" data-testid="journal-loading">
      <span class="sr-only">Loading entries</span>
      <table class="data-table jl-table" aria-hidden="true">
        <tbody>
          {#each [0, 1, 2, 3, 4] as n (n)}
            <tr class="is-skeleton">{#each [8, 22, 14, 40, 16, 14, 16] as w, i (i)}<td><div class="skeleton h-3" style:width="{w * 2}px"></div></td>{/each}</tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else if list.total === 0 && all === 0}
    <div class="gl-empty-card" data-testid="journal-empty"><strong>No entries posted yet.</strong>{' '}An entry is listed here once it posts: a bank transaction posted from <a class="underline" href={withEntity('/transactions', entityId)}>Transactions › For review</a>, or a <strong>New journal entry</strong>.</div>
  {:else if list.total === 0}
    <div class="gl-empty-card" data-testid="journal-none">
      <strong>No entries {preset === 'all' ? 'at any date' : `from ${rangeText(range).replace(' – ', ' to ')}`}.</strong>{#if all !== null}{' '}{all.toLocaleString('en-US')} {all === 1 ? 'entry is' : 'entries are'} posted on other dates.{/if}
      {#if preset !== 'all'}{' '}<button type="button" class="gl-btn" onclick={showAll}>Show all dates</button>{/if}
    </div>
  {:else}
    <div class="table-wrap">
      <table class="data-table jl-table" data-testid="journal-table">
        <thead>
          <tr>
            <th><span class="sr-only">Open</span></th>
            <th>Journal ID</th>
            <th>Date</th>
            <th>Description</th>
            <th>Actor</th>
            <th>Status</th>
            <th class="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {#each list.rows as r (r.entryId)}
            {@const id = journalId(r.journalNumber)}
            {@const st = statusOf(r.status)}
            {@const sub = linkLine(r)}
            {@const open = opened.has(r.entryId)}
            <tr class="jl-row" class:is-muted={isMutedStatus(r.status)} class:is-focus={lit === r.entryId} id={anchorOf(r.journalNumber)} data-testid="journal-row">
              <td class="je-toggle-cell"><button class="je-toggle" type="button" aria-expanded={open} aria-controls="jx-{r.entryId}" aria-label="Show the legs of {id}" onclick={() => toggle(r.entryId)}><Icon name="chevronRight" class="size-4" /></button></td>
              <td class="jl-id mono">{id}</td>
              <td class="nowrap jl-date">{rowDate(r.postingDate, today)}</td>
              <td class="jl-desc"><span class:is-struck={r.status === 'reversed'}>{r.description}</span>{#if sub}<span class="row-sub">{sub}</span>{/if}</td>
              <td class="jl-actor">{postedByText(r.postedBy)}</td>
              <td class="jl-status">{#if st.kind === 'corrected'}<span class="badge badge-corrected badge-sm"><span class="badge-dot"></span>{st.label}</span>{:else if st.kind === 'reversed'}<span class="badge badge-reversed badge-sm">{st.label}</span>{:else}<span class="badge badge-outline badge-sm">{st.label}</span>{/if}</td>
              <td class="amount jl-amt">{formatMoney(r.amount)}</td>
            </tr>
            {#if open}
              <tr class="je-expand" id="jx-{r.entryId}"><td colspan="7"><EntryDetail {entityId} entryId={r.entryId} asOf={today} withWho={false} {correctHref} /></td></tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
    {#if pages > 1}
      <nav class="gl-pager" aria-label="Pages">
        <span>Page {list.page} of {pages}</span>
        <span class="gl-pager-btns">
          <button type="button" class="gl-btn" disabled={list.page <= 1} onclick={() => ((pageNo = list!.page - 1), reread(false))}>Previous</button>
          <button type="button" class="gl-btn" disabled={list.page >= pages} onclick={() => ((pageNo = list!.page + 1), reread(false))}>Next</button>
        </span>
      </nav>
    {/if}
  {/if}
</section>
