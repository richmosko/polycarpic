<script lang="ts">
  // Move account (account-move.html #move … #refused-invalid; DESIGN spec § Moving an account). The picker lists `moveTargets`' places; a chosen place is
  // previewed, and Save sends the place and the preview's `expect`. On `preview_stale` the preview is read again and its changed rows marked; nothing saves by itself.
  // Every name is text: nothing here renders markup from the chart.
  import { tick } from 'svelte';
  import type { MoveTargets } from '@poly/ledger/chart';
  import Icon from '../shell/Icon.svelte';
  import Frame from '../connections/Frame.svelte';
  import CategoryPicker from './CategoryPicker.svelte';
  import { chartParents } from './picker';
  import { tagName } from './copy';
  import { allocationNotice, MOVE_COPY as M, previewRefusal, saveAgain, saveRefusal, type RefusalWords } from './copy-move';
  import { changedRows, chartOrder, homeOf, movesWith, placesFor, previewMove, saveMove, type MovePreview } from './move';
  import type { CategoryAccount, CategoryList } from './types';
  import './move.css';

  let {
    entity,
    list,
    account,
    targets,
    systemKeys,
    returnFocus,
    onmoved,
    onclose,
  }: {
    entity: { id: string; name: string };
    list: CategoryList;
    account: CategoryAccount;
    targets: MoveTargets;
    /** The books' own accounts by id (from the hand-entry list), for the `kept` reason's words. */
    systemKeys: ReadonlyMap<string, string | null>;
    returnFocus: () => HTMLElement | null;
    /** Saved: the toast's words, the moved account's id and its new parent's. The page reads the chart again. */
    onmoved: (text: string, id: string, parentId: string) => void;
    /** Closed; `reload` after a refusal that leaves Close only, so the chart shows what is there now. */
    onclose: (reload: boolean) => void;
  } = $props();

  // Fixed at opening: the chart as it was when the dialog opened.
  // svelte-ignore state_referenced_locally
  const acct = account;
  // svelte-ignore state_referenced_locally
  const where = entity;
  // svelte-ignore state_referenced_locally
  const rows = list.accounts;
  // svelte-ignore state_referenced_locally
  const places = placesFor(rows, acct, targets, systemKeys);
  // The chart's rows above the places offered: the tree's parents (K3), drawn and never chosen.
  const treeRows = chartParents(rows);
  const parent = rows.find((r) => r.id === acct.parentId) ?? null;
  const home = homeOf(rows, acct);
  const category = acct.group !== '';
  const moves = movesWith(rows, acct.id);
  const label = (r: { number: string; name: string } | null) => (r ? `${r.number} ${r.name}` : '');
  const treatment = tagName(acct.taxTag) ?? '';

  let parentId = $state<string | null>(null);
  let preview = $state.raw<MovePreview | null>(null);
  /** The preview's own refusal, drawn where the numbers would be. */
  let refusedHere = $state<RefusalWords | null>(null);
  let loading = $state(false);
  /** A Save refusal, at the top of the dialog. */
  let notMoved = $state<(RefusalWords & { code: string }) | null>(null);
  let changed = $state<Set<string>>(new Set());
  let busy = $state(false);
  let note = $state<HTMLElement | null>(null);
  let table = $state<HTMLElement | null>(null);
  let scrolls = $state(false);
  /** Each read answers only if it is still the latest; a place chosen again while one is out wins. */
  let seq = 0;

  const chosen = $derived(parentId ? (rows.find((r) => r.id === parentId) ?? null) : null);
  const ctx = $derived({ name: acct.name, place: label(chosen), entity: where.name, treatment, group: label(home), under: moves.count, depth: moves.levels, newNumber: preview?.rows[0]?.to ?? '' });
  const closeOnly = $derived(notMoved !== null && !saveAgain(notMoved.code));
  const canSave = $derived(preview !== null && !loading && !busy && !closeOnly);
  // The preview answers in plan order (by depth); the table reads in chart order, which is the new numbers' text order. `expect` is sent as answered.
  const shown = $derived(preview ? chartOrder(preview.rows) : []);
  const notice = $derived(preview?.nature ? allocationNotice(preview.nature, acct.name, preview.rows.length - 1) : null);
  const hint = $derived(closeOnly || canSave || busy || loading ? '' : refusedHere ? M.hintOther : M.hintChoose);

  async function read(id: string): Promise<MovePreview | null> {
    const mine = ++seq;
    loading = true;
    const r = await previewMove(where.id, acct.id, id);
    if (mine !== seq) return null;
    loading = false;
    if (r.ok) {
      preview = r.preview;
      refusedHere = null;
      return r.preview;
    }
    if (r.code === 'sign_in') location.assign('/sign-in');
    preview = null;
    refusedHere = previewRefusal(r.code, ctx);
    return null;
  }
  async function choose(id: string | null) {
    if (id === null || busy) return;
    parentId = id;
    notMoved = null;
    changed = new Set();
    preview = null;
    refusedHere = null;
    await read(id);
  }

  async function save() {
    if (!canSave || !preview || !parentId) return;
    busy = true;
    const sent = preview;
    const r = await saveMove(where.id, acct.id, parentId, sent.expect);
    busy = false;
    if (r.ok) {
      const top = r.rows[0]!;
      onmoved(M.moved(acct.name, r.rows.length - 1, sent.to.name, top.to), acct.id, sent.to.id);
      return onclose(false);
    }
    if (r.code === 'sign_in') return location.assign('/sign-in');
    if (r.code === 'preview_stale') {
      // Read the preview again and mark what changed; Move account stays offered and the manager saves again.
      const next = await read(parentId);
      changed = next ? changedRows(sent.rows, next.rows) : new Set();
      notMoved = next ? { code: r.code, ...saveRefusal(r.code, { ...ctx, newNumber: next.rows[0]!.to }) } : null;
    } else notMoved = { code: r.code, ...saveRefusal(r.code, ctx) };
    await tick();
    note?.focus();
  }

  // The list scrolls in its own box when it is taller than 264px (320px on a phone), and the count line then says so.
  $effect(() => {
    void preview;
    scrolls = table ? table.scrollHeight > table.clientHeight + 1 : false;
  });

  const btn = 'rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50 aria-disabled:opacity-50';
