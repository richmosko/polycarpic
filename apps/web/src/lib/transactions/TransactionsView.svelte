<script lang="ts">
  // The Transactions screen: For review and Posted, the bulk bar, the review dialog and what a post leaves behind.
  import { tick, untrack, type ComponentProps } from 'svelte';
  import EntryDialog from '../journal/EntryDialog.svelte';
  import JournalToast, { type Note } from '../journal/JournalToast.svelte';
  import Toast from '../shell/Toast.svelte';
  import AdjustDialog from '../journal/AdjustDialog.svelte';
  import { targetOfAdjustment } from '../journal/adjust';
  import OpeningDialog from '../journal/OpeningDialog.svelte';
  import type { EntryAccount, ManualRow } from '../journal/types';
  import Icon from '../shell/Icon.svelte';
  import { banner, postMany, type Banner } from './bulk';
  import DraftRow from './DraftRow.svelte';
  import { shortDate, when } from './format';
  import { entries, groupProblem, notReady, ruleName, skippedSentence } from './list';
  import { cents, signed } from './money';
  import PostedList from './PostedList.svelte';
  import { refusalOf, type Action, type Refusal } from './refusals';
  import * as api from './requests';
  import ReviewDialog from './ReviewDialog.svelte';
  import CorrectImportDialog from './CorrectImportDialog.svelte';
  import UngroupDialog from './UngroupDialog.svelte';
  import CombineDialog from './CombineDialog.svelte';
  import { blockedReason, combineHelp, firstRows, pickOf } from './combine';
  import './CombineDialog.css';
  import type { CorrectionRefusal } from './correct-import';
  import type { JournalAnswer } from '../journal/requests';
  import './transactions.css';
  import type { ManagerLine, PostedRow, ReviewData, ReviewRow, Submit } from './types';

  let {
    data,
    entityId,
    entity,
    role,
    reload,
    failed = false,
    entry = null,
    review = null,
  }: {
    /** Null until a read has arrived. */
    data: ReviewData | null;
    entityId: string;
    entity: string;
    role: 'viewer' | 'manager' | 'owner';
    /** Reads the page data again; `posted` asks for that row's posted record too, and `entry` for that hand entry's. Null when the read failed. */
    reload: (posted?: string, entry?: string) => Promise<ReviewData | null>;
    /** The last read failed. */
    failed?: boolean;
    /** `?entry=` on arrival: the hand entry to show, on Posted, with its popover open. */
    entry?: string | null;
    /** `?review=` on arrival: the For review row whose review dialog opens once the list is read (Adjust balance's "Match to that transaction instead"). */
    review?: string | null;
  } = $props();

  const canPost = $derived(role !== 'viewer');
  let retrying = $state(false);
  const loading = $derived(retrying || (!data && !failed));
  const broken = $derived(failed && !retrying);
  let tab = $state<'review' | 'posted'>(untrack(() => (entry ? 'posted' : 'review')));

  const waiting = $derived(data?.forReview ?? []);
  let picked = $state<string[]>([]);
  const selection = $derived(waiting.filter((r) => picked.includes(r.rawTransactionId)));
  const ready = $derived(selection.filter((r) => notReady(r) === null));
  const unready = $derived(selection.filter((r) => notReady(r) !== null));
  const problem = $derived(selection.length > 1 ? groupProblem(selection) : null);
  const selectable = $derived(waiting.filter((r) => r.beforeOpening === null && r.held === null));
  const allPicked = $derived(selectable.length > 0 && selection.length === selectable.length);
  const toggle = (id: string) => (picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);

  let open = $state<ReviewRow[] | null>(null);
  let busy = $state<'posting' | 'saving' | 'removing' | null>(null);
  let refusal = $state<Refusal | null>(null);
  let progress = $state<{ total: number; done: number; skipped: ReviewRow[] } | null>(null);
  let result = $state<Banner | null>(null);
  let toast = $state<{ journalId: string | null; text: string; amount?: string } | null>(null);
  let rowRefusal = $state<{ refusal: Refusal; row: ReviewRow } | null>(null);
  // Hand entries (POLY-211): the dialog that is open, the note after it posts, the entry whose popover is open and the one just posted.
  let hand = $state<{ kind: 'new' } | { kind: 'correct'; row: ManualRow } | { kind: 'opening'; row: ManualRow } | { kind: 'adjustment'; row: ManualRow } | null>(null);
  let note = $state<Note | null>(null);
  // Imported entries (POLY-219): the correction dialog that is open, with what Change category handed it.
  let imported = $state<{ row: PostedRow; pick: string | null; refused: CorrectionRefusal | null; markDescription: boolean } | null>(null);
  let opened = $state<string | null>(untrack(() => entry));
  // POLY-222: the ungroup dialog that is open.
  let ungrouping = $state<PostedRow | null>(null);
  // POLY-223: the entries ticked on Posted, by entry id, and the combine dialog that is open (every row of the ticked entries).
  let chosen = $state<string[]>([]);
  let combining = $state<PostedRow[] | null>(null);
  const postedRows = $derived(data?.posted ?? []);
  /** Ticked entries still on the list, one pick each, in list order: a reload drops an entry that was reversed. */
  const picks = $derived(firstRows(postedRows).filter((r) => chosen.includes(r.entryId)).map(pickOf));
  const blocked = $derived(blockedReason(picks));
  const toggleEntry = (id: string) => (chosen = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  let marked = $state<string | null>(untrack(() => entry));
  let newButton = $state<HTMLButtonElement | null>(null);
  let handOpener: HTMLElement | null = null;
  const entryAccounts = $derived((data as { entryAccounts?: EntryAccount[] } | null)?.entryAccounts ?? []);
  let working = false;
  let root = $state<HTMLElement | null>(null);
  let focusAfter: string | null = null;

  const openButton = (id: string) => root?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"] .draft-open`) ?? null;
  const clearNotes = () => {
    result = null;
    toast = null;
    rowRefusal = null;
    note = null;
  };

  let reviewAsked = untrack(() => review);
  $effect(() => {
    const row = reviewAsked ? waiting.find((r) => r.rawTransactionId === reviewAsked) : undefined;
    if (!row) return;
    reviewAsked = null;
    openDialog([row]);
  });

  function openDialog(rows: ReviewRow[]) {
    clearNotes();
    refusal = null;
    focusAfter = rows[0]!.rawTransactionId;
    open = rows;
  }

  async function closeDialog() {
    const stale = refusal?.closeOnly;
    open = null;
    refusal = null;
    if (stale) await reload();
  }

  const signIn = () => location.assign('/sign-in?next=%2Ftransactions');

  async function refused(answer: api.Answer, action: Action, rows: ReviewRow[], lines: ManagerLine[] | null, inline = false): Promise<Refusal> {
    const group = rows.length > 1;
    const stale = answer.status === 409 || answer.status === 404;
    const badAccount = answer.code === 'invalid_account';
    const fresh = stale || badAccount || answer.gate === 'G5' ? await reload(!group && answer.code === 'already_posted' ? rows[0]!.rawTransactionId : undefined) : null;
    const now = new Map(fresh?.forReview.map((r) => [r.rawTransactionId, r]));
    const changed = fresh ? rows.find((r) => now.get(r.rawTransactionId)?.draftVersion !== r.draftVersion) : undefined;
    const offered = new Set(fresh?.accounts.map((a) => a.id));
    const bad = fresh && lines ? lines.findIndex((l) => l.accountId !== null && !offered.has(l.accountId)) : -1;
    return refusalOf(answer, {
      entity,
      action,
      group,
      posted: group ? null : (fresh?.posted.find((p): p is PostedRow => 'rawTransactionId' in p && p.rawTransactionId === rows[0]!.rawTransactionId) ?? null),
      changedPayee: changed?.payee ?? null,
      badLine: rows.length + 1 + Math.max(bad, 0),
      ruleName: rows[0]!.rule ? ruleName(rows[0]!.rule) : undefined,
      blockedRow: rows.map((r) => now.get(r.rawTransactionId)).find((r) => r?.blocked) ?? null,
      payee: rows[0]!.payee,
      account: rows[0]!.source.accountName,
      inline,
    });
  }

  function posted(journal: string, rows: ReviewRow[]) {
    const only = rows.length === 1 ? rows[0]! : null;
    toast = { journalId: api.journalId(journal), ...(only ? { text: only.payee, amount: signed(cents(only.amount)) } : { text: `${rows.length} transactions` }) };
  }

  /** The next row's Review button, once the posted rows have left the list. */
  async function focusNext(index: number) {
    await tick();
    const next = waiting[Math.min(index, waiting.length - 1)];
    if (next) openButton(next.rawTransactionId)?.focus();
  }

  async function dialogPost(s: Submit) {
    if (!open || working) return;
    working = true;
    busy = 'posting';
    refusal = null;
    const rows = open;
    const answer = await api.postEntry(entityId, rows, s.lines ?? [], s.memo, s.createRule);
    if (answer.status === 401) return signIn();
    if (answer.status === 200 && answer.journalNumber) {
      const index = waiting.findIndex((r) => r.rawTransactionId === rows[0]!.rawTransactionId);
      await reload();
      picked = picked.filter((id) => !rows.some((r) => r.rawTransactionId === id));
      focusAfter = null;
      open = null;
      posted(answer.journalNumber, rows);
      await focusNext(index);
    } else {
      refusal = await refused(answer, 'post', rows, s.lines);
    }
    busy = null;
    working = false;
  }

  async function dialogSave(s: Submit) {
    if (!open || working) return;
    working = true;
    busy = 'saving';
    refusal = null;
    const rows = open;
    const answer = await api.saveDraft(entityId, rows[0]!, s);
    if (answer.status === 401) return signIn();
    if (answer.status === 200) {
      await reload();
      open = null;
      toast = { journalId: null, text: rows[0]!.payee, amount: signed(cents(rows[0]!.amount)) };
    } else {
      refusal = await refused(answer, 'save', rows, s.lines);
    }
    busy = null;
    working = false;
  }

  async function dialogRemoveRule() {
    const rule = open?.[0]?.rule;
    if (!open || !rule || working) return;
    working = true;
    busy = 'removing';
    refusal = null;
    const rows = open;
    const answer = await api.removeRule(entityId, rule.ruleId, rule.ruleVersion);
    if (answer.status === 401) return signIn();
    if (answer.status === 200) {
      const fresh = await reload();
      const row = fresh?.forReview.find((r) => r.rawTransactionId === rows[0]!.rawTransactionId);
      if (row) open = [row];
    } else {
      refusal = await refused(answer, 'remove', rows, null);
    }
    busy = null;
    working = false;
  }

  /** A row's own Post: the same checks as the dialog, on exactly what the row shows. */
  async function postRow(row: ReviewRow) {
    if (working) return;
    working = true;
    clearNotes();
    const index = waiting.findIndex((r) => r.rawTransactionId === row.rawTransactionId);
    const answer = await api.postInline(entityId, row);
    if (answer.status === 401) return signIn();
    if (answer.status === 200 && answer.journalNumber) {
      await reload();
      picked = picked.filter((id) => id !== row.rawTransactionId);
      posted(answer.journalNumber, [row]);
      await focusNext(index);
    } else {
      rowRefusal = { refusal: await refused(answer, 'post', [row], null, true), row };
    }
    working = false;
  }

  async function postSelection() {
    if (working || ready.length === 0) return;
    working = true;
    clearNotes();
    progress = { total: ready.length, done: 0, skipped: unready };
    const run = await postMany(
      selection,
      (part) => api.postSelected(entityId, part),
      (done) => (progress = progress && { ...progress, done }),
    );
    const summary = banner(run, entity);
    await reload();
    progress = null;
    picked = summary.left;
    result = summary;
    working = false;
  }

  async function useRulesAccount(row: ReviewRow) {
    if (working) return;
    working = true;
    clearNotes();
    const answer = await api.saveDraft(entityId, row, { lines: null, memo: row.memo ?? '', createRule: false });
    if (answer.status === 401) return signIn();
    if (answer.status === 200) await reload();
    else rowRefusal = { refusal: await refused(answer, 'save', [row], null, true), row };
    working = false;
  }

  /** Reads the list again: focus stays on the panel, then moves to the first thing to act on, or back to Try again. */
  async function tryAgain() {
    root?.querySelector<HTMLElement>('[role="tabpanel"]')?.focus();
    retrying = true;
    const fresh = await reload();
    retrying = false;
    await tick();
    const target = !fresh ? '.load-failed button' : tab === 'posted' ? '.posted-list' : canPost ? '.select-all input' : '.draft-open';
    root?.querySelector<HTMLElement>(target)?.focus();
  }

  const viewPosted = () => {
    tab = 'posted';
    toast = null;
    result = null;
  };

  function newEntry() {
    clearNotes();
    handOpener = newButton;
    hand = { kind: 'new' };
  }
  function correct(row: ManualRow) {
    clearNotes();
    handOpener = root?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(row.entryId)}"] .je-link`) ?? null;
    hand = row.source === 'opening' ? { kind: 'opening', row } : row.source === 'adjustment' ? { kind: 'adjustment', row } : { kind: 'correct', row };
  }
  const handDone: ComponentProps<typeof EntryDialog>['ondone'] = async (r) => {
    if (r.kind === 'unknown') {
      // Nothing is known of the request: the list behind the dialog is read again, and the dialog stays (SC7).
      await reload();
      return;
    }
    if (r.kind === 'reload') return location.reload();
    const at = hand;
    const entryId = r.kind === 'corrected' ? r.answer.replacement?.entryId : r.answer.posted?.entryId;
    await reload(undefined, entryId);
    hand = null;
    if (!entryId) return;
    tab = 'posted';
    marked = entryId;
    if (r.kind === 'corrected' && at && at.kind !== 'new' && r.answer.reversal) {
      note = { kind: 'corrected', original: api.journalId(at.row.journalNumber), reversal: api.journalId(r.answer.reversal.journalNumber), replacement: api.journalId(r.answer.replacement!.journalNumber), entryId };
    } else if (r.answer.posted) note = { kind: 'posted', jid: api.journalId(r.answer.posted.journalNumber), text: r.summary.text, amount: r.summary.amount, entryId };
  };
  function correctImport(row: PostedRow, o?: { pick: string | null; refused: CorrectionRefusal | null; markDescription: boolean }) {
    clearNotes();
    handOpener = root?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(row.entryId)}"] .je-link`) ?? null;
    imported = { row, pick: o?.pick ?? null, refused: o?.refused ?? null, markDescription: o?.markDescription ?? false };
  }
  /** After a correction of an imported entry: Posted read again with that row's record, the row marked, and the toast (D1 names the category). */
  async function importCorrected(row: PostedRow, r: { kind: 'corrected'; answer: JournalAnswer; to?: string } | { kind: 'unknown' } | { kind: 'reload' }) {
    if (r.kind === 'unknown') return void (await reload());
    if (r.kind === 'reload') return location.reload();
    const entryId = r.answer.replacement?.entryId;
    clearNotes();
    await reload(row.rawTransactionId);
    imported = null;
    if (!entryId || !r.answer.reversal || !r.answer.replacement) return;
    tab = 'posted';
    marked = entryId;
    const ids = { original: api.journalId(row.journalNumber), reversal: api.journalId(r.answer.reversal.journalNumber), replacement: api.journalId(r.answer.replacement.journalNumber), entryId };
    const to = r.to ? data?.accounts.find((a) => a.id === r.to) : undefined;
    note = to ? { kind: 'category', to: to.path.split(' › ').at(-1) ?? to.path, ...ids } : { kind: 'corrected', ...ids };
  }
  function ungroup(row: PostedRow) {
    clearNotes();
    handOpener = root?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(row.entryId)}"] .je-link`) ?? null;
    ungrouping = row;
  }
  /** After an ungroup: Posted read again with that row's record, the first new entry marked, and the toast whose View opens it. */
  async function ungrouped(row: PostedRow, r: { kind: 'ungrouped'; answer: JournalAnswer } | { kind: 'unknown' } | { kind: 'reload' }) {
    if (r.kind === 'unknown') return void (await reload());
    if (r.kind === 'reload') return location.reload();
    const made = r.answer.entries ?? [];
    clearNotes();
    await reload(row.rawTransactionId);
    ungrouping = null;
    if (!made[0] || !r.answer.reversal) return;
    tab = 'posted';
    marked = made[0].entryId;
    note = { kind: 'ungrouped', original: api.journalId(row.journalNumber), reversal: api.journalId(r.answer.reversal.journalNumber), entries: made.map((e) => api.journalId(e.journalNumber)), entryId: made[0].entryId };
  }
  let combineOpener: HTMLElement | null = null;
  function combine(e: MouseEvent) {
    if (blocked || working) return;
    clearNotes();
    combineOpener = e.currentTarget as HTMLElement;
    combining = postedRows.filter((r): r is PostedRow => r.kind === 'imported' && chosen.includes(r.entryId));
  }
  /** After a combine: Posted read again with the combined entry's rows, the selection cleared, that entry marked, and the toast whose View opens it. */
  async function combined(rows: PostedRow[], r: { kind: 'combined'; answer: JournalAnswer } | { kind: 'unknown' } | { kind: 'reload' }) {
    if (r.kind === 'unknown') return void (await reload());
    if (r.kind === 'reload') return location.reload();
    const made = r.answer.entry;
    clearNotes();
    await reload(rows[0]?.rawTransactionId);
    combining = null;
    chosen = [];
    if (!made) return;
    tab = 'posted';
    marked = made.entryId;
    const originals = [...new Map(rows.map((x) => [x.entryId, x.journalNumber])).values()].sort((a, b) => Number(a) - Number(b));
    note = { kind: 'combined', originals: originals.map(api.journalId), entry: api.journalId(made.journalNumber), entryId: made.entryId };
  }
  const viewNote = () => {
    if (!note) return;
    opened = note.entryId;
    note = null;
  };

  function tabKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    tab = tab === 'review' ? 'posted' : 'review';
    root?.querySelector<HTMLElement>(`#tab-${tab}`)?.focus();
  }

  const indeterminate = (node: HTMLInputElement, value: boolean) => {
    node.indeterminate = value;
    return { update: (v: boolean) => (node.indeterminate = v) };
  };
