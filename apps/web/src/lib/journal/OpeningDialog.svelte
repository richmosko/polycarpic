<script lang="ts">
  // Set opening balance, and Correct opening balance (the same dialog, the account fixed): one entry against Opening Balance Equity.
  import '../transactions/transactions.css';
  import './journal.css';
  import '../transactions/CorrectImportDialog.css';
  import { aboutText, outside } from './about';
  import { Dialog } from 'bits-ui';
  import { tick, untrack } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import AcctPath from '../transactions/AcctPath.svelte';
  import { longDate, shortDate } from '../transactions/format';
  import { maskOf } from '../custodial/display';
  import { cents as centsOf, decimal, money, typedCents } from '../transactions/money';
  import { journalId } from '../transactions/requests';
  import { dayBefore, dateOk, localToday, openingSentence, splitAmount } from './model';
  import NormalBadge from './NormalBadge.svelte';
  import ContraBadge from '../accounts/ContraBadge.svelte';
  import { refusalOf, type JournalRefusal } from './refusals';
  import { sendCorrection, sendEntry, type JournalAnswer, type Summary } from './requests';
  import type { Side } from '../transactions/types';
  import type { EntryClass, ManualRow } from './types';

  let {
    entityId,
    entity,
    account,
    original = null,
    linked = null,
    onclose,
    ondone,
    returnFocus,
  }: {
    entityId: string;
    entity: string;
    /** The account the balance is for: an asset or a liability. */
    account: { id: string; number: string; name: string; path: string; class: Extract<EntryClass, 'asset' | 'liability'>; normalSide: Side; inactive: boolean; /** POLY-215: a contra account (never a custodial one); required, so no caller falls back to the plain sentence. */ contra: boolean };
    /** Set for Correct opening balance: the live opening entry. */
    original?: ManualRow | null;
    /** Set on a linked account (POLY-216): its custodial account, and the day its imports start, which the opening balance must precede. */
    linked?: { custodialName: string; institution: string; last4: string | null; accountType: string; feedStart: string | null } | null;
    onclose: () => void;
    ondone: (r: { kind: 'posted' | 'corrected'; answer: JournalAnswer; summary: Summary } | { kind: 'unknown' } | { kind: 'reload' }) => void;
    returnFocus?: () => HTMLElement | null;
  } = $props();

  const correcting = $derived(original !== null);
  const today = localToday();
  // The day the account's imports start, which a refusal (before_feed) may move earlier.
  /** The cap is an entry by hand, not the feed's start (addendum 3). */
  let plain = $state(false);
  let feedStart = $state<string | null>(untrack(() => linked?.feedStart ?? null));
  const cap = $derived(feedStart ? dayBefore(feedStart) : today);
  const card = $derived(linked?.accountType === 'credit_card');
  const mask = $derived(maskOf(linked?.last4 ?? null));
  const jid = $derived(original ? journalId(original.journalNumber) : '');
  const asset = $derived(account.class === 'asset');
  const contra = $derived(account.contra);

  const start = untrack(() => ({ amount: original ? decimal(centsOf(original.amount)) : '', date: original ? original.postedDate : linked?.feedStart ? dayBefore(linked.feedStart) : today }));
  let amount = $state(start.amount);
  let date = $state(start.date);
  let busy = $state(false);
  /** The (i) after "Corrects JE-n" is open (D12). */
  let about = $state(false);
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
  const valid = $derived(cents !== null && dateOk(date, today) && date <= cap);
  const beforeFeed = $derived(feedStart !== null && dateOk(date, today) && date > cap);
  const canPost = $derived(valid && !locked && (!correcting || moved));
  const hint = $derived(beforeFeed && feedStart ? `Choose a date before ${longDate(feedStart)} to post.` : !valid ? 'Enter the balance to post.' : correcting && !moved ? 'Change the balance or the date to post a correction.' : '');
  const shown = $derived(cents === null ? '—' : money(cents));
  const accountLine = $derived(`${account.number} ${account.name}`);
  // The account takes its stored side and Opening Balance Equity the other: an asset is debited, a liability credited.
  // A contra account's lines list the debit first (DESIGN #opening-contra, #opening-contra-liability).
  const own = $derived(account.normalSide === 'debit' ? { side: 'DR', title: 'Debit', path: account.path } : { side: 'CR', title: 'Credit', path: account.path });
  const obe = $derived(account.normalSide === 'debit' ? { side: 'CR', title: 'Credit', path: 'Equity › Opening Balance Equity' } : { side: 'DR', title: 'Debit', path: 'Equity › Opening Balance Equity' });
  const rows = $derived(contra && account.normalSide === 'credit' ? [obe, own] : [own, obe]);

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
    refusal = refusalOf(answer, { entity, mode: original ? 'opening-correct' : 'opening', account: () => accountLine, journalId: jid, custodial: linked?.custodialName });
    if (refusal.feedStart) feedStart = refusal.feedStart;
    if (refusal.plain) plain = true;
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
      onEscapeKeydown={(e) => {
        if (busy || about) e.preventDefault();
        about = false;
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
        <div class="je-modal conn-dialog je-opening ci-dialog" class:je-linked={linked !== null}>
          <div class="je-modal-head">
            <Dialog.Title class="je-modal-title" id="dlg-title">{correcting ? 'Correct opening balance' : 'Set opening balance'}</Dialog.Title>
            <button class="icon-btn dialog-close" type="button" aria-label="Close" disabled={busy} onclick={leave}><span class="icon"><Icon name="x" class="" /></span></button>
          </div>
          <Dialog.Description class="je-modal-subtitle">
            {#if original}Opening balance · {shortDate(original.postedDate)} · posted by {posterName} · <span class="cl-jid">Corrects {jid}<button class="icon-btn ci-info" type="button" aria-label="About correcting {jid}" aria-expanded={about} aria-controls="ci-about" onclick={() => (about = !about)}><span class="icon icon-sm"><Icon name="info" class="" /></span></button></span>{#if contra}{' '}<ContraBadge side={account.normalSide} cls={account.class} />{/if}{:else}<span class="combo-num mono">{account.number}</span> {account.name}{#if linked}{' · '}{linked.custodialName}{mask ? ` ${mask}` : ''}, {linked.institution}{:else}{' · '}{asset ? 'Assets' : 'Liabilities'}{#if contra}{' '}<ContraBadge side={account.normalSide} cls={account.class} />{/if}{/if}{/if}
          </Dialog.Description>
          {#if refusal}
            <div class="post-refusal" role="alert"><span class="icon icon-sm"><Icon name="circle-alert" class="" /></span><span><strong>{refusal.lead}</strong> {refusal.text}</span></div>
          {/if}
          {#if original && about}
            <div class="ci-about" id="ci-about" role="dialog" aria-label="About correcting {jid}" use:outside={() => (about = false)}>
              <p><strong>{jid} stays in the books.</strong> {aboutText(jid, 'opening balance')}</p>
            </div>
          {/if}
          <div class="field">
            <label for="ob-amt">Balance</label>
            <input
              class="input ml-money ob-amt"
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
              <div class="row-meta" id="ob-amt-help">{linked ? (card ? 'What you owed on the card at the end of that day.' : `What ${linked.institution} showed at the end of that day.`) : contra ? (asset ? 'What it takes off Assets on that date: for accumulated depreciation, the depreciation taken so far.' : 'What it takes off what you owe on that date.') : asset ? 'What it was worth on that date. For a home, a vehicle or a boat, what you could sell it for.' : 'What you owed on that date.'}</div>
            {/if}
            <div class="ob-side" aria-live="polite">
              Normal balance <NormalBadge side={account.normalSide} />{#each [splitAmount(openingSentence(account.class, account.name, cents === null ? null : shown, { normalSide: account.normalSide, contra }))] as p}{#if p}{' · '}{p[0]}<strong class="mono">{p[1]}</strong>{p[2]}{/if}{/each}
            </div>
          </div>
          <div class="field">
            <label for="ob-date">As of</label>
            <input class="input" id="ob-date" type="date" bind:value={date} max={cap} disabled={locked} aria-invalid={beforeFeed ? 'true' : undefined} aria-describedby={beforeFeed ? 'ob-date-err' : undefined} />
            {#if beforeFeed && feedStart}
              <div class="cap-error" id="ob-date-err">{refusal?.asOfHelp ?? `Choose a date before ${longDate(feedStart)}, its feed start.`}</div>
            {/if}
            {#if linked && feedStart && !plain}
              <div class="row-meta">A day before {longDate(feedStart)}, its feed start, so the opening balance and the imports never count the same money.</div>
            {:else if linked && !plain}
              <div class="row-meta">The day its balance starts in the books, from a statement if you have one. Entries by hand on it come after this date. If a feed is linked later, it starts after them.</div>
            {:else}
              <div class="row-meta">The day its balance starts in the books. Entries on it should come after this date.</div>
            {/if}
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
              <span class="footer-actions">
                <button class="btn btn-ghost" type="button" disabled={busy} onclick={leave}>Cancel</button>
                <button
                  class="btn btn-default"
                  class:is-pending={busy}
                  type="button"
                  aria-disabled={canPost ? undefined : 'true'}
                  aria-describedby={hint ? 'ob-hint' : undefined}
                  onclick={post}>{busy ? 'Posting…' : correcting ? 'Post correction' : 'Post opening balance'}</button
                >
              </span>
            {/if}
          </div>
        </div>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
