<script lang="ts">
  // Adjust balance: a reconciliation adjustment on a linked account, two lines (DESIGN § Entries on linked accounts; ruling R3 to R5). Posting disables itself before any await.
  // The advisory duplicate check runs once per field commit or Post press, never per keystroke (SC10).
  import '../transactions/transactions.css';
  import './journal.css';
  import '../transactions/CorrectImportDialog.css';
  import { aboutText, outside } from './about';
  import { goto } from '$app/navigation';
  import { Dialog } from 'bits-ui';
  import { tick, untrack } from 'svelte';
  import CategoryPicker, { type PickerItem } from '../accounts/CategoryPicker.svelte';
  import { placeByPath, readParents } from '../accounts/picker';
  import Icon from '../shell/Icon.svelte';
  import AcctPath from '../transactions/AcctPath.svelte';
  import { longDate, shortDate } from '../transactions/format';
  import { journalId } from '../transactions/requests';
  import { fieldText, cents as centsOf, decimal, money, signed, typedCents } from '../transactions/money';
  import { maskOf } from '../custodial/display';
  import { adjustEffect, adjustmentFields, adjustReadiness, adjustSides, adjustToastAmount, candidateAmount, directionCards, reasonProblem, stagedCaution } from './adjust';
  import { ADJUST_PICKER_FOOT } from './copy';
  import { dateOk, localToday, offered, splitAmount } from './model';
  import NormalBadge from './NormalBadge.svelte';
  import ContraBadge from '../accounts/ContraBadge.svelte';
  import NothingFor from './NothingFor.svelte';
  import { refusalOf, type JournalRefusal } from './refusals';
  import { sendCorrection, sendDuplicates, sendEntry, type Direction, type JournalAnswer, type Summary } from './requests';
  import { ADJUSTMENTS_KEY, type DuplicateCandidate, type EntryAccount, type LinkedTarget, type ManualRow } from './types';

  let {
    entityId,
    entity,
    target,
    accounts,
    original = null,
    onclose,
    ondone,
    returnFocus,
  }: {
    entityId: string;
    entity: string;
    target: LinkedTarget;
    /** Every account the entity's picker reads: those that take a hand entry, and the others with the reason, so 3200 can lead the list. */
    accounts: EntryAccount[];
    /** Set for Correct entry: the live adjustment being corrected. The linked account stays; everything else may change. */
    original?: ManualRow | null;
    onclose: () => void;
    ondone: (r: { kind: 'posted' | 'corrected'; answer: JournalAnswer; summary: Summary } | { kind: 'unknown' } | { kind: 'reload' }) => void;
    returnFocus?: () => HTMLElement | null;
  } = $props();

  const today = localToday();
  const correcting = $derived(original !== null);
  const jid = $derived(original ? journalId(original.journalNumber) : '');
  const from = untrack(() => (original ? adjustmentFields(original, target.account.normalSide) : null));
  const card = $derived(target.accountType === 'credit_card');
  const brokerage = $derived(target.accountType === 'brokerage');
  const cards = $derived(directionCards(target));
  const mask = $derived(maskOf(target.last4));

  const usual = $derived(accounts.find((a) => a.systemKey === ADJUSTMENTS_KEY) ?? null);
  const listed = $derived([...(usual ? [usual] : []), ...offered(accounts).filter((a) => a.id !== usual?.id)]);
  const unlisted = $derived(accounts.filter((a) => !listed.some((l) => l.id === a.id)));
  // `contra` stays null here on purpose: a contra account's badge takes the Dr/Cr marker's place at the option's end (the badge snippet);
  // setting it would draw a second badge after the name.
  const items = $derived<PickerItem[]>(listed.map((a) => ({ id: a.id, number: a.number, name: a.name, path: a.path.split(' › ').slice(0, -1).join(' › ') || undefined, contra: null, parentId: a.parentId, ...placeByPath(a) })));

  const start = untrack(() => ({ direction: from?.direction ?? null, amount: original ? fieldText(original.amount) : '', date: original ? original.postedDate : today, reason: original ? original.description : '', otherId: from?.offsetAccountId ?? usual?.id ?? '' }));
  let direction = $state<Direction | null>(start.direction);
  let amount = $state(start.amount);
  let date = $state(start.date);
  let reason = $state(start.reason);
  let otherId = $state<string>(start.otherId);
  let busy = $state(false);
  /** The (i) after "Corrects JE-n" is open (D12). */
  let about = $state(false);
  let refusal = $state<JournalRefusal | null>(null);
  /** A refused Other side: the picker stops offering it. */
  let refusedOther = $state<string | null>(null);
  let tried = $state(false);
  let working = false;

  const other = $derived(listed.find((a) => a.id === otherId) ?? null);
  const usualChosen = $derived(other !== null && other.id === usual?.id);
  const cents = $derived(typedCents(amount));
  const badAmount = $derived(amount.trim() !== '' && cents === null);
  /** The first imported day: an adjustment is dated on or after it. A before_feed refusal moves it. */
  let feedStart = $state(untrack(() => target.feedStart));
  const dateBefore = $derived(feedStart !== null && date !== '' && date < feedStart);
  const ready = $derived(adjustReadiness({ direction, amount, date, reason }, today, feedStart));
  const closeOnly = $derived(refusal?.closeOnly === true);
  const locked = $derived(busy || closeOnly);
  const reasonText = $derived(reasonProblem(reason));
  // An empty reason is an error only once Post was tried or the field was left: a fresh dialog shows none.
  const reasonShown = $derived(reasonText !== null && (reason.trim() !== '' || tried) ? reasonText : null);
  const sides = $derived(direction === null ? null : adjustSides(target.account.normalSide, direction));
  const effectText = $derived(adjustEffect(target, direction, cents));
  const shown = $derived(cents === null ? '—' : money(cents));
  const otherOk = $derived(other !== null && other.id !== refusedOther);
  const moved = $derived(direction !== start.direction || amount !== start.amount || date !== start.date || reason !== start.reason || otherId !== start.otherId);
  const canPost = $derived(ready.ready && otherOk && !locked && (!correcting || moved));
  const hint = $derived(!ready.ready ? ready.hint : !otherOk ? 'Choose an account for the other side to post.' : correcting && !moved ? 'Change the direction, amount, other side, date or reason to post a correction.' : '');
  const accountLine = $derived(`${target.account.number} ${target.account.name}`);
  const sideTag = (s: 'linked' | 'other') => (sides === null ? { side: '—', title: 'Choose a direction first' } : sides[s] === 'debit' ? { side: 'DR', title: 'Debit' } : { side: 'CR', title: 'Credit' });

  // The duplicate check: one request per commit of Date, direction or Amount, or per Post press when none has run for these values.
  let dup = $state<{ key: string; candidate: DuplicateCandidate | null } | null>(null);
  const key = $derived(`${direction}|${date}|${cents}`);
  const candidate = $derived(dup && dup.key === key ? dup.candidate : null);
  let checking = 0;
  async function check(): Promise<DuplicateCandidate | null> {
    if (direction === null || cents === null || !dateOk(date, today)) return null;
    const asked = key;
    const n = ++checking;
    const found = await sendDuplicates(entityId, target.custodialId, { date, direction, amount: decimal(cents) });
    if (n !== checking) return dup?.key === asked ? dup.candidate : null;
    const nearest = found[0] ?? null;
    dup = { key: asked, candidate: nearest };
    return nearest;
  }

  async function post(confirmed = false) {
    if (working) return;
    tried = true;
    if (!canPost || direction === null || cents === null) return;
    // Before any await: a second click or Enter finds the flag set (SC7).
    working = true;
    busy = true;
    refusal = null;
    if (!correcting && !confirmed && dup?.key !== key && (await check())) {
      busy = false;
      working = false;
      return;
    }
    const fields = { kind: 'adjustment' as const, direction, amount: decimal(cents), postingDate: date, reason, offsetAccountId: usualChosen ? null : otherId };
    const answer = original ? await sendCorrection(entityId, original.entryId, fields) : await sendEntry(entityId, { ...fields, custodialAccountId: target.custodialId });
    if (answer.status === 401) return location.assign('/sign-in');
    if (answer.status === 201) {
      ondone({ kind: correcting ? 'corrected' : 'posted', answer, summary: { text: target.custodialName, amount: adjustToastAmount(target, direction, cents) } satisfies Summary });
      return;
    }
    const r = refusalOf(answer, { entity, mode: correcting ? 'adjust-correct' : 'adjust', journalId: jid, account: (n) => (n === 2 ? `${other?.number ?? ''} ${other?.name ?? 'That account'}` : accountLine), custodial: target.custodialName });
    if (r.line === 2 && otherId) refusedOther = otherId;
    if (r.feedStart) feedStart = r.feedStart;
    refusal = r;
    busy = false;
    working = false;
    if (r.unknown) ondone({ kind: 'unknown' });
  }

  /** Match to that transaction instead, Open that entry: the adjustment is discarded and Transactions opens the row's review dialog or the entry's popover. */
  const go = (q: Record<string, string>) => void goto(`/transactions?${new URLSearchParams({ entity: entityId, ...q })}`);

  function leave() {
    if (busy) return;
    if (refusal?.reloads) ondone({ kind: 'reload' });
    else onclose();
  }
  // Any edit clears a refusal the person can fix.
  $effect(() => {
    void [direction, amount, date, reason, otherId];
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
    if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement) || e.target.type === 'radio') return;
    e.preventDefault();
    void post();
  }
  const staged = $derived(target.staged && target.staged.count > 0 ? target.staged : null);
  const caution = $derived(staged?.first ? stagedCaution(staged.count, target.custodialName, staged.first) : null);
  const candidateWhere = $derived(candidate ? (candidate.status === 'review' ? 'For review' : `Posted as ${candidate.journalNumber ? journalId(candidate.journalNumber) : 'an entry'}`) : '');
