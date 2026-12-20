<script lang="ts">
  // Ungroup entry (POLY-222, DESIGN ungroup-entry.html): the entry's bank lines, each with the new entry it goes to, then one block per new entry with its
  // description and one category. Posting disables itself before any await (SC7). Nothing about a bank line is sent but which transactions go together.
  import './transactions.css';
  import '../journal/journal.css';
  import './CorrectImportDialog.css';
  import './UngroupDialog.css';
  import { Dialog } from 'bits-ui';
  import { tick, untrack } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import CategoryPicker, { type PickerItem } from '../accounts/CategoryPicker.svelte';
  import { placeByPath, readParents } from '../accounts/picker';
  import { ACCT_COPY } from '../accounts/copy';
  import { PICKER_FOOT } from '../journal/copy';
  import { textProblem, TEXT_PROBLEM } from '../journal/model';
  import { sendUngroup, type JournalAnswer } from '../journal/requests';
  import AcctPath from './AcctPath.svelte';
  import { bankCents } from './correct-import';
  import { longDate, shortDate } from './format';
  import { cents, money, signed } from './money';
  import { journalId } from './requests';
  import type { PickerParent, PostableAccount, PostedBy, PostedRow } from './types';
  import {
    addsText,
    bankNote,
    entryLegs,
    entryMeta,
    footerText,
    payeesOf,
    startCategory,
    startDescription,
    SUSPENSE_NOTE,
    ugEntries,
    ugLines,
    ungroupBody,
    ungroupRefusal,
    zeroText,
    type UngroupRefusal,
  } from './ungroup';

  let {
    entityId,
    entity,
    row,
    rows,
    accounts,
    accountParents = [],
    onclose,
    ondone,
    returnFocus,
  }: {
    entityId: string;
    entity: string;
    /** The Posted row the dialog opened from; the entry opens whole from any of its rows. */
    row: PostedRow;
    /** Posted's imported rows: the entry's own are paired with its bank lines. */
    rows: readonly PostedRow[];
    /** The manager's postable accounts (ReviewList.accounts). */
    accounts: PostableAccount[];
    /** POLY-262 K3: the parents above the postable accounts that the picker draws and never offers. */
    accountParents?: PickerParent[];
    onclose: () => void;
    /** 201, no answer at all (the list behind is read again), or a refusal only a reload answers. */
    ondone: (r: { kind: 'ungrouped'; answer: JournalAnswer } | { kind: 'unknown' } | { kind: 'reload' }) => void;
    returnFocus?: () => HTMLElement | null;
  } = $props();

  const jid = $derived(journalId(row.journalNumber));
  const transfer = $derived(row.correctable === 'transfer');
  const custodial = $derived(row.source.accountName);
  const who = (by: PostedBy) => (by.kind === 'member' ? by.name : by.kind === 'former' ? 'a former member' : 'a manager');

  const lines = untrack(() => ugLines(row, rows));
  const n = lines.length;
  const suspense = untrack(() => startCategory(accounts));
  /** Line i goes to entry `to[i]`; the dialog opens with each line in its own entry (D3). */
  let to = $state<number[]>(lines.map((_, i) => i + 1));
  /** Per entry number (1..n): the description as typed (null: still the rule's), and the category, Suspense until chosen. */
  let typed = $state<(string | null)[]>(lines.map(() => null));
  let category = $state<string[]>(lines.map(() => suspense));

  const entries = $derived(ugEntries(lines, to));
  const description = (k: number) => {
    const t = typed[k - 1];
    if (t !== null && t !== undefined) return t;
    const e = entries.find((x) => x.k === k);
    return e ? startDescription(payeesOf(e, rows), row.postedDate) : '';
  };

  let busy = $state(false);
  let cooling = $state(false);
  let refusal = $state<UngroupRefusal | null>(null);
  let about = $state(false);
  let why = $state(false);
  let working = false;
  /** Accounts the server refused since the dialog opened: the picker stops offering them. */
  let stale = $state<Set<string>>(new Set());

  const listed = $derived(accounts.filter((a) => !stale.has(a.id)));
  const listedIds = $derived(new Set(listed.map((a) => a.id)));
  const pickItems = $derived<PickerItem[]>(
    listed.map((a) => {
      const parts = a.path.split(' › ');
      return { id: a.id, number: a.number, name: parts.at(-1) ?? a.path, path: parts.slice(0, -1).join(' › ') || undefined, tag: a.taxTag, contra: a.contra ? { side: a.normalSide, cls: a.class } : null, parentId: a.parentId, ...placeByPath(a) };
    }),
  );
  const asItem = (id: string, number: string | null, path: string | null): PickerItem => {
    const parts = (path ?? '').split(' › ');
    const a = accounts.find((x) => x.id === id);
    return { id, number: number ?? '', name: parts.at(-1) ?? '', path: parts.slice(0, -1).join(' › ') || undefined, contra: a?.contra ? { side: a.normalSide, cls: a.class } : null, parentId: null };
  };
  /** Accounts refused since the dialog opened, so an entry keeps showing a category the picker no longer lists. */
  const known = $derived(accounts.filter((a) => stale.has(a.id)).map((a) => asItem(a.id, a.number, a.path)));
  const nameOf = (id: string) => {
    const k = accounts.find((a) => a.id === id);
    return k ? `${k.number} ${k.path.split(' › ').at(-1)}` : 'That category';
  };

  /** An entry whose category the server refused since the dialog opened, with the words under it. */
  const categoryError = (k: number): string | null => {
    if (refusal?.entry === k && refusal.entryHelp) return refusal.entryHelp;
    const id = category[k - 1] ?? '';
    if (id !== '' && !listedIds.has(id)) return `Inactive: ${nameOf(id)} takes no new entries. Choose another category.`;
    return null;
  };
  const zero = $derived(entries.filter((e) => e.sum === 0n));
  const closeOnly = $derived(refusal?.closeOnly === true);
  const locked = $derived(busy || closeOnly);
  const hint = $derived.by(() => {
    if (entries.length < 2) return 'Put the bank transactions in at least two entries to ungroup.';
    if (zero.length) return 'An entry can’t add up to $0.00. Move a line to another entry.';
    if (entries.some((e) => categoryError(e.k))) return 'Choose a category that takes entries for each entry.';
    const noCat = entries.find((e) => (category[e.k - 1] ?? '') === '');
    if (noCat) return `Choose a category for entry ${noCat.k} to ungroup.`;
    if (entries.some((e) => textProblem(description(e.k), true))) return 'Fix the description to post.';
    return '';
  });
  const canPost = $derived(hint === '' && !locked && !cooling);

  async function post() {
    if (working || !canPost) return;
    // Before any await: a second click or Enter finds the flag set (SC7).
    working = true;
    busy = true;
    refusal = null;
    const sent = entries;
    const answer = await sendUngroup(entityId, row.entryId, ungroupBody(sent, (k) => ({ description: description(k), accountId: category[k - 1] ?? '' })));
    if (answer.status === 401) return location.assign('/sign-in');
    if (answer.status === 201) return ondone({ kind: 'ungrouped', answer });
    const r = ungroupRefusal(answer, { entity, journalId: jid, entryOf: (g) => sent[g - 1]?.k ?? g, category: (k) => nameOf(category[k - 1] ?? '') });
    if (r.entry) {
      const id = category[r.entry - 1];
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
    leave();
  }
  function leave() {
    if (refusal?.reloads) ondone({ kind: 'reload' });
    else onclose();
  }

  // Any change clears a refusal the person can fix.
  const print = () => JSON.stringify([to, typed, category]);
  let last = untrack(print);
  $effect(() => {
    const now = print();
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
    content?.querySelector<HTMLElement>('.ug-select')?.focus();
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
  const countWord = (k: number) => WORDS[k - 2] ?? String(k);
  const changedCategory = (k: number) => (category[k - 1] ?? '') !== suspense;
  const changedDescription = (k: number) => typed[k - 1] !== null && typed[k - 1] !== undefined;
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
        if (about || why) about = why = false;
        else cancel();
      }}
      onCloseAutoFocus={(e) => {
        const back = returnFocus?.();
        if (!back?.isConnected) return;
        e.preventDefault();
        back.focus();
      }}
      {onkeydown}
    >
      <div class="modal-layer">
        <div class="je-modal confirm-modal je-entry ci-dialog ug-dialog">
          <div class="je-modal-head">
            <Dialog.Title class="je-modal-title" id="dlg-title">Ungroup entry</Dialog.Title>
            <button class="icon-btn dialog-close" type="button" aria-label="Close" disabled={busy} onclick={cancel}><span class="icon"><Icon name="x" class="" /></span></button>
          </div>
          <Dialog.Description class="je-modal-subtitle">
            {#if transfer}
              {@const own = rows.filter((r) => r.entryId === row.entryId)}
              {@const out = own.find((r) => cents(r.amount) < 0n)?.source.accountName ?? row.bankLines.find((l) => l.side === 'credit')?.path.split(' › ').at(-1)}
              {@const into = own.find((r) => cents(r.amount) > 0n)?.source.accountName ?? row.bankLines.find((l) => l.side === 'debit')?.path.split(' › ').at(-1)}
              Imported · {shortDate(row.postedDate)} · matched transfer · <span class="nowrap">{money(lines[0]?.signed ?? 0n)}</span> · {out} to {into} · posted by {who(row.postedBy)} ·
            {:else}
              Imported · {shortDate(row.postedDate)} · {#if row.description.trim()}{row.description} ·{/if} {n} bank transactions grouped · <span class="nowrap">{signed(bankCents(row))}</span> · {custodial} · posted by {who(row.postedBy)} ·
            {/if}
            <span class="cl-jid"
              >Ungroups {jid}<button class="icon-btn ci-info" type="button" aria-label="About ungrouping {jid}" aria-expanded={about} aria-controls="ci-about" onclick={() => ((about = !about), (why = false))}
                ><span class="icon icon-sm"><Icon name="info" class="" /></span></button
              ></span
            >
          </Dialog.Description>
          {#if about}
            <div class="ci-about" id="ci-about" role="dialog" aria-label="About ungrouping {jid}">
              <p>
                <strong>{jid} stays in the books.</strong> A posted entry is never edited: it is reversed by a reversal (a reversing entry) and replaced by the new entries (correcting entries), one for each group of bank transactions you choose. {jid} is then marked Reversed, and each new entry shows where it came from.
              </p>
              <p>The {countWord(n)} bank transactions move to the new entries: each stays posted, keeps its account, amount and memo, and never returns to For review.</p>
            </div>
          {/if}
          {#if refusal}
            <div class="post-refusal" role="alert"><span class="icon icon-sm"><Icon name="circle-alert" class="" /></span><span><strong>{refusal.lead}</strong> {refusal.text}</span></div>
          {/if}
          <div class="cl-fields">
            <div class="field">
              <span class="field-label" id="ug-date-l">Date</span>
              <div class="input input-readonly" role="textbox" aria-readonly="true" aria-labelledby="ug-date-l"><span class="icon icon-sm"><Icon name="lock" class="" /></span>{longDate(row.postedDate)}</div>
              <div class="row-meta">The bank date. The reversal and every new entry post on it.</div>
            </div>
          </div>

          <span class="eyebrow cl-eyebrow" id="ug-bank-t">Bank transactions</span>
          <div class="ml-box ug-bank">
            <div class="ug-table" role="table" aria-labelledby="ug-bank-t">
              <div class="ug-row ug-head" role="row">
                <span role="columnheader"><span class="sr-only">Line</span></span><span role="columnheader">Account</span><span role="columnheader">Bank memo</span><span role="columnheader" class="ml-num"
                  >Amount</span
                ><span role="columnheader">New entry</span>
              </div>
              {#each lines as l, i (l.n)}
                <div class="ug-row is-bank" role="row">
                  <span role="cell" class="ml-label"><span class="icon icon-sm"><Icon name="lock" class="" /></span>Line {l.n}<span class="sr-only">, from the bank, locked</span></span>
                  <span role="cell" class="ug-acct"><AcctPath path={l.path} short /></span>
                  <span role="cell" class="ml-memo ug-memo">{l.memo ?? ''}</span>
                  <span role="cell" class="ml-num ug-amt draft-amount {l.signed > 0n ? 'positive' : 'negative'}">{signed(l.signed)}</span>
                  <span role="cell" class="ug-to"
                    ><select class="select ug-select" id="ug-to-{l.n}" aria-label="New entry for line {l.n}, {signed(l.signed)}" bind:value={to[i]} disabled={locked}>
                      {#each lines as _, k (k)}<option value={k + 1}>Entry {k + 1}</option>{/each}
                    </select></span
                  >
                </div>
              {/each}
              <div class="ml-note ml-bank-note ug-note" role="row">
                <span role="cell"
                  >{bankNote(n)}<button class="icon-btn ci-info" type="button" aria-label="Why the bank lines can’t change" aria-expanded={why} aria-controls="ci-why-ug" onclick={() => ((why = !why), (about = false))}
                    ><span class="icon icon-sm"><Icon name="info" class="" /></span></button
                  >{#if why}<span class="ci-about ci-why-pop" id="ci-why-ug" role="dialog" aria-label="Why the bank lines can’t change"
                      ><span class="ci-p"
                        >Each line is the bank’s record of one transaction: its account, amount, date and memo are what the bank sent. Ungrouping only chooses which new entry each line belongs to, so every account still matches the bank.</span
                      ><span class="ci-p">If the bank’s own figure is wrong, record the difference with <a class="je-link" href="/custodial-accounts?entity={encodeURIComponent(entityId)}">Adjust balance</a> on Custodial Accounts.</span></span
                    >{/if}</span
                >
              </div>
            </div>
          </div>

          <span class="eyebrow cl-eyebrow">New entries</span>
          <div class="ug-entries">
            {#each entries as e (e.k)}
              {@const err = categoryError(e.k)}
              {@const isZero = e.sum === 0n}
              {@const descProblem = textProblem(description(e.k), true)}
              <section class="ug-entry" class:is-invalid={isZero} aria-labelledby="ug-e-{e.k}" aria-describedby={isZero ? `ug-z-${e.k}` : undefined}>
                <div class="ug-entry-head"><span class="ug-entry-name" id="ug-e-{e.k}">Entry {e.k}</span><span class="ug-entry-meta">{entryMeta(e)}</span></div>
                <div class="ug-entry-fields">
                  <div class="field">
                    <label for="ug-d-{e.k}">Description{#if changedDescription(e.k)}<span class="ml-changed" title="Changed from {jid}"><span class="sr-only">, changed</span></span>{/if}</label>
                    <input
                      class="input"
                      id="ug-d-{e.k}"
                      value={description(e.k)}
                      oninput={(ev) => (typed[e.k - 1] = ev.currentTarget.value)}
                      disabled={locked}
                      aria-invalid={descProblem ? 'true' : undefined}
                      aria-describedby={descProblem ? `ug-d-${e.k}-err` : undefined}
                    />
                    {#if descProblem}<div class="cap-error" id="ug-d-{e.k}-err">{TEXT_PROBLEM[descProblem]}</div>{/if}
                  </div>
                  <div class="field">
                    <span class="field-label" id="ug-c-{e.k}-l">Category{#if changedCategory(e.k)}<span class="ml-changed" title="Changed from {jid}"><span class="sr-only">, changed</span></span>{/if}</span>
                    <CategoryPicker
                      parents={readParents(accountParents)}
                      id="ug-c-{e.k}"
                      label="Category, entry {e.k}"
                      items={pickItems}
                      value={category[e.k - 1] === '' ? null : (category[e.k - 1] ?? null)}
                      current={known.find((x) => x.id === category[e.k - 1]) ?? null}
                      onchoose={(id) => (category[e.k - 1] = id ?? '')}
                      disabled={locked}
                      invalid={err !== null}
                      describedby={err ? `ug-c-${e.k}-err` : undefined}
                      empty={emptyPick}
                      why={PICKER_FOOT}
                    />
                    {#if err}<div class="cap-error" id="ug-c-{e.k}-err">{err}</div>{/if}
                  </div>
                </div>
                {#if suspense !== '' && category[e.k - 1] === suspense}<p class="ug-entry-note">{SUSPENSE_NOTE}</p>{/if}
                <div class="ug-entry-legs">
                  {#if isZero}
                    <span class="cap-error ug-zero" id="ug-z-{e.k}"><span class="icon icon-sm"><Icon name="circle-alert" class="" /></span>{zeroText(e)}</span>
                  {:else}
                    {#each entryLegs(e, category[e.k - 1] ? nameOf(category[e.k - 1]!) : '') as leg, j (j)}
                      <span><abbr class="leg-side" title={leg.side === 'debit' ? 'Debit' : 'Credit'}>{leg.side === 'debit' ? 'DR' : 'CR'}</abbr> {leg.text}</span>
                    {/each}
                    <span class="ug-bal"><span class="icon icon-sm"><Icon name="circle-check" class="" /></span>Balances on its own</span>
                  {/if}
                </div>
              </section>
            {/each}
          </div>

          <div class="je-adds">
            <span class="eyebrow">Posting adds</span>
            <ol class="je-adds-list">
              <li><span class="icon icon-sm"><Icon name="rotate-ccw" class="" /></span><span>A reversal of {jid}, dated {shortDate(row.postedDate)}: its lines with debit and credit swapped.</span></li>
              <li><span class="icon icon-sm"><Icon name="ungroup" class="" /></span><span>{addsText(entries)}</span></li>
              <li>
                <span class="icon icon-sm"><Icon name="pen-line" class="" /></span><span>Each bank transaction moves to its new entry and stays posted; {n === 2 ? 'neither returns' : 'none returns'} to For review.</span>
              </li>
            </ol>
          </div>

          <div class="je-modal-footer">
            <span class="footer-status">
              <span class="footer-balance" class:is-balanced={entries.length >= 2}><span class="icon icon-sm"><Icon name="ungroup" class="" /></span>{footerText(entries, lines)}</span>
              {#if !closeOnly}<span class="footer-hint" id="ug-hint">{hint}</span>{/if}
            </span>
            <span class="footer-actions">
              {#if closeOnly}
                <button bind:this={closeButton} class="btn btn-default" type="button" onclick={leave}>Close</button>
              {:else}
                <button class="btn btn-ghost" type="button" disabled={busy} onclick={cancel}>Cancel</button>
                <button
                  class="btn btn-default"
                  class:is-pending={busy}
                  type="button"
                  aria-disabled={canPost ? undefined : 'true'}
                  aria-describedby={hint ? 'ug-hint' : undefined}
                  disabled={busy}
                  onclick={post}>{busy ? 'Posting…' : 'Ungroup'}</button
                >
              {/if}
            </span>
          </div>
        </div>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

{#snippet emptyPick(q: string)}{ACCT_COPY.noMatch(q)}{/snippet}