</script>

{#snippet loadFailed(what: string)}
  <div class="load-failed" role="alert">
    <span class="icon"><Icon name="circle-alert" class="" /></span>
    <span><strong>Couldn’t load the {what}.</strong> Nothing was changed. Try again.</span>
    <button class="btn btn-outline" type="button" onclick={tryAgain}>Try again</button>
  </div>
{/snippet}

<div class="txn" bind:this={root}>
  <div class="txn-toolbar">
    <div class="tabs" role="tablist" aria-label="Transactions by stage">
      {#each [['review', 'For review', data?.counts.forReview], ['posted', 'Posted', data?.counts.posted]] as const as [id, label, count] (id)}
        <button
          class="tab"
          class:active={tab === id}
          id="tab-{id}"
          type="button"
          role="tab"
          aria-selected={tab === id}
          aria-controls="{id}-panel"
          tabindex={tab === id ? 0 : -1}
          onclick={() => (tab = id)}
          onkeydown={tabKey}
          >{label}{#if loading}<span class="skeleton tab-badge-skeleton" aria-hidden="true"></span>{:else if !broken && count !== undefined}<span class="badge badge-secondary badge-sm">{count}</span>{/if}</button
        >
      {/each}
    </div>
    {#if canPost}
      <button bind:this={newButton} class="btn btn-default btn-sm je-new" type="button" aria-haspopup="dialog" onclick={newEntry}><span class="icon icon-sm"><Icon name="plus" class="" /></span>New journal entry</button>
    {/if}
  </div>

  {#if tab === 'review'}
    <div class="card" id="review-panel" role="tabpanel" tabindex="-1" aria-labelledby="tab-review" aria-busy={loading ? 'true' : undefined} style="padding:0">
      <div class="card-head card-head-inset"><span class="card-sub">Imported bank transactions wait here as drafts until a manager or owner posts them to the ledger. Each is posted to a category: an income or expense account in the General Ledger.</span></div>
      <div class="txn-body">
        {#if broken}
          {@render loadFailed('transactions waiting for review')}
        {:else if loading || !data}
          <span class="sr-only" role="status">Loading drafts</span>
          <div class="draft-list">
            {#each [1, 2, 3, 4] as n (n)}
              <div class="draft-row is-skeleton" aria-hidden="true">
                <span class="skeleton sk-box"></span>
                <div class="draft-main"><span class="skeleton sk-line" style="width:60%"></span><span class="skeleton sk-line sk-thin" style="width:80%"></span></div>
                <div class="draft-offset"><span class="skeleton sk-line" style="width:50%"></span><span class="skeleton sk-line sk-thin" style="width:40%"></span></div>
                <span class="skeleton sk-line draft-amount" style="width:64px;justify-self:end"></span>
                <span class="draft-actions"><span class="skeleton sk-btn"></span></span>
              </div>
            {/each}
          </div>
        {:else}
          {#if result}
            <div class="bulk-result" role="status">
              <span class="icon bulk-result-icon" style={result.posted > 0 && result.lines.length === 0 && result.rest === '' ? 'color: var(--positive)' : undefined}><Icon name={result.posted > 0 && result.lines.length === 0 && result.rest === '' ? 'circle-check' : 'alert'} class="" /></span>
              <div>
                <strong>{result.lead}</strong>
                {result.rest}
                {#if result.lines.length}<ul>{#each result.lines as line, i (i)}<li>{line}</li>{/each}</ul>{:else}<br />{/if}
                {#if result.posted > 0}<button class="link-btn" type="button" onclick={viewPosted}>View posted</button>{/if}
              </div>
              <button class="icon-btn bulk-result-close" type="button" aria-label="Dismiss" onclick={() => (result = null)}><span class="icon"><Icon name="x" class="" /></span></button>
            </div>
          {/if}

          {#if data.counts.forReview === 0}
            <div class="panel-empty">
              {#if data.counts.posted === 0}
                <span class="panel-empty-icon"><Icon name="inbox" class="" /></span>
                <h2 class="panel-empty-title">No imported transactions yet</h2>
                <p>When a linked bank account syncs, its transactions arrive here as drafts. {canPost ? 'You review each one and post it to the ledger.' : 'A manager or owner reviews each one and posts it to the ledger.'}</p>
                {#if canPost}<a class="btn btn-outline" href="/custodial-accounts">Go to Custodial Accounts</a>{/if}
              {:else}
                <span class="panel-empty-icon"><Icon name="circle-check-big" class="" /></span>
                <h2 class="panel-empty-title">All caught up</h2>
                <p>Every imported transaction has been posted. New ones arrive here after the next sync.</p>
                {#if data.lastImportAt}<p class="row-meta">Last import {when(data.lastImportAt)}</p>{/if}
                <button class="btn btn-outline" type="button" onclick={viewPosted}>View posted transactions</button>
              {/if}
            </div>
          {:else}
            {#if !canPost}
              <div class="auth-note viewer-note"><span class="icon"><Icon name="eye" class="" /></span><span>You can view drafts in {entity}. A manager or owner reviews and posts them.</span></div>
            {/if}
            {#if data.counts.forReview > waiting.length}
              <p class="list-limit">Showing the first {waiting.length} of {data.counts.forReview} waiting. The rest appear here as these are posted.</p>
            {/if}
            {#if canPost}
              <div class="draft-list-head">
                <label class="select-all">
                  <input
                    type="checkbox"
                    class="pending-checkbox"
                    aria-label="Select all {selectable.length}"
                    checked={allPicked}
                    disabled={progress !== null}
                    use:indeterminate={selection.length > 0 && !allPicked}
                    onchange={() => (picked = allPicked ? [] : selectable.map((r) => r.rawTransactionId))}
                  />
                  <span>Select all {selectable.length}</span>
                </label>
              </div>
            {/if}

            {#if progress}
              <div class="bulk-bar is-busy" role="status"><span>Posting {entries(progress.total)}… {progress.done} of {progress.total} done</span></div>
              <p class="bulk-help">Keep this page open until it finishes. Each transaction posts as its own entry; you get one summary at the end.</p>
              {#if progress.skipped.length}
                <div class="je-dup-warning bulk-note" role="status">
                  <span class="icon"><Icon name="alert" class="" /></span>
                  <span><strong>{progress.skipped.length} skipped and staying in the list:</strong> {skippedSentence(progress.skipped)}</span>
                </div>
              {/if}
            {:else if canPost && selection.length}
              <div class="bulk-bar">
                <span>{selection.length} selected</span>
                <span class="bulk-actions">
                  <button
                    class="btn btn-default"
                    type="button"
                    aria-disabled={ready.length === 0 ? 'true' : undefined}
                    aria-describedby={ready.length ? 'bulk-help-post' : 'bulk-note-ready'}
                    onclick={postSelection}>Post {entries(ready.length)}</button
                  >
                  {#if selection.length > 1}
                    <button
                      class="btn btn-secondary"
                      type="button"
                      aria-haspopup="dialog"
                      aria-disabled={problem ? 'true' : undefined}
                      aria-describedby={problem ? 'bulk-note-group' : 'bulk-help-group'}
                      onclick={() => !problem && openDialog(selection)}>Group into 1 entry</button
                    >
                  {/if}
                  <button class="btn btn-outline" type="button" onclick={() => (picked = [])}>Clear</button>
                </span>
              </div>
              <p class="bulk-help">
                {#if ready.length}<span id="bulk-help-post"><strong>Post {entries(ready.length)}:</strong> each transaction becomes its own entry.</span>{/if}
                {#if selection.length > 1 && !problem}
                  <span id="bulk-help-group"
                    ><strong>Group into 1 entry:</strong> all {selection.length} become one entry dated {shortDate(selection[0]!.postedDate)}; you review it before it posts.</span
                  >
                {/if}
              </p>
              {#if unready.length}
                <div class="je-dup-warning bulk-note" id="bulk-note-ready" role="status">
                  <span class="icon"><Icon name="alert" class="" /></span>
                  <span><strong>{unready.length} need{unready.length === 1 ? 's' : ''} review and will stay in the list:</strong> {skippedSentence(unready)}</span>
                </div>
              {/if}
              {#if problem}
                <div class="je-dup-warning bulk-note" id="bulk-note-group" role="status">
                  <span class="icon"><Icon name="alert" class="" /></span><span><strong>{problem.lead}</strong> {problem.rest}</span>
                </div>
              {/if}
            {/if}

            <div class="draft-list" inert={progress !== null} data-inert={progress ? '' : undefined}>
              {#each waiting as row (row.rawTransactionId)}
                <DraftRow
                  {row}
                  {canPost}
                  {entity}
                  selected={picked.includes(row.rawTransactionId)}
                  ontoggle={() => toggle(row.rawTransactionId)}
                  onopen={() => openDialog([row])}
                  onpost={() => postRow(row)}
                  onuserule={() => useRulesAccount(row)}
                  entryHref={(id) => `/transactions?${new URLSearchParams({ entity: entityId, entry: id })}`}
                />
              {/each}
            </div>
          {/if}
        {/if}
      </div>
    </div>
  {:else}
    <div class="card" id="posted-panel" role="tabpanel" tabindex="-1" aria-labelledby="tab-posted" aria-busy={loading ? 'true' : undefined} style="padding:0">
      <div class="card-head card-head-inset">
        <span class="card-sub"
          >Posted transactions, newest bank date first. Rows that share a Journal ID were grouped into one entry.{canPost ? ' Change a category here, open a Journal ID to correct or ungroup the entry, or select entries of one date to combine them.' : ''}</span
        >
      </div>
      <div class="txn-body">
        {#if broken}
          {@render loadFailed('posted transactions')}
        {:else if loading || !data}
          <span class="sr-only" role="status">Loading posted transactions</span>
          {#each [1, 2, 3, 4] as n (n)}
            <div class="posted-row is-skeleton" aria-hidden="true">
              <span class="skeleton sk-line" style="width:48px"></span><span class="skeleton sk-line" style="width:70%"></span><span class="skeleton sk-line" style="width:60%"></span>
              <span class="skeleton sk-line" style="width:50%"></span><span class="skeleton sk-line" style="width:72px"></span><span class="skeleton sk-line" style="width:64px;justify-self:end"></span>
            </div>
          {/each}
        {:else if data.posted.length === 0}
          <div class="empty-state cb-empty">
            <div class="empty-title">Nothing posted yet</div>
            <p class="empty-sub">{canPost ? 'Entries appear here once they are posted from For review or by hand. Entries of one date that came from bank transactions can then be combined into one.' : 'Entries appear here once a manager posts them.'}</p>
          </div>
        {:else}
          <PostedList
            rows={data.posted}
            total={data.counts.posted}
            {canPost}
            {marked}
            bind:opened
            oncorrect={correct}
            {entityId}
            {entity}
            accounts={data.accounts}
            accountParents={data.accountParents}
            oncorrectimport={correctImport}
            onquickdone={(row, r) => void importCorrected(row, r)}
            onungroup={ungroup}
            selectable={canPost}
            {chosen}
            ontoggle={toggleEntry}
          />
          {#if canPost && picks.length}
            <div class="cb-dock">
              {#if blocked}
                <p class="bulk-help cb-help is-blocked" id="cb-help"><span class="icon icon-sm cb-why-icon"><Icon name="circle-alert" class="" /></span><span>{blocked.text}</span></p>
              {:else}
                <p class="bulk-help cb-help" id="cb-help"><strong>Combine into 1 entry:</strong> {combineHelp(picks)}</p>
              {/if}
              <div class="bulk-bar cb-bar">
                <span>{picks.length} selected</span>
                <span class="bulk-actions">
                  <button class="btn btn-secondary" type="button" aria-haspopup="dialog" aria-describedby="cb-help" aria-disabled={blocked ? 'true' : undefined} onclick={combine}>Combine into 1 entry</button>
                  <button class="btn btn-outline" type="button" onclick={() => (chosen = [])}>Clear</button>
                </span>
              </div>
            </div>
          {/if}
        {/if}
      </div>
    </div>
  {/if}

  {#if toast}
    {#key toast}<Toast bind:value={toast} ondismiss={() => (toast = null)}>
      <span class="icon toast-icon"><Icon name="circle-check" class="" /></span>
      {#if toast.journalId}
        <span>Posted as <span class="mono">{toast.journalId}</span> · {toast.text}{#if toast.amount}{' '}<span class="toast-amount">{toast.amount}</span>{/if}</span>
        <button class="link-btn toast-action" type="button" onclick={viewPosted}>View</button>
      {:else}
        <span>Draft saved · {toast.text}{' '}<span class="toast-amount">{toast.amount}</span></span>
      {/if}
    </Toast>{/key}
  {:else if rowRefusal}
    <Toast class="post-refusal" alert ondismiss={() => (rowRefusal = null)}>
      <span class="icon"><Icon name="circle-alert" class="" /></span><span><strong>{rowRefusal.refusal.lead}</strong> {rowRefusal.refusal.text}</span>
      {#if !rowRefusal.refusal.noAction && waiting.some((r) => r.rawTransactionId === rowRefusal?.row.rawTransactionId)}
        <button class="link-btn toast-action" type="button" onclick={() => openDialog([waiting.find((r) => r.rawTransactionId === rowRefusal!.row.rawTransactionId)!])}>Review</button>
      {/if}
    </Toast>
  {/if}
</div>

{#if note}{#key note}<JournalToast bind:note onview={viewNote} ondismiss={() => (note = null)} />{/key}{/if}

{#if hand?.kind === 'new'}
  <EntryDialog {entityId} {entity} accounts={entryAccounts} onclose={() => (hand = null)} ondone={handDone} returnFocus={() => handOpener} />
{:else if hand?.kind === 'correct'}
  <EntryDialog {entityId} {entity} accounts={entryAccounts} original={hand.row} onclose={() => (hand = null)} ondone={handDone} returnFocus={() => handOpener} />
{:else if hand?.kind === 'adjustment' && targetOfAdjustment(hand.row)}
  <AdjustDialog {entityId} {entity} target={targetOfAdjustment(hand.row)!} accounts={entryAccounts} original={hand.row} onclose={() => (hand = null)} ondone={handDone} returnFocus={() => handOpener} />
{:else if hand?.kind === 'opening'}
  {@const leg = hand.row.lines.find((l) => l.number !== '3100') ?? hand.row.lines[0]!}
  <OpeningDialog
    {entityId}
    {entity}
    account={{ id: leg.accountId, number: leg.number, name: leg.path.split(' › ').at(-1) ?? leg.path, path: leg.path, class: leg.class as 'asset' | 'liability', normalSide: leg.normalSide, contra: leg.contra, inactive: leg.inactive }}
    original={hand.row}
    linked={hand.row.custodial ? { custodialName: hand.row.custodial.name, institution: hand.row.custodial.institution, last4: hand.row.custodial.last4, accountType: hand.row.custodial.accountType, feedStart: null } : null}
    onclose={() => (hand = null)}
    ondone={handDone}
    returnFocus={() => handOpener}
  />
{/if}

{#if imported && data}
  {#key imported.row.entryId}
    <CorrectImportDialog
      {entityId}
      {entity}
      row={imported.row}
      accounts={data.accounts}
            accountParents={data.accountParents}
      refused={imported.refused}
      pick={imported.pick}
      markDescription={imported.markDescription}
      onclose={() => (imported = null)}
      ondone={(r) => void importCorrected(imported!.row, r)}
      returnFocus={() => handOpener}
    />
  {/key}
{/if}

{#if ungrouping && data}
  {#key ungrouping.entryId}
    <UngroupDialog
      {entityId}
      {entity}
      row={ungrouping}
      rows={data.posted.filter((r): r is PostedRow => r.kind === 'imported')}
      accounts={data.accounts}
            accountParents={data.accountParents}
      onclose={() => (ungrouping = null)}
      ondone={(r) => void ungrouped(ungrouping!, r)}
      returnFocus={() => handOpener}
    />
  {/key}
{/if}

{#if combining && data}
  <CombineDialog
    {entityId}
    {entity}
    selected={combining}
    accounts={data.accounts}
            accountParents={data.accountParents}
    onclose={() => (combining = null)}
    ondone={(r) => void combined(combining!, r)}
    returnFocus={() => combineOpener}
  />
{/if}

{#if open && data}
  {#key open.map((r) => r.rawTransactionId).join()}
    <ReviewDialog
      rows={open}
      {entity}
      {role}
      accounts={data.accounts}
            accountParents={data.accountParents}
      {waiting}
      {busy}
      {refusal}
      onclose={closeDialog}
      onsave={dialogSave}
      onpost={dialogPost}
      onremoverule={dialogRemoveRule}
      rulesHref="/transactions/rules?entity={encodeURIComponent(entityId)}#bank"
      onedit={() => (refusal = null)}
      returnFocus={() => (broken ? (root?.querySelector<HTMLElement>('.load-failed button') ?? null) : focusAfter ? openButton(focusAfter) : null)}
    />
  {/key}
{/if}