</script>

<Dialog.Root open={true} onOpenChange={(o) => !o && leave()}>
  <Dialog.Portal>
    <Dialog.Content
      bind:ref={content}
      class="txn txn-dialog"
      aria-busy={busy ? 'true' : undefined}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        content?.querySelector<HTMLElement>('input[type="radio"]')?.focus();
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
        <div class="je-modal conn-dialog je-opening je-linked ci-dialog">
          <div class="je-modal-head">
            <Dialog.Title class="je-modal-title" id="dlg-title">{correcting ? 'Correct adjustment' : 'Adjust balance'}</Dialog.Title>
            <button class="icon-btn dialog-close" type="button" aria-label="Close" disabled={busy} onclick={leave}><span class="icon"><Icon name="x" class="" /></span></button>
          </div>
          <Dialog.Description class="je-modal-subtitle">
            {#if original}
              Reconciliation adjustment · {shortDate(original.postedDate)} · posted by {original.postedBy.kind === 'member' ? original.postedBy.name : original.postedBy.kind === 'former' ? 'A former member' : 'A manager'} · <span class="cl-jid">Corrects {jid}<button class="icon-btn ci-info" type="button" aria-label="About correcting {jid}" aria-expanded={about} aria-controls="ci-about" onclick={() => (about = !about)}><span class="icon icon-sm"><Icon name="info" class="" /></span></button></span>
            {:else}
              <span class="combo-num mono">{target.account.number}</span> {target.account.name} · {target.custodialName}{mask ? ` ${mask}` : ''}{target.institution ? `, ${target.institution}` : ''} ·
              <span class="lk-term">a reconciliation adjustment</span>
            {/if}
          </Dialog.Description>
          {#if original && about}
            <div class="ci-about" id="ci-about" role="dialog" aria-label="About correcting {jid}" use:outside={() => (about = false)}>
              <p><strong>{jid} stays in the books.</strong> {aboutText(jid, 'adjustment')}</p>
            </div>
          {/if}
          {#if refusal}
            <div class="post-refusal" role="alert"><span class="icon icon-sm"><Icon name="circle-alert" class="" /></span><span><strong>{refusal.lead}</strong> {refusal.text}</span></div>
          {/if}
          {#if brokerage}
            <p class="ob-gloss lk-scope"><span class="icon icon-sm"><Icon name="info" class="" /></span><span>This changes the brokerage’s <strong>cash</strong> only. Its holdings come with their lots, which import from {target.institution}.</span></p>
          {/if}
          {#if caution && !correcting}
            <div class="je-dup-warning" role="status">
              <span class="icon"><Icon name="alert" class="" /></span>
              <span
                ><strong>{caution.lead}</strong>
                {caution.body}
                <a class="je-link" href="/transactions" onclick={() => onclose()}>{caution.link}</a></span
              >
            </div>
          {/if}

          <div class="field">
            <span class="field-label" id="adj-dir-l">Change</span>
            <div class="treatment" role="radiogroup" aria-labelledby="adj-dir-l">
              {#each cards as c (c.value)}
                <label class="treatment-option" class:is-selected={direction === c.value}>
                  <input type="radio" name="adj-dir" value={c.value} checked={direction === c.value} disabled={locked} onchange={() => ((direction = c.value), void check())} />
                  <span class="treatment-text"><strong>{c.title}</strong><span>{c.text}</span></span>
                </label>
              {/each}
            </div>
          </div>

          <div class="field">
            <label for="adj-amt">Amount{#if correcting && amount !== start.amount}<span class="ml-changed" title="Changed from {jid}"><span class="sr-only">, changed</span></span>{/if}</label>
            <input
              class="input ml-money ob-amt"
              id="adj-amt"
              inputmode="decimal"
              bind:value={amount}
              disabled={locked}
              aria-invalid={badAmount ? 'true' : undefined}
              aria-describedby={badAmount ? 'adj-amt-err adj-amt-help' : 'adj-amt-help'}
              onchange={() => void check()}
            />
            {#if badAmount}<div class="cap-error" id="adj-amt-err">Enter an amount above $0.00, in dollars and cents.</div>{/if}
            <div class="row-meta" id="adj-amt-help">The difference to plug, in dollars and cents.</div>
            <div class="ob-side" aria-live="polite">
              <span class="nb-lead">Normal balance <NormalBadge side={target.account.normalSide} /></span>{#each [splitAmount(effectText)] as p}{#if p}{' · '}{p[0]}<strong class="mono">{p[1]}</strong>{p[2]}{:else if effectText}{' · '}{effectText}{/if}{/each}
            </div>
          </div>

          <div class="field">
            <label for="adj-other">Other side{#if correcting && otherId !== start.otherId}<span class="ml-changed" title="Changed from {jid}"><span class="sr-only">, changed</span></span>{/if}</label>
            <CategoryPicker
              parents={readParents(unlisted)}
              id="adj-other"
              label="Other side"
              listLabel="Accounts"
              placeholder="Choose an account…"
              {items}
              leadId={usual?.id ?? null}
              value={otherId === '' ? null : otherId}
              onchoose={(id) => ((otherId = id ?? ''), (refusedOther = null))}
              disabled={locked}
              invalid={refusedOther !== null && refusedOther === otherId}
              describedby="adj-other-help"
              searchHint="Search by name or number"
              why={ADJUST_PICKER_FOOT}
            >
              {#snippet empty(query)}<NothingFor {query} {unlisted} />{/snippet}
              {#snippet badge(it)}
                {@const a = listed.find((x) => x.id === it.id)}
                {#if a?.contra}<ContraBadge side={a.normalSide} cls={a.class} />{:else if a}<NormalBadge side={a.normalSide} class="text-muted-foreground font-mono text-xs" title="Normal balance: {a.normalSide}" />{/if}
              {/snippet}
            </CategoryPicker>
            <div class="row-meta" id="adj-other-help">Line 2 of the entry. Reconciliation adjustments unless you know where the difference belongs, for example interest or a fee the feed missed.</div>
          </div>

          <div class="field">
            <label for="adj-date">Date{#if correcting && date !== start.date}<span class="ml-changed" title="Changed from {jid}"><span class="sr-only">, changed</span></span>{/if}</label>
            <input class="input" id="adj-date" type="date" bind:value={date} min={feedStart ?? undefined} max={today} disabled={locked} aria-invalid={dateBefore || refusal?.feedStart ? 'true' : undefined} aria-describedby={dateBefore || refusal?.feedStart ? 'adj-date-help adj-date-err' : 'adj-date-help'} onchange={() => void check()} />
            {#if dateBefore || refusal?.feedStart}<div class="cap-error" id="adj-date-err">{feedStart ? `Choose a date on or after ${longDate(feedStart)}.` : ''}</div>{/if}
            <div class="row-meta" id="adj-date-help">The day the difference arose, if you know it; otherwise today.{#if feedStart}{' '}From {longDate(feedStart)}, its feed start: a difference before then belongs in the opening balance or in entries by hand.{/if}</div>
          </div>

          <div class="field">
            <label for="adj-reason">Reason{#if correcting && reason !== start.reason}<span class="ml-changed" title="Changed from {jid}"><span class="sr-only">, changed</span></span>{/if}</label>
            <textarea
              class="input"
              id="adj-reason"
              rows="2"
              bind:value={reason}
              disabled={locked}
              aria-invalid={reasonShown ? 'true' : undefined}
              aria-describedby={reasonShown ? 'adj-reason-help adj-reason-err' : 'adj-reason-help'}
            ></textarea>
            {#if reasonShown}<div class="cap-error" id="adj-reason-err">{reasonShown}</div>{/if}
            <div class="row-meta" id="adj-reason-help">Why the books need it, for whoever reads them later. It is the entry’s description: on Posted under the row’s name, and in its history.</div>
          </div>

          <span class="eyebrow cl-eyebrow">This posts one entry</span>
          <div class="cl-grid">
            <div class="cl-row">
              <span class="cl-label">Line 1</span>
              <abbr class="leg-side" title={sideTag('linked').title}>{sideTag('linked').side}</abbr>
              <span class="cl-acct"><AcctPath path={target.account.path} /></span>
              <span class="cl-amt" class:cl-amt-pending={cents === null}>{shown}</span>
            </div>
            <div class="cl-row">
              <span class="cl-label">Line 2</span>
              <abbr class="leg-side" title={sideTag('other').title}>{sideTag('other').side}</abbr>
              <span class="cl-acct">{#if other}<AcctPath path={other.path} />{:else}<span class="text-muted-foreground">Choose an account</span>{/if}</span>
              <span class="cl-amt" class:cl-amt-pending={cents === null}>{shown}</span>
            </div>
          </div>
          {#if usualChosen && usual}
            <p class="ob-gloss">
              <span class="icon icon-sm"><Icon name="info" class="" /></span><span
                ><strong><span class="mono">{usual.number}</span> {usual.name}</strong> is an equity account the books keep for differences between a feed and its account. A difference no one can explain is neither spending nor
                income, so it changes the owners’ stake, and every adjustment adds up in one place.</span
              >
            </p>
          {/if}

          <div class="je-modal-footer">
            {#if closeOnly}
              <button bind:this={closeButton} class="btn btn-default" type="button" onclick={leave}>Close</button>
            {:else}
              {#if candidate && direction !== null && !correcting}
                <div class="je-dup-warning lk-foot-warn" role="status">
                  <span class="icon"><Icon name="alert" class="" /></span>
                  <span
                    >Looks like <strong>{shortDate(candidate.date)} · {candidate.payee} {candidateAmount(candidate)}</strong> on {target.custodialName}, {candidateWhere}. An entry by hand and the import would count
                    the same money twice.</span
                  >
                </div>
              {/if}
              <span class="footer-hint" id="adj-hint">{candidate && !correcting ? '' : hint}</span>
              <span class="footer-actions">
              <button class="btn btn-ghost" type="button" disabled={busy} onclick={leave}>Cancel</button>
              {#if candidate && !correcting}
                <button class="btn btn-outline" type="button" class:is-pending={busy} disabled={busy} onclick={() => post(true)}>{busy ? 'Posting…' : 'Post anyway'}</button>
                {#if candidate.status === 'review'}
                  <button class="btn btn-default" type="button" onclick={() => go({ review: candidate.rawTransactionId })}>Match to that transaction instead</button>
                {:else if candidate.entryId}
                  <button class="btn btn-default" type="button" onclick={() => go({ entry: candidate.entryId! })}>Open that entry</button>
                {/if}
              {:else}
                <button
                  class="btn btn-default"
                  class:is-pending={busy}
                  type="button"
                  aria-disabled={canPost ? undefined : 'true'}
                  aria-describedby={hint ? 'adj-hint' : undefined}
                  onclick={() => post()}>{busy ? 'Posting…' : correcting ? 'Post correction' : 'Post adjustment'}</button
                >
              {/if}
              </span>
            {/if}
          </div>
        </div>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
