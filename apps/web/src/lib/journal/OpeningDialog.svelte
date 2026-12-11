<script lang="ts">
  // Set opening balance, and Correct opening balance (the same dialog, the account fixed): one entry against Opening Balance Equity.
  import { Dialog } from 'bits-ui';
  import { tick, untrack } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import AcctPath from '../transactions/AcctPath.svelte';
  import { shortDate } from '../transactions/format';
  import { fieldText, decimal, money, typedCents } from '../transactions/money';
  import { journalId } from '../transactions/requests';
  import { dateOk, localToday } from './model';
  import NormalBadge from './NormalBadge.svelte';
  import { refusalOf, type JournalRefusal } from './refusals';
  import { sendCorrection, sendEntry, type JournalAnswer, type Summary } from './requests';
  import type { Side } from '../transactions/types';
  import type { EntryClass, ManualRow } from './types';

  let {
    entityId,
    entity,
    account,
    original = null,
    onclose,
    ondone,
    returnFocus,
  }: {
    entityId: string;
    entity: string;
    /** The account the balance is for: an asset or a liability. */
    account: { id: string; number: string; name: string; path: string; class: Extract<EntryClass, 'asset' | 'liability'>; normalSide: Side; inactive: boolean };
    /** Set for Correct opening balance: the live opening entry. */
    original?: ManualRow | null;
    onclose: () => void;
    ondone: (r: { kind: 'posted' | 'corrected'; answer: JournalAnswer; summary: Summary } | { kind: 'unknown' } | { kind: 'reload' }) => void;
    returnFocus?: () => HTMLElement | null;
  } = $props();

  const correcting = $derived(original !== null);
  const today = localToday();
  const jid = $derived(original ? journalId(original.journalNumber) : '');
  const asset = $derived(account.class === 'asset');

  const start = untrack(() => ({ amount: original ? fieldText(original.amount) : '', date: original ? original.postedDate : today }));
  let amount = $state(start.amount);
  let date = $state(start.date);
  let busy = $state(false);
  // A correction of an opening balance on an account made inactive since: the drawn variant is Close only, with nothing to post.
  let refusal = $state<JournalRefusal | null>(
    untrack(() => (original && account.inactive ? refusalOf({ status: 422, code: 'inactive_account', line: 1 }, { entity, mode: 'opening-correct', account: () => `${account.number} ${account.name}`, journalId: '' }) : null)),
  );
  let working = false;

  const cents = $derived(typedCents(amount));
  const badAmount = $derived(amount.trim() !== '' && cents === null);
  const moved = $derived(amount !== start.amount || date !== start.date);
  const closeOnly = $derived(refusal?.closeOnly === true);
  const locked = $derived(busy || closeOnly);
  const valid = $derived(cents !== null && dateOk(date, today));
  const canPost = $derived(valid && !locked && (!correcting || moved));
  const hint = $derived(!valid ? 'Enter the balance to post.' : correcting && !moved ? 'Change the balance or the date to post a correction.' : '');
  const shown = $derived(cents === null ? '—' : money(cents));
  const accountLine = $derived(`${account.number} ${account.name}`);
  // An asset is debited and Opening Balance Equity credited; a liability the other way round.
  const rows = $derived(
    account.normalSide === 'debit'
      ? [
          { side: 'DR', title: 'Debit', path: account.path, group: 'Assets' },
          { side: 'CR', title: 'Credit', path: 'Equity › Opening Balance Equity', group: 'Equity' },
        ]
      : [
          { side: 'DR', title: 'Debit', path: 'Equity › Opening Balance Equity', group: 'Equity' },
          { side: 'CR', title: 'Credit', path: account.path, group: 'Liabilities' },
        ],
  );

  async function post() {
    if (working || !canPost || cents === null) return;
    working = true;
    busy = true;
    refusal = null;
    const answer = original
      ? await sendCorrection(entityId, original.entryId, { kind: 'opening', postingDate: date, amount: decimal(cents) })
      : await sendEntry(entityId, { kind: 'opening', accountId: account.id, postingDate: date, amount: decimal(cents) });
    if (answer.status === 401) return location.assign('/sign-in');
    if (answer.status === 201) {
      ondone({ kind: original ? 'corrected' : 'posted', answer, summary: { text: account.name, amount: money(cents) } satisfies Summary });
      return;
    }
    refusal = refusalOf(answer, { entity, mode: original ? 'opening-correct' : 'opening', account: () => accountLine, journalId: jid });
    busy = false;
    working = false;
    if (refusal.unknown) ondone({ kind: 'unknown' });
  }

  function leave() {
    if (busy) return;
    if (refusal?.reloads) ondone({ kind: 'reload' });
    else onclose();
  }
  $effect(() => {
    void amount;
    void date;
    untrack(() => {
      if (refusal && !refusal.closeOnly) refusal = null;
    });
  });

  let content = $state<HTMLElement | null>(null);
  let closeButton = $state<HTMLButtonElement | null>(null);
  $effect(() => {
    if (closeOnly) void tick().then(() => closeButton?.focus());
  });
  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    void post();
  }
  const posterName = $derived(original ? (original.postedBy.kind === 'member' ? original.postedBy.name : original.postedBy.kind === 'former' ? 'A former member' : 'A manager') : '');
</script>

