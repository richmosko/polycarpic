<script lang="ts">
  // Correct entry on an imported entry (POLY-219, DESIGN correct-imported.html): the bank's lines locked, the manager's lines, memos and description editable.
  // Posting disables itself before any await (SC7). Nothing here is ever sent for a bank line: the server copies them (M5).
  import './transactions.css';
  import '../journal/journal.css';
  import './CorrectImportDialog.css';
  import { Dialog } from 'bits-ui';
  import { tick, untrack } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import type { PickerItem } from '../accounts/CategoryPicker.svelte';
  import { PICKER_FOOT } from '../journal/copy';
  import { sentLines, textProblem, TEXT_PROBLEM } from '../journal/model';
  import { sendCorrection, type JournalAnswer } from '../journal/requests';
  import { bankCents, bankTargetCents, correctionRefusal, importBody, linesCents, startLines, type CorrectionRefusal } from './correct-import';
  import { badAmount, editLine, fingerprint, lineCents, sideOf, type EditLine } from './edit';
  import { longDate, shortDate } from './format';
  import LineGrid from './LineGrid.svelte';
  import { fieldText, money, signed } from './money';
  import { journalId } from './requests';
  import type { PickerParent, PostableAccount, PostedBy, PostedRow } from './types';
  import { ACCT_COPY } from '../accounts/copy';

  let {
    entityId,
    entity,
    row,
    accounts,
    accountParents = [],
    refused = null,
    pick = null,
    markDescription = false,
    onclose,
    ondone,
    returnFocus,
  }: {
    entityId: string;
    entity: string;
    /** The Posted row the dialog opened from; a grouped entry opens whole from any of its rows. */
    row: PostedRow;
    /** The manager's postable accounts (ReviewList.accounts). */
    accounts: PostableAccount[];
    /** POLY-262 K3: the parents above the postable accounts that the picker draws and never offers. */
    accountParents?: PickerParent[];
    /** A refusal the one-action change already met, shown on open. */
    refused?: CorrectionRefusal | null;
    /** The category the one-action change picked: line 1 opens with it. */
    pick?: string | null;
    /** Addendum 1 SC12: opened from the quick change because the description fails the text rule. */
    markDescription?: boolean;
    onclose: () => void;
    /** 201, or no answer at all (the list behind is read again), or a refusal that only a reload answers. */
    ondone: (r: { kind: 'corrected'; answer: JournalAnswer } | { kind: 'unknown' } | { kind: 'reload' }) => void;
    returnFocus?: () => HTMLElement | null;
  } = $props();

  const jid = $derived(journalId(row.journalNumber));
  const custodial = $derived(row.source.accountName);
  const bankName = $derived(row.source.institution ?? row.source.accountName);
  const target = $derived(bankTargetCents(row));
  const who = (by: PostedBy) => (by.kind === 'member' ? by.name : by.kind === 'former' ? 'a former member' : 'a manager');

  const start = untrack(() => ({ description: row.description, lines: startLines(row).map((l) => editLine(l.accountId, l.memo, l.side, fieldText(l.amount))) }));
  let description = $state(start.description);
  let lines = $state<EditLine[]>(start.lines);
  const baseline = untrack(() => fingerprint(description, lines));
  const original = untrack(() => lines.map((l) => ({ ...l })));
  untrack(() => {
    if (pick && lines[0]) lines[0].account = pick;
  });

  let busy = $state(false);
  let refusal = $state<CorrectionRefusal | null>(untrack(() => refused));
  let discarding = $state(false);
  let about = $state(false);
  let why = $state(false);
  /** Accounts the server refused since the dialog opened: the picker stops offering them. */
  let stale = $state<Set<string>>(untrack(() => (refused?.line && pick ? new Set([pick]) : new Set())));
  let working = false;

  const listed = $derived(accounts.filter((a) => !stale.has(a.id)));
  const listedIds = $derived(new Set(listed.map((a) => a.id)));
  /** A contra account's badge facts, from the accounts read; null where the account is plain or not in it. An original line's account that left the
   * read (made inactive) gets null: LineDTO carries no flag, and that is unreachable on screen while a closed picker's trigger shows no badge. */
  const contraOf = (id: string): PickerItem['contra'] => {
    const a = accounts.find((x) => x.id === id);
    return a?.contra ? { side: a.normalSide, cls: a.class } : null;
  };
  const asItem = (id: string, number: string | null, path: string | null): PickerItem => {
    const parts = (path ?? '').split(' › ');
    return { id, number: number ?? '', name: parts.at(-1) ?? '', path: parts.slice(0, -1).join(' › ') || undefined, contra: contraOf(id), parentId: null };
  };
  /** The entry's own accounts, so a line keeps showing one the picker no longer lists. */
  const known = $derived([
    ...row.lines.filter((l) => l.accountId).map((l) => asItem(l.accountId!, l.number, l.path)),
    ...accounts.filter((a) => stale.has(a.id)).map((a) => asItem(a.id, a.number, a.path)),
  ]);
  const nameOf = (id: string) => {
    const k = accounts.find((a) => a.id === id) ?? null;
    if (k) return `${k.number} ${k.path.split(' › ').at(-1)}`;
    const l = row.lines.find((x) => x.accountId === id);
    return l ? `${l.number ?? ''} ${(l.path ?? '').split(' › ').at(-1)}`.trim() : 'That category';
  };

  const lineNo = (i: number) => row.bankLines.length + i + 1;
  /** A line whose category the picker no longer offers: marked, Post disabled until another is chosen (#correct-inactive). */
  const gone = $derived(lines.map((l, i) => (l.account !== '' && !listedIds.has(l.account) ? i : -1)).filter((i) => i >= 0));
  const errors = $derived.by(() => {
    const m = new Map<number, string>();
    for (const i of gone) {
      const n = lineNo(i);
      if (refusal?.line === n && refusal.lineHelp) m.set(n, refusal.lineHelp);
      else m.set(n, `Inactive: ${nameOf(lines[i]!.account)} takes no new entries. Choose another category.`);
    }
    if (refusal?.line && refusal.lineHelp && !m.has(refusal.line)) m.set(refusal.line, refusal.lineHelp);
    return m;
  });

  const sum = $derived(linesCents(lines));
  const off = $derived(sum - target);
  const moved = $derived(fingerprint(description, lines) !== baseline);
  const descProblem = $derived(textProblem(description, true));
  const lineProblem = $derived(lines.findIndex((l) => l.account === '' || lineCents(l) === null || badAmount(l) || textProblem(l.memo, false) !== null));
  const closeOnly = $derived(refusal?.closeOnly === true);
  const locked = $derived(busy || closeOnly);
  const hint = $derived.by(() => {
    if (refusal?.hint) return refusal.hint;
    if (gone.length) return `Choose another category for line ${lineNo(gone[0]!)} to post.`;
    if (descProblem && markDescription) return 'Fix the description to post.';
    if (descProblem) return descProblem === 'empty' ? 'Enter a description to post.' : descProblem === 'long' ? 'Shorten the description to post.' : TEXT_PROBLEM[descProblem];
    if (lineProblem >= 0) {
      const l = lines[lineProblem]!;
      const n = lineNo(lineProblem);
      return l.account === '' ? `Choose a category for line ${n} to post.` : lineCents(l) === null ? `Enter an amount for line ${n} to post.` : `Fix the memo on line ${n} to post.`;
    }
    if (off !== 0n) return `The lines must add up to the bank’s ${money(target)}. Change an amount or add a line.`;
    if (!moved) return 'Change a category, an amount, a memo or the description to post a correction.';
    return '';
  });
  const canPost = $derived(hint === '' && !locked);
  const changed = (i: number) => {
    const a = lines[i]!;
    const b = original[i];
    return !b || a.account !== b.account || sideOf(a) !== sideOf(b) || lineCents(a) !== lineCents(b) || a.memo !== b.memo;
  };
  const descChanged = $derived(description !== start.description);

  async function post() {
    if (working || !canPost) return;
    // Before any await: a second click or Enter finds the flag set (SC7).
    working = true;
    busy = true;
    refusal = null;
    const answer = await sendCorrection(entityId, row.entryId, importBody(description, sentLines(lines)));
    if (answer.status === 401) return location.assign('/sign-in');
    if (answer.status === 201) return ondone({ kind: 'corrected', answer });
    const r = correctionRefusal(answer, { entity, journalId: jid, bankCount: row.bankLines.length, account: (n) => nameOf(lines[n - 1]?.account ?? '') });
    if (r.line) {
      const id = lines[r.line - row.bankLines.length - 1]?.account;
      if (id) stale = new Set(stale).add(id);
    }
    refusal = r;
    busy = false;
    working = false;
    if (r.unknown) ondone({ kind: 'unknown' });
  }

  function cancel() {
    if (busy) return;
    if (moved && !closeOnly) discarding = true;
    else leave();
  }
  function leave() {
    if (refusal?.reloads) ondone({ kind: 'reload' });
    else onclose();
  }

  // Any edit clears a refusal the person can fix; the state the dialog opened with (a quick pick included) is not an edit.
  let last = untrack(() => fingerprint(description, lines));
  $effect(() => {
    const now = fingerprint(description, lines);
    untrack(() => {
      if (now !== last && refusal && !refusal.closeOnly) refusal = null;
      last = now;
    });
  });

  let content = $state<HTMLElement | null>(null);
  let closeButton = $state<HTMLButtonElement | null>(null);
  $effect(() => {
    if (closeOnly) void tick().then(() => closeButton?.focus());
  });
  function focusFirst(e: Event) {
    e.preventDefault();
    content?.querySelector<HTMLElement>('#ci-desc')?.focus();
  }
  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && (about || why)) {
      e.preventDefault();
      e.stopPropagation();
      about = why = false;
      return;
    }
    if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    void post();
  }
  const WORDS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const countWord = (n: number) => WORDS[n - 2] ?? String(n);
  /** A "return of capital" search says where it belongs (D6); any other empty search says nothing matches. */
  const CAPITAL = /return\s+of\s+cap/i;