</script>

<Frame title="{M.title} {acct.number} {acct.name}" wide {busy} {returnFocus} onclose={() => onclose(closeOnly)}>
  {#snippet heading()}{M.title} <span class="font-mono">{acct.number}</span> {acct.name}{/snippet}
  <div class="mv flex flex-col gap-4">
    <p class="text-muted-foreground m-0 -mt-1">{M.sub(where.name)}</p>
    {#if notMoved}
      <div bind:this={note} role="alert" tabindex="-1" class="mv-refusal outline-none" data-testid="move-refusal" data-code={notMoved.code}>
        <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
        <p class="m-0"><strong>{notMoved.lead}</strong> {notMoved.text}</p>
      </div>
    {/if}
    <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      <dt class="text-muted-foreground">{M.account}</dt>
      <dd class="m-0"><span class="font-mono">{acct.number}</span> {acct.name}{#if acct.inactive}{' '}<span class="border-border text-muted-foreground ml-1 inline-flex rounded-full border px-2 py-0.5 align-middle text-xs">Inactive</span>{/if}</dd>
      <dt class="text-muted-foreground">{M.nowUnder}</dt>
      <dd class="m-0">{label(parent)}</dd>
      <dt class="text-muted-foreground">{M.movesWith}</dt>
      <dd class="m-0">{moves.text}</dd>
    </dl>

    <div class="flex flex-col gap-1">
      <label for="mv-under" class="font-medium" id="mv-under-label">{M.under}</label>
      <CategoryPicker
        id="mv-under"
        label={M.under}
        items={places.offered}
        parents={treeRows}
        dimmed={places.left}
        value={parentId}
        onchoose={choose}
        placeholder={M.placeholder}
        startGroup={home.number}
        disabled={busy || closeOnly}
        describedby="mv-under-help"
        why={category ? M.footCategory(home.number, acct.name, label(parent)) : M.footOther}
      />
      <p id="mv-under-help" class="text-muted-foreground m-0 text-xs">{M.help}</p>
      {#if category}<p class="text-muted-foreground m-0 text-[13px]">{M.staysInGroup(label(home), treatment)}</p>{/if}
      {#if acct.inactive}<p class="text-muted-foreground m-0 text-[13px]">{M.staysInactive}</p>{/if}
    </div>

    {#if notice}
      <div class="mv-alloc" data-testid="move-alloc" role="note">
        <Icon name="pie-chart" class="mt-0.5 size-4 shrink-0" />
        <p class="m-0"><strong>{notice.lead}</strong> {notice.rest}</p>
      </div>
    {/if}

    <section class="flex flex-col gap-2" aria-labelledby="mv-numbers">
      <h3 id="mv-numbers" class="m-0 text-sm font-medium">{M.numbers}</h3>
      {#if refusedHere}
        <div class="mv-refusal" role="alert" data-testid="move-refusal">
          <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
          <p class="m-0"><strong>{refusedHere.lead}</strong> {refusedHere.text}</p>
        </div>
      {:else if preview}
        <p class="text-muted-foreground m-0">{M.numbersIntro(label(preview.to), preview.rows.length > 1)}</p>
        {#if preview.rows.length > 1}<p class="m-0 text-[13px] font-medium" data-testid="move-count">{M.count(preview.rows.length, acct.name, scrolls)}</p>{/if}
        <div bind:this={table} class="mv-table" class:mv-scroll={preview.rows.length > 1} role="table" aria-label={M.numbers} data-testid="move-preview">
          <div class="mv-row mv-head" role="row"><span role="columnheader">{M.colAccount}</span><span role="columnheader">{M.colNow}</span><span aria-hidden="true"></span><span role="columnheader">{M.colAfter}</span></div>
          {#each shown as r (r.id)}
            <div class="mv-row" class:is-changed={changed.has(r.id)} role="row" data-testid="move-row" data-changed={changed.has(r.id) ? 'true' : undefined}>
              <span class="mv-name" role="cell" style:padding-left="{r.depth}rem">{r.name}{#if changed.has(r.id)}{' '}<span class="border-border ml-1.5 inline-flex rounded-full border px-2 py-0.5 align-middle text-xs">{M.changed}</span>{/if}</span>
              <span class="mv-old font-mono" role="cell">{r.from}</span>
              <span class="mv-arrow" aria-hidden="true"><Icon name="arrow-right" class="size-3.5" /></span>
              <span class="mv-new font-mono" role="cell">{r.to}</span>
            </div>
          {/each}
        </div>
        <p class="text-muted-foreground m-0 text-[13px]">{M.keep}</p>
      {:else if loading}
        <p class="text-muted-foreground m-0" role="status">{M.loading}</p>
      {:else}
        <p class="text-muted-foreground m-0">{M.numbersBefore}</p>
      {/if}
    </section>
  </div>
  {#snippet footer()}
    {#if closeOnly}
      <button type="button" class="{btn} bg-primary text-primary-foreground" onclick={() => onclose(true)}>{M.close}</button>
    {:else}
      {#if hint}<span id="mv-hint" class="text-muted-foreground mr-auto text-xs">{hint}</span>{/if}
      <button type="button" disabled={busy} class="{btn} hover:bg-accent" onclick={() => onclose(false)}>{M.cancel}</button>
      <button type="button" aria-disabled={canSave ? undefined : 'true'} aria-describedby={hint ? 'mv-hint' : undefined} aria-busy={busy ? 'true' : undefined} class="{btn} bg-primary text-primary-foreground" onclick={save}>{busy ? M.saving : M.save}</button>
    {/if}
  {/snippet}
</Frame>