<Dialog.Root open={true} onOpenChange={(o) => !o && leave()}>
  <Dialog.Portal>
    <Dialog.Content
      bind:ref={content}
      class="txn txn-dialog"
      aria-busy={busy ? 'true' : undefined}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        content?.querySelector<HTMLElement>('#ob-amt')?.focus();
      }}
      onInteractOutside={(e) => e.preventDefault()}
      onEscapeKeydown={(e) => busy && e.preventDefault()}
      onCloseAutoFocus={(e) => {
        const to = returnFocus?.();
        if (!to?.isConnected) return;
        e.preventDefault();
        to.focus();
      }}
      {onkeydown}
    >
      <div class="modal-layer">
        <div class="je-modal conn-dialog je-opening">
          <div class="je-modal-head">
            <Dialog.Title class="je-modal-title" id="dlg-title">{correcting ? 'Correct opening balance' : 'Set opening balance'}</Dialog.Title>
            <button class="icon-btn dialog-close" type="button" aria-label="Close" disabled={busy} onclick={leave}><span class="icon"><Icon name="x" class="" /></span></button>
          </div>
          <Dialog.Description class="je-modal-subtitle">
            {#if original}Opening balance · {shortDate(original.postedDate)} · posted by {posterName} · <span class="cl-jid">Corrects {jid}</span>{:else}<span class="combo-num mono">{account.number}</span> {account.name} · {asset ? 'Assets' : 'Liabilities'} <NormalBadge side={account.normalSide} />{/if}
          </Dialog.Description>
          {#if refusal}
            <div class="post-refusal" role="alert"><span class="icon icon-sm"><Icon name="circle-alert" class="" /></span><span><strong>{refusal.lead}</strong> {refusal.text}</span></div>
          {/if}
          {#if original}
            <div class="auth-note je-correct-note">
              <span class="icon icon-sm"><Icon name="info" class="" /></span>
              <span
                ><strong>{jid} stays in the books.</strong> A posted entry is never edited. Posting adds two entries, each with its own Journal ID: a reversal that cancels {jid} line for line, and this corrected
                opening balance in its place. {jid} is then marked Reversed, and the entry’s history shows all three.</span
              >
            </div>
            <div class="field">
              <span class="field-label" id="ob-acct-l">Account</span>
              <div class="input input-readonly" role="textbox" aria-readonly="true" aria-labelledby="ob-acct-l">
                <span class="icon icon-sm"><Icon name="lock" class="" /></span><span class="combo-num mono">{account.number}</span> {account.name} · {asset ? 'Assets' : 'Liabilities'}
                <NormalBadge side={account.normalSide} class="ml-1" />
              </div>
            </div>
          {/if}
          <div class="field">
            <label for="ob-amt">Balance</label>
            <input
              class="input ob-amt"
              id="ob-amt"
              inputmode="decimal"
              bind:value={amount}
              disabled={locked}
              aria-invalid={badAmount ? 'true' : undefined}
              aria-describedby={badAmount ? 'ob-amt-err' : 'ob-amt-help'}
            />
            {#if badAmount}
              <div class="row-meta" id="ob-amt-err">Enter an amount above $0.00, in dollars and cents.</div>
            {:else}
              <div class="row-meta" id="ob-amt-help">{asset ? 'What it was worth on that date. For a home, a vehicle or a boat, what you could sell it for.' : 'What you owed on that date.'}</div>
            {/if}
            <div class="ob-side" aria-live="polite">
              Opening balance <strong class="mono">{shown}</strong> <NormalBadge side={account.normalSide} class="align-middle" />, a {account.normalSide === 'debit' ? 'debit' : 'credit'} balance, as {asset ? 'an asset' : 'a liability'} has.
            </div>
          </div>
          <div class="field">
            <label for="ob-date">As of</label>
            <input class="input" id="ob-date" type="date" bind:value={date} max={today} disabled={locked} />
            <div class="row-meta">The day its balance starts in the books. Entries on it should come after this date.</div>
          </div>
          <span class="eyebrow cl-eyebrow">{correcting ? 'The corrected opening balance' : 'This posts one entry'}</span>
          <div class="cl-grid">
            {#each rows as r, i (i)}
              <div class="cl-row">
                <span class="cl-label">Line {i + 1}</span>
                <abbr class="leg-side" title={r.title}>{r.side}</abbr>
                <span class="cl-acct"><AcctPath path={r.path} /></span>
                <span class="cl-amt" class:cl-amt-pending={cents === null}>{shown}</span>
              </div>
            {/each}
          </div>
          <p class="ob-gloss">
            <span class="icon icon-sm"><Icon name="info" class="" /></span><span
              ><strong>Opening Balance Equity</strong> is the standard account for starting balances. It takes the other side, so the books balance from the first day without a second account to choose.</span
            >
          </p>
          <div class="je-modal-footer">
            {#if closeOnly}
              <button bind:this={closeButton} class="btn btn-default" type="button" onclick={leave}>Close</button>
            {:else}
              <span class="footer-status"><span class="footer-hint" id="ob-hint">{hint}</span></span>
              <button class="btn btn-ghost" type="button" disabled={busy} onclick={leave}>Cancel</button>
              <button
                class="btn btn-default"
                class:is-pending={busy}
                type="button"
                aria-disabled={canPost ? undefined : 'true'}
                aria-describedby={hint ? 'ob-hint' : undefined}
                onclick={post}>{busy ? 'Posting…' : correcting ? 'Post correction' : 'Post opening balance'}</button
              >
            {/if}
          </div>
        </div>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
