<script lang="ts">
  // New journal entry, and Correct entry (the same dialog): a balanced hand entry of 2 to 50 lines. Posting disables itself before any await (SC7).
  import '../transactions/transactions.css';
  import './journal.css';
  import '../transactions/CorrectImportDialog.css';
  import { aboutText, outside } from './about';
  import { Dialog } from 'bits-ui';
  import { tick, untrack } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import { editLine, emptyLine, fingerprint, type EditLine } from '../transactions/edit';
  import { money } from '../transactions/money';
  import { shortDate } from '../transactions/format';
  import { coveredSpan, dateError, dateHelp, entryCap, feedHint } from './feed-days';
  import { journalId } from '../transactions/requests';
  import EntryLines from './EntryLines.svelte';
  import { balanceText, linesOf, localToday, offered, readiness, sentLines, textProblem, TEXT_PROBLEM } from './model';
  import { refusalOf, type JournalRefusal } from './refusals';
  import { sendCorrection, sendEntry, type JournalAnswer, type Summary } from './requests';
  import type { EntryAccount, EntryTakes, ManualRow } from './types';

  let {
    entityId,
    entity,
    accounts,
    original = null,
    startAccount = null,
    onclose,
    ondone,
    returnFocus,
  }: {
    entityId: string;
    entity: string;
    accounts: EntryAccount[];
    /** Set for Correct entry: the live entry being corrected. */
    original?: ManualRow | null;
    /** New journal entry from an account's menu: line 1 holds it. */
    startAccount?: string | null;
    onclose: () => void;
    /** The request was answered 201, or not answered at all (the list behind is read again). */
    ondone: (r: { kind: 'posted' | 'corrected'; answer: JournalAnswer; summary: Summary } | { kind: 'unknown' } | { kind: 'reload' }) => void;
    returnFocus?: () => HTMLElement | null;
  } = $props();

  const correcting = $derived(original !== null);
  const today = localToday();
  const jid = $derived(original ? journalId(original.journalNumber) : '');

  /** A new entry from a fed card opens on the last day the account takes by hand, not on today, which its feed covers. */
  const firstDay = (): string => {
    const c = startAccount ? entryCap(accounts.find((a) => a.id === startAccount)?.feedRanges ?? []) : null;
    return c && c < today ? c : today;
  };
  const start = untrack(() => ({
    date: original ? original.postedDate : firstDay(),
    description: original ? original.description : '',
    lines: original ? linesOf(original.lines) : [editLine(startAccount ?? '', '', 'debit', ''), emptyLine()],
  }));
  let date = $state(start.date);
  let description = $state(start.description);
  let lines = $state<EditLine[]>(start.lines);
  const baseline = untrack(() => fingerprint(`${date}|${description}`, lines));
  const original_lines = untrack(() => lines.map((l) => ({ ...l })));

  let busy = $state(false);
  /** The (i) after "Corrects JE-n" is open (D12). */
  let about = $state(false);
  let refusal = $state<JournalRefusal | null>(null);
  let discarding = $state(false);
  /** An account the server refused: the picker stops offering it. */
  let stale = $state<Map<string, EntryTakes>>(new Map());
  let working = false;

  const listed = $derived(offered(accounts).filter((a) => !stale.has(a.id)));
  const unlisted = $derived([...accounts.filter((a) => a.takes !== 'yes'), ...offered(accounts).filter((a) => stale.has(a.id)).map((a) => ({ ...a, takes: stale.get(a.id)! }))]);
  /** POLY-220 H1: the first line whose account has a feed covering the date; the entry cannot post until the date or the account changes. */
  const inFeed = $derived.by(() => {
    for (let i = 0; i < lines.length; i++) {
      const a = accounts.find((x) => x.id === lines[i]!.account);
      const span = a && date !== '' ? coveredSpan(a.feedRanges, date) : null;
      if (a && span) return { line: i + 1, name: `${a.number} ${a.name}`, span };
    }
    return null;
  });
  const startRanges = $derived(accounts.find((a) => a.id === startAccount)?.feedRanges ?? []);
  const cap = $derived.by(() => {
    const c = entryCap(startRanges);
    return c && c < today ? c : today;
  });
  const startName = $derived.by(() => {
    const a = accounts.find((x) => x.id === startAccount);
    return a ? `${a.name}` : '';
  });
  const check = $derived(readiness({ date, description, lines }, today, new Set(listed.map((a) => a.id))));
  const moved = $derived(fingerprint(`${date}|${description}`, lines) !== baseline);
  const entered = $derived(moved || (!correcting && lines.some((l) => l.account !== '' || l.debit !== '' || l.credit !== '' || l.memo !== '')));
  const closeOnly = $derived(refusal?.closeOnly === true);
  const locked = $derived(busy || closeOnly);
  const canPost = $derived(check.ready && !inFeed && !refusal?.hint && !locked && (!correcting || moved));
  const hint = $derived(refusal?.hint ? refusal.hint : inFeed && date <= today ? feedHint(inFeed.span, startAccount && inFeed.line === 1 ? null : inFeed.line) : !check.ready ? check.hint : correcting && !moved ? 'Change a line, the date or the description to post a correction.' : '');
  const balance = $derived(balanceText(check));
  const descriptionProblem = $derived(textProblem(description, false));

  const label = (n: number) => {
    const a = accounts.find((x) => x.id === lines[n - 1]?.account);
    return a ? `${a.number} ${a.name}` : 'That account';
  };

  async function post() {
    if (working || !canPost) return;
    // Before any await: a second click or Enter finds the flag set (SC7).
    working = true;
    busy = true;
    refusal = null;
    const body = { kind: 'entry' as const, postingDate: date, description, lines: sentLines(lines) };
    const answer = original ? await sendCorrection(entityId, original.entryId, body) : await sendEntry(entityId, body);
    if (answer.status === 401) return location.assign('/sign-in');
    if (answer.status === 201) {
      ondone({ kind: original ? 'corrected' : 'posted', answer, summary: { text: description, amount: money(check.debit) } satisfies Summary });
      return;
    }
    const r = refusalOf(answer, { entity, mode: original ? 'correct' : 'entry', account: label, journalId: jid, hadFeed: (accounts.find((x) => x.id === lines[(answer.line ?? 1) - 1]?.account)?.feedRanges.length ?? 0) > 0 });
    if (r.line) {
      const id = lines[r.line - 1]?.account;
      if (id) stale = new Map(stale).set(id, answer.code === 'inactive_account' ? 'inactive' : 'kept');
    }
    refusal = r;
    busy = false;
    working = false;
    if (r.unknown) ondone({ kind: 'unknown' });
  }

  function cancel() {
    if (busy) return;
    if (entered && !closeOnly) discarding = true;
    else leave();
  }
  function leave() {
    if (refusal?.reloads) ondone({ kind: 'reload' });
    else onclose();
  }

  // Any edit clears a refusal the person can fix.
  let last = untrack(() => baseline);
  $effect(() => {
    const now = fingerprint(`${date}|${description}`, lines);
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
    const target = correcting ? '#je-desc' : startAccount ? '#je-desc' : '#ml-acct-1';
    content?.querySelector<HTMLElement>(target)?.focus();
  }
  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    void post();
  }