</script>

{#snippet emptyPick(q: string)}
  {#if CAPITAL.test(q)}<span role="status">Nothing to choose for “{q}”. Return of capital lowers a holding’s cost basis, so it belongs on the brokerage account’s lots, which this correction can’t reach yet. Here you can split only between categories.</span>{:else}{ACCT_COPY.noMatch(q)}{/if}
{/snippet}

{#snippet whyInfo()}
  <button class="icon-btn ci-info" type="button" aria-label="Why the bank line can’t change" aria-expanded={why} aria-controls="ci-why" onclick={() => ((why = !why), (about = false))}
    ><span class="icon icon-sm"><Icon name="info" class="" /></span></button
  >
  {#if why}
    <span class="ci-about ci-why-pop" id="ci-why" role="dialog" aria-label="Why the bank line can’t change"
      ><span class="ci-p"
        >{row.bankLines.length > 1 ? 'These lines are' : 'This line is'} {bankName}’s record of the transaction: its account, amount and date are what the bank sent. A correction changes only how the money is categorised, so the entry stays tied to the same bank transaction and {custodial} still matches the bank.</span
      ><span class="ci-p">If the bank’s own figure is wrong, record the difference with <a class="je-link" href="/custodial-accounts?entity={encodeURIComponent(entityId)}">Adjust balance</a> on Custodial Accounts.</span></span
    >
  {/if}
{/snippet}

<Dialog.Root open={true} onOpenChange={(o) => !o && cancel()}>
  <Dialog.Portal>
    <Dialog.Content
      bind:ref={content}
      class="txn txn-dialog"
      aria-busy={busy ? 'true' : undefined}
      onOpenAutoFocus={focusFirst}
      onInteractOutside={(e) => e.preventDefault()}
      onEscapeKeydown={(e) => {
        e.preventDefault();
        if (about || why) about = why = false;
        else cancel();
      }}
      onCloseAutoFocus={(e) => {
        const to = returnFocus?.();
        if (!to?.isConnected) return;
        e.preventDefault();
        to.focus();
      }}
      {onkeydown}
    >
      <div class="modal-layer">
        <div class="je-modal confirm-modal je-entry ci-dialog">
          <div class="je-modal-head">
            <Dialog.Title class="je-modal-title" id="dlg-title">Correct entry</Dialog.Title>
            <button class="icon-btn dialog-close" type="button" aria-label="Close" disabled={busy} onclick={cancel}><span class="icon"><Icon name="x" class="" /></span></button>
          </div>
          <Dialog.Description class="je-modal-subtitle">
            Imported · {shortDate(row.postedDate)} · {#if row.description.trim()}{row.description} ·{/if}{#if row.bankLines.length > 1}{' '}{row.bankLines.length} bank transactions grouped ·{/if}
            <span class="nowrap">{signed(bankCents(row))}</span> · {custodial} · posted by {who(row.postedBy)} ·
            <span class="cl-jid"
              >Corrects {jid}<button class="icon-btn ci-info" type="button" aria-label="About correcting {jid}" aria-expanded={about} aria-controls="ci-about" onclick={() => ((about = !about), (why = false))}
                ><span class="icon icon-sm"><Icon name="info" class="" /></span></button
              ></span
            >
          </Dialog.Description>
          {#if about}
            <div class="ci-about" id="ci-about" role="dialog" aria-label="About correcting {jid}">
              <p><strong>{jid} stays in the books.</strong> A posted entry is never edited: it is reversed by a reversal (a reversing entry) and replaced by this corrected entry (a correcting entry). {jid} is then marked Reversed.</p>
              <p>The bank transaction moves to the corrected entry: it stays posted and never returns to For review.</p>
            </div>
          {/if}
          {#if refusal}
            <div class="post-refusal" role="alert"><span class="icon icon-sm"><Icon name="circle-alert" class="" /></span><span><strong>{refusal.lead}</strong> {refusal.text}</span></div>
          {/if}
          <div class="cl-fields">
            <div class="field">
              <span class="field-label" id="ci-date-l">Date</span>
              <div class="input input-readonly" role="textbox" aria-readonly="true" aria-labelledby="ci-date-l"><span class="icon icon-sm"><Icon name="lock" class="" /></span>{longDate(row.postedDate)}</div>
              <div class="row-meta">The bank date. The reversal and the corrected entry both post on it.</div>
            </div>
            <div class="field">
              <label for="ci-desc">Description{#if descChanged}<span class="ml-changed"><span class="sr-only">, changed</span></span>{/if}</label>
              <input
                class="input"
                id="ci-desc"
                bind:value={description}
                disabled={locked}
                aria-invalid={descProblem ? 'true' : undefined}
                aria-describedby={descProblem ? 'ci-desc-err' : undefined}
              />
              {#if descProblem}<div class="row-meta" id="ci-desc-err">{TEXT_PROBLEM[descProblem]}</div>{:else}<div class="row-meta">{row.bankLines.length > 1 ? 'The entry’s description, in its popover. Each row on Posted keeps its bank’s payee.' : 'Shown as the payee on Posted. Bank details keep the bank’s own text.'}</div>{/if}
            </div>
          </div>

          <LineGrid
            parents={accountParents}
            rows={[]}
            bank={row.bankLines}
            bankNote={row.bankLines.length > 1 ? `Lines 1 ${row.bankLines.length === 2 ? 'and' : 'to'} ${row.bankLines.length} are from the bank, so their account, amount and date can’t change.` : 'From the bank, so its account, amount and date can’t change.'}
            bankInfo={whyInfo}
            bind:lines
            accounts={listed}
            editable={true}
            {locked}
            lineLabel="Category"
            {changed}
            {errors}
            {known}
            pickerEmpty={emptyPick}
            pickerFoot={PICKER_FOOT}
            diffText={(d) => `Difference ${money(d)}: ${d < 0n ? 'debits' : 'credits'} are ${money(d)} short of the bank’s ${money(target)}`}
          />

          <div class="je-adds">
            <span class="eyebrow">Posting adds</span>
            <ol class="je-adds-list">
              <li><span class="icon icon-sm"><Icon name="rotate-ccw" class="" /></span><span>A reversal of {jid}, dated {shortDate(row.postedDate)}: its lines with debit and credit swapped.</span></li>
              <li>
                <span class="icon icon-sm"><Icon name="pen-line" class="" /></span><span
                  >This corrected entry, dated the same, tied to the same {row.bankLines.length > 1 ? `${countWord(row.bankLines.length)} bank transactions` : 'bank transaction'}.</span
                >
              </li>
            </ol>
          </div>

          {#if discarding}
            <div class="rule-remove je-discard" role="group" aria-labelledby="ci-dc-q">
              <p id="ci-dc-q"><strong>Discard this entry?</strong> Nothing has been posted. The lines you entered are not kept.</p>
              <div class="rule-remove-actions">
                <button class="btn btn-outline btn-sm" type="button" onclick={() => (discarding = false)}>Keep editing</button>
                <button class="btn btn-destructive-outline btn-sm" type="button" onclick={onclose}>Discard</button>
              </div>
            </div>
          {:else}
            <div class="je-modal-footer">
              <span class="footer-status">
                <span class="footer-balance" class:is-balanced={off === 0n} class:is-off={off !== 0n}>
                  <span class="icon icon-sm"><Icon name={off === 0n ? 'circle-check' : 'circle-x'} class="" /></span>{off === 0n ? `Balanced · ${money(target)}` : `Off by ${money(off)}`}
                </span>
                {#if !closeOnly}<span class="footer-hint" id="ci-hint">{hint}</span>{/if}
              </span>
              <span class="footer-actions">
                {#if closeOnly}
                  <button bind:this={closeButton} class="btn btn-default" type="button" onclick={leave}>Close</button>
                {:else}
                  <button class="btn btn-ghost" type="button" disabled={busy} onclick={cancel}>Cancel</button>
                  <button class="btn btn-default" class:is-pending={busy} type="button" aria-disabled={canPost ? undefined : 'true'} aria-describedby={hint ? 'ci-hint' : undefined} onclick={post}
                    >{busy ? 'Posting…' : 'Post correction'}</button
                  >
                {/if}
              </span>
            </div>
          {/if}
        </div>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
