<script lang="ts">
  // Change category in one action (POLY-219 D1, DESIGN correct-imported.html #quick-*): the Category cell of an imported row as a picker, then a confirm in place.
  // The same correction as Correct entry, on the same route. The confirm ignores activation for CONFIRM_DELAY_MS after it shows and disables itself before the request (SC7).
  import './transactions.css';
  import './CorrectImportDialog.css';
  import { tick } from 'svelte';
  import { place } from '../shell/place';
  import CategoryPicker, { type PickerItem } from '../accounts/CategoryPicker.svelte';
  import { placeByPath, readParents } from '../accounts/picker';
  import { tagName } from '../accounts/copy';
  import { sendCorrection, type JournalAnswer } from '../journal/requests';
  import Icon from '../shell/Icon.svelte';
  import AcctPath from './AcctPath.svelte';
  import { bankCents, CONFIRM_DELAY_MS, correctionRefusal, descriptionProblem, opensDialog, QUICK_DESC, QUICK_DESC_TAIL, quickBody, type CorrectionRefusal } from './correct-import';
  import { shortDate } from './format';
  import { cents, money, signed } from './money';
  import { journalId } from './requests';
  import type { PickerParent, PostableAccount, PostedRow } from './types';

  let {
    row,
    entityId,
    entity,
    accounts,
    accountParents = [],
    ondone,
    onedit,
  }: {
    row: PostedRow;
    entityId: string;
    entity: string;
    accounts: PostableAccount[];
    /** POLY-262 K3: the parents above the postable accounts that the picker draws and never offers. */
    accountParents?: PickerParent[];
    /** 201 (with the category chosen), or no answer (the list is read again), or a refusal only a reload answers. */
    ondone: (r: { kind: 'corrected'; answer: JournalAnswer; to: string } | { kind: 'unknown' } | { kind: 'reload' }) => void;
    /** Open Correct entry: Split or edit instead, the description rule (SC12), or a refusal the fields can answer. */
    onedit: (o: { pick: string | null; refused: CorrectionRefusal | null; markDescription: boolean }) => void;
  } = $props();

  const line = $derived(row.lines[0]!);
  const jid = $derived(journalId(row.journalNumber));
  const leaf = $derived((line.path ?? '').split(' › ').at(-1) ?? '');
  const items = $derived<PickerItem[]>(
    // The current category stays in the list, with its check (POLY-263); choosing it changes nothing.
    accounts
      .map((a) => {
        const parts = a.path.split(' › ');
        return { id: a.id, number: a.number, name: parts.at(-1) ?? a.path, path: parts.slice(0, -1).join(' › ') || undefined, tag: a.taxTag, contra: a.contra ? { side: a.normalSide, cls: a.class } : null, parentId: a.parentId, ...placeByPath(a) };
      }),
  );

  let to = $state<PostableAccount | null>(null);
  let busy = $state(false);
  let refusal = $state<CorrectionRefusal | null>(null);
  let shownAt = 0;
  let working = false;
  let confirmEl = $state<HTMLElement | null>(null);
  let cell = $state<HTMLElement | null>(null);
  const problem = $derived(descriptionProblem(row.description));
  const bank = $derived(row.bankLines[0]!);

  async function choose(id: string | null) {
    const a = accounts.find((x) => x.id === id) ?? null;
    if (!a || a.id === line.accountId) return;
    to = a;
    refusal = null;
    shownAt = performance.now();
    await tick();
    confirmEl?.focus();
  }
  function close() {
    if (busy) return;
    to = null;
    refusal = null;
    void tick().then(() => cell?.querySelector<HTMLElement>('.ci-cat')?.focus());
  }
  async function change(e: MouseEvent) {
    // SC7: the second click of the double click that chose the option lands here; nothing before the delay counts.
    if (working || !to || problem || e.detail >= 2 || performance.now() - shownAt < CONFIRM_DELAY_MS) return e.preventDefault();
    working = true;
    busy = true;
    const target = to;
    const answer = await sendCorrection(entityId, row.entryId, quickBody(row, target.id));
    if (answer.status === 401) return location.assign('/sign-in');
    if (answer.status === 201) {
      // The keyed row keeps this component for the replacement entry, which is correctable again: nothing may stay latched.
      busy = false;
      working = false;
      to = null;
      ondone({ kind: 'corrected', answer, to: target.id });
      return;
    }
    const r = correctionRefusal(answer, { entity, journalId: jid, bankCount: 1, account: () => `${target.number} ${target.path.split(' › ').at(-1)}`, quick: true });
    busy = false;
    working = false;
    if (opensDialog(r)) {
      to = null;
      onedit({ pick: target.id, refused: r, markDescription: false });
      return;
    }
    refusal = r;
    if (r.unknown) ondone({ kind: 'unknown' });
  }
  function shut() {
    const reloads = refusal?.reloads;
    to = null;
    refusal = null;
    if (reloads) ondone({ kind: 'reload' });
  }
  /** SC7 (Addendum 1, architect): the 600 ms guard covers every control of the confirm, Cancel included, so the second half of the
   *  double click that chose the option acts on nothing that opened under it. */
  function guard(e: MouseEvent) {
    if (e.detail >= 2 || performance.now() - shownAt < CONFIRM_DELAY_MS) {
      e.stopPropagation();
      e.preventDefault();
    }
  }
  // An outside click (on a phone, a tap above the sheet) closes the confirm as Cancel does; not in its first 600 ms (SC7), not while
  // Change category runs.
  $effect(() => {
    if (!to) return;
    const away = (e: PointerEvent) => {
      if (!confirmEl || confirmEl.contains(e.target as Node) || busy || performance.now() - shownAt < CONFIRM_DELAY_MS) return;
      if (refusal) shut();
      else close();
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  });
  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (refusal) shut();
      else close();
    }
  }