</script>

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
        if (about) about = false;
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
            <Dialog.Title class="je-modal-title" id="dlg-title">{correcting ? 'Correct entry' : 'New journal entry'}</Dialog.Title>
            <button class="icon-btn dialog-close" type="button" aria-label="Close" disabled={busy} onclick={cancel}><span class="icon"><Icon name="x" class="" /></span></button>
          </div>
          <Dialog.Description class="je-modal-subtitle">
            {#if original}Manual journal entry · {shortDate(original.postedDate)} · posted by {original.postedBy.kind === 'member' ? original.postedBy.name : original.postedBy.kind === 'former' ? 'A former member' : 'A manager'} ·
              <span class="cl-jid">Corrects {jid}<button class="icon-btn ci-info" type="button" aria-label="About correcting {jid}" aria-expanded={about} aria-controls="ci-about" onclick={() => (about = !about)}><span class="icon icon-sm"><Icon name="info" class="" /></span></button></span>{:else}In {entity}’s books · <span class="cl-jid">Journal ID assigned at posting</span>{/if}
          </Dialog.Description>
          {#if refusal}
            <div class="post-refusal" role="alert"><span class="icon icon-sm"><Icon name="circle-alert" class="" /></span><span><strong>{refusal.lead}</strong> {refusal.text}</span></div>
          {/if}
          {#if original && about}
            <div class="ci-about" id="ci-about" role="dialog" aria-label="About correcting {jid}" use:outside={() => (about = false)}>
              <p><strong>{jid} stays in the books.</strong> {aboutText(jid, 'entry')}</p>
            </div>
          {/if}
          <div class="cl-fields">
            <div class="field">
              <label for="je-date">Date</label>
              <input class="input" id="je-date" type="date" bind:value={date} max={cap} disabled={locked} aria-invalid={(inFeed && inFeed.line === 1 && startAccount) || refusal?.feedStart ? 'true' : undefined} />
              {#if date === ''}
                <div class="row-meta">Choose a date.</div>
              {:else if date > today}
                <div class="row-meta">Choose today or an earlier date.</div>
              {:else if inFeed && startAccount && inFeed.line === 1}
                <div class="cap-error">{dateError(inFeed.name, inFeed.span)}</div>
              {:else if refusal?.feedStart && refusal.asOfHelp}
                <div class="cap-error">{refusal.asOfHelp}</div>
              {:else}
                <div class="row-meta">{#if cap < today && startRanges.length > 0}{dateHelp(startName, startRanges.find((r) => r.end === null)!.start)}{:else}The day it happened. Entries list by this date.{/if}</div>
              {/if}
            </div>
            <div class="field">
              <label for="je-desc">Description</label>
              <input
                class="input"
                id="je-desc"
                bind:value={description}
                disabled={locked}
                aria-invalid={descriptionProblem ? 'true' : undefined}
                aria-describedby={descriptionProblem ? 'je-desc-err' : undefined}
              />
              {#if descriptionProblem}<div class="row-meta" id="je-desc-err">{TEXT_PROBLEM[descriptionProblem]}</div>{/if}
            </div>
          </div>

          <EntryLines
            bind:lines
            accounts={listed}
            {unlisted}
            {locked}
            inFeed={inFeed && !(startAccount && inFeed.line === 1) ? inFeed : null}
            refused={refusal?.line ? { line: refusal.line, help: refusal.lineHelp ?? '' } : null}
            changedFrom={original ? jid : undefined}
            original={original_lines}
          />

          {#if original}
            <div class="je-adds">
              <span class="eyebrow">Posting adds</span>
              <ol class="je-adds-list">
                <li><span class="icon icon-sm"><Icon name="rotate-ccw" class="" /></span><span>A reversal of {jid}, dated {shortDate(original.postedDate)}: its lines with debit and credit swapped.</span></li>
                <li><span class="icon icon-sm"><Icon name="pen-line" class="" /></span><span>This corrected entry, dated as above.</span></li>
              </ol>
            </div>
          {/if}

          {#if discarding}
            <div class="rule-remove je-discard" role="group" aria-labelledby="dc-q">
              <p id="dc-q"><strong>Discard this entry?</strong> Nothing has been posted. The lines you entered are not kept.</p>
              <div class="rule-remove-actions">
                <button class="btn btn-outline btn-sm" type="button" onclick={() => (discarding = false)}>Keep editing</button>
                <button class="btn btn-destructive-outline btn-sm" type="button" onclick={onclose}>Discard</button>
              </div>
            </div>
          {:else}
            <div class="je-modal-footer">
              {#if closeOnly}
                <button bind:this={closeButton} class="btn btn-default" type="button" onclick={leave}>Close</button>
              {:else}
                <span class="footer-status">
                  <span class="footer-balance" class:is-balanced={balance.tone === 'balanced'} class:is-off={balance.tone === 'off'}>
                    {#if balance.tone !== 'quiet'}<span class="icon icon-sm"><Icon name={balance.tone === 'balanced' ? 'circle-check' : 'circle-x'} class="" /></span>{/if}{balance.text}
                  </span>
                  <span class="footer-hint" id="je-hint">{hint}</span>
                </span>
                <span class="footer-actions">
                  <button class="btn btn-ghost" type="button" disabled={busy} onclick={cancel}>Cancel</button>
                  <button
                    class="btn btn-default"
                    class:is-pending={busy}
                    type="button"
                    aria-disabled={canPost ? undefined : 'true'}
                    aria-describedby={hint ? 'je-hint' : undefined}
                    onclick={post}>{busy ? 'Posting…' : correcting ? 'Post correction' : 'Post entry'}</button
                  >
                </span>
              {/if}
            </div>
          {/if}
        </div>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
