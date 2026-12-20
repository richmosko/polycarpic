<script lang="ts">
  // Combine entries (POLY-223, DESIGN combine-entries.html): Correct entry's line editor over every selected entry's bank lines, locked and each naming
  // the entry it came from, with the originals' own lines netted per category. Combine disables itself before any await (SC7); no bank field is sent.
  import './transactions.css';
  import '../journal/journal.css';
  import './CorrectImportDialog.css';
  import './CombineDialog.css';
  import { Dialog } from 'bits-ui';
  import { tick, untrack } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import type { PickerItem } from '../accounts/CategoryPicker.svelte';
  import { ACCT_COPY } from '../accounts/copy';
  import { PICKER_FOOT } from '../journal/copy';
  import { sentLines, textProblem, TEXT_PROBLEM } from '../journal/model';
  import { sendCombine, type JournalAnswer } from '../journal/requests';
  import { aboutLead, addsText, bankLinesOf, bankSum, carriedLines, combineBody, combineRefusal, originalsOf, startDescription, subtitleParts, targetOf, ZERO_NOTE, type CombineRefusal } from './combine';
  import { linesCents } from './correct-import';
  import { badAmount, editLine, emptyLine, fingerprint, lineCents, sideOf, type EditLine } from './edit';
  import { longDate } from './format';
  import LineGrid from './LineGrid.svelte';
  import { fieldText, money, signed } from './money';
  import { journalId } from './requests';
  import type { PickerParent, PostableAccount, PostedRow } from './types';

  let {
    entityId,
    entity,
    selected,
    accounts,
    accountParents = [],
    onclose,
    ondone,
    returnFocus,
  }: {
    entityId: string;
    entity: string;
    /** Every Posted row of the selected entries (a grouped entry's rows all come). */
    selected: PostedRow[];
    /** The manager's postable accounts (ReviewList.accounts). */
    accounts: PostableAccount[];
    /** POLY-262 K3: the parents above the postable accounts that the picker draws and never offers. */
    accountParents?: PickerParent[];
    onclose: () => void;
    /** 201, or no answer at all (the list behind is read again), or a refusal that only a reload answers. */
    ondone: (r: { kind: 'combined'; answer: JournalAnswer } | { kind: 'unknown' } | { kind: 'reload' }) => void;
    returnFocus?: () => HTMLElement | null;
  } = $props();

  const originals = untrack(() => originalsOf(selected));
  const ids = originals.map((o) => journalId(o.journalNumber));
  const date = originals[0]!.postedDate;
  const bank = bankLinesOf(originals);
  const target = targetOf(bank);
  const zero = target === 0n;
  const parts = subtitleParts(originals, bank);
  const custodial = parts.accounts;
  const adds = addsText(ids, date, bank.length, zero && carriedLines(originals).length === 0);

  const start = untrack(() => {
    const carried = carriedLines(originals).map((l) => editLine(l.accountId, l.memo, l.side, fieldText(l.amount)));
    return { description: startDescription(selected, date), lines: carried.length === 0 && !zero ? [emptyLine()] : carried };
  });
  let description = $state(start.description);
  let lines = $state<EditLine[]>(start.lines);
  const baseline = untrack(() => fingerprint(description, lines));
  const original = untrack(() => lines.map((l) => ({ ...l })));

  let busy = $state(false);
  let cooling = $state(false);
  let refusal = $state<CombineRefusal | null>(null);
  let discarding = $state(false);
  let about = $state(false);
  let why = $state(false);
  /** Accounts the server refused since the dialog opened: the picker stops offering them. */
  let stale = $state<Set<string>>(new Set());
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
    const p = (path ?? '').split(' › ');
    return { id, number: number ?? '', name: p.at(-1) ?? '', path: p.slice(0, -1).join(' › ') || undefined, contra: contraOf(id), parentId: null };
  };
  /** The originals' own accounts, so a line keeps showing one the picker no longer lists. */
  const known = $derived([
    ...originals.flatMap((o) => o.lines.filter((l) => l.accountId).map((l) => asItem(l.accountId!, l.number, l.path))),
    ...accounts.filter((a) => stale.has(a.id)).map((a) => asItem(a.id, a.number, a.path)),
  ]);
  const nameOf = (id: string) => {
    const k = accounts.find((a) => a.id === id) ?? null;
    if (k) return `${k.number} ${k.path.split(' › ').at(-1)}`;
    const l = originals.flatMap((o) => o.lines).find((x) => x.accountId === id);
    return l ? `${l.number ?? ''} ${(l.path ?? '').split(' › ').at(-1)}`.trim() : 'That category';
  };

  const lineNo = (i: number) => bank.length + i + 1;
  /** A line whose category the picker no longer offers: marked, Combine disabled until another is chosen. */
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
    if (descProblem) return descProblem === 'empty' ? 'Enter a description to post.' : descProblem === 'long' ? 'Shorten the description to post.' : TEXT_PROBLEM[descProblem];
    if (lineProblem >= 0) {
      const l = lines[lineProblem]!;
      const n = lineNo(lineProblem);
      return l.account === '' ? `Choose a category for line ${n} to post.` : lineCents(l) === null ? `Enter an amount for line ${n} to post.` : `Fix the memo on line ${n} to post.`;
    }
    if (off !== 0n) return `The lines must add up to the bank’s ${money(target)}. Change an amount or add a line.`;
    return '';
  });
  const canPost = $derived(hint === '' && !locked && !cooling);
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
    const answer = await sendCombine(entityId, combineBody(originals, description, sentLines(lines)));
    if (answer.status === 401) return location.assign('/sign-in');
    if (answer.status === 201) return ondone({ kind: 'combined', answer });
    const r = combineRefusal(answer, { bankCount: bank.length, account: (n) => nameOf(lines[n - 1]?.account ?? '') });
    if (r.line) {
      const id = lines[r.line - bank.length - 1]?.account;
      if (id) stale = new Set(stale).add(id);
    }
    if (r.cool) {
      cooling = true;
      setTimeout(() => (cooling = false), 60_000);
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

  // Any edit clears a refusal the person can fix.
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
    content?.querySelector<HTMLElement>('#cb-desc')?.focus();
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
  /** A "return of capital" search says where it belongs (D6); any other empty search says nothing matches. */
  const CAPITAL = /return\s+of\s+cap/i;
</script>

{#snippet emptyPick(q: string)}
  {#if CAPITAL.test(q)}<span role="status">Nothing to choose for “{q}”. Return of capital lowers a holding’s cost basis, so it belongs on the brokerage account’s lots, which this correction can’t reach yet. Here you can split only between categories.</span>{:else}{ACCT_COPY.noMatch(q)}{/if}
{/snippet}

{#snippet whyInfo()}
  <button class="icon-btn ci-info" type="button" aria-label="Why the bank lines can’t change" aria-expanded={why} aria-controls="cb-why" onclick={() => ((why = !why), (about = false))}
    ><span class="icon icon-sm"><Icon name="info" class="" /></span></button
  >
  {#if why}
    <span class="ci-about ci-why-pop" id="cb-why" role="dialog" aria-label="Why the bank lines can’t change"
      ><span class="ci-p"
        >Each line is the bank’s record of one transaction: its account, amount, date and memo are what the bank sent. Combining only gathers them into one entry, so every account still matches the bank.</span
      ><span class="ci-p">If the bank’s own figure is wrong, record the difference with <a class="je-link" href="/custodial-accounts?entity={encodeURIComponent(entityId)}">Adjust balance</a> on Custodial Accounts.</span></span
    >
  {/if}
{/snippet}

{#snippet zeroNote()}{ZERO_NOTE}{/snippet}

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
        <div class="je-modal confirm-modal je-entry ci-dialog cb-dialog">
          <div class="je-modal-head">
            <Dialog.Title class="je-modal-title" id="dlg-title">Combine entries</Dialog.Title>
            <button class="icon-btn dialog-close" type="button" aria-label="Close" disabled={busy} onclick={cancel}><span class="icon"><Icon name="x" class="" /></span></button>
          </div>
          <Dialog.Description class="je-modal-subtitle">
            {parts.head} · <span class="cb-nw">{signed(bankSum(bank))}</span> · {custodial} ·
            <span class="cl-jid"
              >Combines {#each ids as id, i (id)}{#if i > 0}{i === ids.length - 1 ? ' and ' : ', '}{/if}<span class="mono">{id}</span>{/each}<button
                class="icon-btn ci-info"
                type="button"
                aria-label="About combining these entries"
                aria-expanded={about}
                aria-controls="cb-about"
                onclick={() => ((about = !about), (why = false))}><span class="icon icon-sm"><Icon name="info" class="" /></span></button
              ></span
            >
          </Dialog.Description>
          {#if about}
            <div class="ci-about" id="cb-about" role="dialog" aria-label="About combining these entries">
              <p>
                <strong>{aboutLead(ids.length)}</strong> A posted entry is never edited: each one you combine is reversed by a reversal (a reversing entry), and one combined entry (a correcting entry) takes their place, holding all
                their bank transactions. Each original is then marked Reversed and names the combined entry, and the combined entry names every original. Accountants also call this merging entries.
              </p>
              <p>The bank transactions move to the combined entry: each stays posted, keeps its account, amount and memo, and never returns to For review.</p>
            </div>
          {/if}
          {#if refusal}
            <div class="post-refusal" role="alert"><span class="icon icon-sm"><Icon name="circle-alert" class="" /></span><span><strong>{refusal.lead}</strong> {refusal.text}</span></div>
          {/if}
          <div class="cl-fields">
            <div class="field">
              <span class="field-label" id="cb-date-l">Date</span>
              <div class="input input-readonly" role="textbox" aria-readonly="true" aria-labelledby="cb-date-l"><span class="icon icon-sm"><Icon name="lock" class="" /></span>{longDate(date)}</div>
              <div class="row-meta">The bank date. The reversals and the combined entry post on it.</div>
            </div>
            <div class="field">
              <label for="cb-desc">Description{#if descChanged}<span class="ml-changed"><span class="sr-only">, changed</span></span>{/if}</label>
              <input class="input" id="cb-desc" bind:value={description} disabled={locked} aria-invalid={descProblem ? 'true' : undefined} aria-describedby={descProblem ? 'cb-desc-err' : undefined} />
              {#if descProblem}<div class="row-meta" id="cb-desc-err">{TEXT_PROBLEM[descProblem]}</div>{:else}<div class="row-meta">The combined entry’s description, in its popover. Each row on Posted keeps its bank’s payee.</div>{/if}
            </div>
          </div>

          <LineGrid
            parents={accountParents}
            rows={[]}
            {bank}
            bankNote={`Lines 1 ${bank.length === 2 ? 'and' : 'to'} ${bank.length} are from the bank, so their account, amount and date can’t change.`}
            bankInfo={whyInfo}
            bind:lines
            accounts={listed}
            editable={true}
            {locked}
            lineLabel="Category"
            {changed}
            {errors}
            {known}
            note={zero && lines.length === 0 ? zeroNote : undefined}
            noteClass="cb-zero-note"
            minLines={zero ? 0 : 1}
            pickerEmpty={emptyPick}
            pickerFoot={PICKER_FOOT}
            diffText={(d) => `Difference ${money(d)}: ${d < 0n ? 'debits' : 'credits'} are ${money(d)} short of the bank’s ${money(target)}`}
          />

          <div class="je-adds">
            <span class="eyebrow">Posting adds</span>
            <ol class="je-adds-list">
              <li><span class="icon icon-sm"><Icon name="rotate-ccw" class="" /></span><span>{adds[0]}</span></li>
              <li><span class="icon icon-sm"><Icon name="merge" class="" /></span><span>{adds[1]}</span></li>
              <li><span class="icon icon-sm"><Icon name="pen-line" class="" /></span><span>{adds[2]}</span></li>
            </ol>
          </div>

          {#if discarding}
            <div class="rule-remove je-discard" role="group" aria-labelledby="cb-dc-q">
              <p id="cb-dc-q"><strong>Discard this entry?</strong> Nothing has been posted. The lines you entered are not kept.</p>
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
                {#if !closeOnly}<span class="footer-hint" id="cb-hint">{hint}</span>{/if}
              </span>
              <span class="footer-actions">
                {#if closeOnly}
                  <button bind:this={closeButton} class="btn btn-default" type="button" onclick={leave}>Close</button>
                {:else}
                  <button class="btn btn-ghost" type="button" disabled={busy} onclick={cancel}>Cancel</button>
                  <button class="btn btn-default" class:is-pending={busy} type="button" aria-disabled={canPost ? undefined : 'true'} aria-describedby={hint ? 'cb-hint' : undefined} onclick={post}
                    >{busy ? 'Combining…' : 'Combine'}</button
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