</script>

<span class="posted-acct ci-cat-cell" role="cell" bind:this={cell}>
  <CategoryPicker
    parents={readParents(accountParents)}
    id="qc-{row.rawTransactionId}"
    label="Category: {leaf}. Change category"
    listLabel="Categories and accounts"
    searchHint="Search by name or number"
    {items}
    value={line.accountId}
    onchoose={(id) => void choose(id)}
    triggerClass="ci-cat"
    popClass="combo-pop"
    foot="Changing the category posts a correcting entry for {jid}. The bank’s line stays as it is."
  >
    {#snippet trigger()}
      <AcctPath path={line.path ?? ''} />
      <span class="acct-tag-line">{line.number}{#if line.taxTag}{' · '}{tagName(line.taxTag)}{/if}</span>
      <span class="icon icon-sm ci-cat-pen"><Icon name="pencil" class="" /></span>
    {/snippet}
  </CategoryPicker>

  {#if to}
    <div class="je-popover posted-pop ci-quick" role="dialog" aria-labelledby="qc-t-{row.rawTransactionId}" tabindex="-1" bind:this={confirmEl} {onkeydown} onclickcapture={guard} use:place={{ gap: 6 }}>
      <div class="je-popover-head">
        <span class="je-id" id="qc-t-{row.rawTransactionId}">Change category?</span>
        <span class="je-popover-meta">{#if row.description.trim()}{row.description} · {/if}{shortDate(row.postedDate)} · {signed(bankCents(row))}</span>
      </div>
      <div class="je-popover-body">
        <div class="ci-from-to">
          <div class="ci-ft-row"><span class="ci-ft-k">From</span><AcctPath path={line.path ?? ''} /></div>
          <div class="ci-ft-row">
            <span class="ci-ft-k">To</span><AcctPath path={to.path} />
            <span class="acct-tag-line">{to.number}{#if to.taxTag}{' · '}{tagName(to.taxTag)}{/if}</span>
          </div>
        </div>
        {#if refusal}
          <div class="post-refusal ci-desc-note" role="alert"><span class="icon icon-sm"><Icon name="circle-alert" class="" /></span><span><strong>{refusal.lead}</strong> {refusal.text}</span></div>
        {:else if problem}
          <div class="auth-note auth-note--caution ci-desc-note" role="status">
            <span class="icon icon-sm"><Icon name="alert" class="" /></span><span><strong>Edit the description first.</strong> {QUICK_DESC[problem](row.description)} {QUICK_DESC_TAIL}</span>
          </div>
        {:else}
          <p class="ci-pop-note">
            {`This posts a correcting entry, a reclassification: ${jid} is reversed and a new entry takes its place, both dated ${shortDate(row.postedDate)}. The bank’s line (${money(cents(bank.amount))} ${bank.side === 'credit' ? 'out of' : 'into'} ${row.source.accountName}) doesn’t change and stays tied to the same bank transaction.`}
          </p>
        {/if}
      </div>
      {#if refusal}
        <div class="je-popover-foot"><span class="ci-pop-btns"><button class="btn btn-default btn-sm" type="button" onclick={shut}>Close</button></span></div>
      {:else if problem}
        <div class="je-popover-foot">
          <span class="ci-pop-btns">
            <button class="btn btn-ghost btn-sm" type="button" onclick={close}>Cancel</button>
            <button
              class="btn btn-default btn-sm"
              type="button"
              aria-haspopup="dialog"
              onclick={() => {
                const pick = to!.id;
                to = null;
                onedit({ pick, refused: null, markDescription: true });
              }}>Edit in Correct entry</button
            >
          </span>
        </div>
      {:else}
        <div class="je-popover-foot spread">
          <button
            class="link-btn"
            type="button"
            disabled={busy}
            onclick={() => {
              const pick = to!.id;
              to = null;
              onedit({ pick, refused: null, markDescription: false });
            }}>Split or edit instead…</button
          >
          <span class="ci-pop-btns">
            <button class="btn btn-ghost btn-sm" type="button" disabled={busy} onclick={close}>Cancel</button>
            <button class="btn btn-default btn-sm" class:is-pending={busy} type="button" disabled={busy} aria-busy={busy ? 'true' : undefined} onclick={change}>Change category</button>
          </span>
        </div>
      {/if}
    </div>
  {/if}
</span>
