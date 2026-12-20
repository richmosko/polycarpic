<script lang="ts">
  // The lines of a hand entry: every line the manager's, account, memo, debit and credit, with what each line does to its account under it.
  import { tick } from 'svelte';
  import CategoryPicker, { type PickerItem } from '../accounts/CategoryPicker.svelte';
  import { placeByPath, readParents } from '../accounts/picker';
  import Icon from '../shell/Icon.svelte';
  import NormalBadge from './NormalBadge.svelte';
  import ContraBadge from '../accounts/ContraBadge.svelte';
  import NothingFor from './NothingFor.svelte';
  import { outside } from './about';
  import { PICKER_FOOT } from './copy';
  import { daysNote, lineInFeedHelp } from './feed-days';
  import { badAmount, editLine, lineCents, sideOf, type EditLine } from '../transactions/edit';
  import { money } from '../transactions/money';
  import { balancingAmount, effectSentence, normalTail, lineDone, MAX_LINES, started, textProblem, TEXT_PROBLEM, totals } from './model';
  import type { EntryAccount } from './types';

  let {
    lines = $bindable(),
    accounts,
    unlisted,
    locked = false,
    refused,
    inFeed = null,
    changedFrom,
    original = [],
  }: {
    lines: EditLine[];
    /** The accounts the picker lists: those that take a hand entry. */
    accounts: EntryAccount[];
    /** Every other account, so a search can say why one is not listed. */
    unlisted: EntryAccount[];
    locked?: boolean;
    /** The line whose account the server refused, with the words under it. */
    refused?: { line: number; help: string } | null;
    /** A line whose account has a feed covering the entry's date: the words under it (DESIGN #je-line-in-feed). */
    inFeed?: { line: number; name: string; span: { start: string; end: string | null } } | null;
    /** Correct entry: the Journal ID the lines are compared with, and the lines to compare. */
    changedFrom?: string;
    original?: EditLine[];
  } = $props();

  const sum = $derived(totals(lines));
  const diff = $derived(sum.debit - sum.credit);
  const nothing = $derived(!lines.some(started));
  const full = $derived(lines.length >= MAX_LINES);
  const byId = $derived(new Map([...accounts, ...unlisted].map((a) => [a.id, a])));
  const listedIds = $derived(new Set(accounts.map((a) => a.id)));
  // `contra` stays null here on purpose: a contra account's badge takes the Dr/Cr marker's place at the option's end (the badge snippet);
  // setting it would draw a second badge after the name.
  const asItem = (a: EntryAccount): PickerItem => ({ id: a.id, number: a.number, name: a.name, path: a.path.split(' › ').slice(0, -1).join(' › ') || undefined, contra: null, parentId: a.parentId, ...placeByPath(a) });
  /** A line's account that no longer takes entries: it stays on the line, marked, until another is chosen. */
  const gone = (l: EditLine) => (l.account !== '' && !listedIds.has(l.account) ? (byId.get(l.account) ?? null) : null);
  const goneHelp = (a: EntryAccount) => (a.takes === 'inactive' ? 'Inactive: it takes no new entries. Choose another account.' : 'Can’t take entries by hand. Choose another account.');
  // The rows that take no postings are the tree's parents (K3): drawn, opened and closed, never chosen.
  const pickParents = $derived(readParents(unlisted));
  const items = $derived<PickerItem[]>(accounts.map((a) => ({ ...asItem(a), note: a.lockedAccount ? daysNote(a.feedRanges) : undefined })));

  let box = $state<HTMLElement | null>(null);
  /** "Debit and credit, in plain words" opens its own popover, as the other (i) icons do, so the dialog does not redraw (the Principal, POLY-222 walk). */
  let gloss = $state(false);
  let editing = $state<number[]>([]);

  const same = (a: EditLine, b: EditLine | undefined) => !!b && a.account === b.account && sideOf(a) === sideOf(b) && lineCents(a) === lineCents(b);
  const changed = (l: EditLine, i: number) => changedFrom !== undefined && !same(l, original[i]);
  const bad = (l: EditLine, n: number) => badAmount(l) || refused?.line === n || inFeed?.line === n || gone(l) !== null;
  const folded = (l: EditLine, i: number) => lineDone(l) && !bad(l, i + 1) && textProblem(l.memo, false) === null && !editing.includes(l.key);

  async function focusAccount(n: number) {
    await tick();
    box?.querySelector<HTMLElement>(`#ml-acct-${n}`)?.focus();
  }
  function add() {
    if (full || locked) return;
    const more = balancingAmount(lines);
    lines = [...lines, editLine('', '', more?.side ?? 'debit', more?.amount ?? '')];
    void focusAccount(lines.length);
  }
  function remove(i: number) {
    lines = lines.filter((_, at) => at !== i);
    void focusAccount(Math.max(i, 1));
  }
  function open(l: EditLine, n: number, focus = true) {
    if (!editing.includes(l.key)) editing = [...editing, l.key];
    if (focus) void focusAccount(n);
  }
  function leave(e: FocusEvent, l: EditLine) {
    const next = e.relatedTarget;
    const row = e.currentTarget as HTMLElement;
    if (next instanceof Node && row.contains(next)) return;
    // The fold waits out the tap that moved the focus: folding at once shifts the page between the press and the release, and the tap lands elsewhere.
    setTimeout(() => {
      if (!row.contains(document.activeElement)) editing = editing.filter((k) => k !== l.key);
    }, 300);
  }
</script>

<div class="ml-eyebrow-row">
  <span class="eyebrow cl-eyebrow" id="ml-title">Lines</span>
  {#if lines.length > 10}<span class="ml-count">{lines.length} of {MAX_LINES}</span>{/if}
</div>
<div class="ml-gloss">
  <button class="ml-gloss-btn" type="button" aria-expanded={gloss} aria-controls="ml-gloss-pop" onclick={() => (gloss = !gloss)}
    ><span class="icon icon-sm"><Icon name="info" class="" /></span>Debit and credit, in plain words</button
  >
  {#if gloss}
  <div class="ml-gloss-body" id="ml-gloss-pop" role="dialog" aria-label="Debit and credit, in plain words" use:outside={() => (gloss = false)}>
    <p>Every entry moves an amount between accounts, so each line is a <strong>debit</strong> or a <strong>credit</strong>, and the two sides must add up to the same total.</p>
    <ul>
      <li><strong>Debit</strong> raises what you own (cash, a boat) and what you spend, and lowers what you owe.</li>
      <li><strong>Credit</strong> raises what you owe (a loan), what you earn and the owners’ stake, and lowers what you own.</li>
    </ul>
    <p class="ml-gloss-nb">Each account carries its <strong>normal balance</strong>, Dr or Cr: the side that raises it. What you own and what you spend are Dr; what you owe, what you earn and the owners’ stake are Cr.</p>
    <p class="ml-gloss-nb">A <strong>contra account</strong> takes the opposite side of its class, so its balance comes off the class’s total. Its line says what happens to its own balance: “Accumulated depreciation, which offsets Assets, goes up by $500.00.”</p>
    <p>Each line says, under it, what it does to its account.</p>
  </div>
  {/if}
</div>

<div class="ml-box" bind:this={box}>
  <div class="ml-table" role="table" aria-labelledby="ml-title">
    <div class="ml-row ml-head" role="row">
      <span role="columnheader"><span class="sr-only">Line</span></span><span role="columnheader">Account</span><span role="columnheader">Line memo</span><span role="columnheader" class="ml-num"
        >Debit</span
      ><span role="columnheader" class="ml-num">Credit</span><span role="columnheader"><span class="sr-only">Remove</span></span>
    </div>
    {#each lines as line, i (line.key)}
      {@const n = i + 1}
      {@const acct = byId.get(line.account)}
      {@const amount = lineCents(line)}
      {@const side = sideOf(line)}
      {@const fold = folded(line, i)}
      {@const memoBad = textProblem(line.memo, false)}
      <div class="ml-row ml-own" class:is-folded={fold} role="row" data-line={n} onfocusin={() => open(line, n, false)} onfocusout={(e) => leave(e, line)}>
        <span role="cell" class="ml-label">Line {n}{#if changed(line, i)}<span class="ml-changed" title="Changed from {changedFrom}"><span class="sr-only">changed</span></span>{/if}</span>
        <span role="cell" class="ml-acct" data-label="Account">
          <CategoryPicker
            id="ml-acct-{n}"
            label="Account, line {n}"
            listLabel="Accounts"
            placeholder="Choose an account…"
            {items}
            parents={pickParents}
            inRow
            popClass="pk-row-pop mt-1 w-full"
            value={line.account === '' ? null : line.account}
            onchoose={(id) => (line.account = id ?? '')}
            disabled={locked}
            invalid={refused?.line === n || !!gone(line)}
            current={gone(line) ? asItem(gone(line)!) : null}
            searchHint="Search by name or number"
            why={PICKER_FOOT}
          >
            {#snippet empty(query)}<NothingFor {query} {unlisted} />{/snippet}
            {#snippet badge(it)}
              {@const a = byId.get(it.id)}
              {#if a?.contra}<ContraBadge side={a.normalSide} cls={a.class} />{:else if a}<NormalBadge side={a.normalSide} class="text-muted-foreground font-mono text-xs" title="Normal balance: {a.normalSide}" />{/if}
            {/snippet}
          </CategoryPicker>
        </span>
        <span role="cell" class="ml-memo" data-label="Line memo">
          <input class="input ml-input" aria-label="Line memo, line {n}" placeholder="Optional" disabled={locked} aria-invalid={memoBad ? 'true' : undefined} bind:value={line.memo} />
        </span>
        <span role="cell" class="ml-num" data-label="Debit">
          <input
            class="input ml-input ml-money"
            inputmode="decimal"
            aria-label="Debit, line {n}"
            aria-invalid={line.debit !== '' && badAmount(line) ? 'true' : undefined}
            disabled={locked}
            bind:value={line.debit}
            oninput={() => line.debit !== '' && (line.credit = '')}
          />
        </span>
        <span role="cell" class="ml-num" data-label="Credit">
          <input
            class="input ml-input ml-money"
            inputmode="decimal"
            aria-label="Credit, line {n}"
            aria-invalid={line.credit !== '' && badAmount(line) ? 'true' : undefined}
            disabled={locked}
            bind:value={line.credit}
            oninput={() => line.credit !== '' && (line.debit = '')}
          />
        </span>
        <span role="cell" class="ml-rm">
          {#if lines.length > 2 && !locked}
            <button class="icon-btn" type="button" aria-label="Remove line {n}" onclick={() => remove(i)}><span class="icon"><Icon name="x" class="" /></span></button>
          {/if}
        </span>
        <span role="cell" class="ml-fold">
          {#if acct && amount !== null}
            <button class="ml-fold-btn" type="button" aria-expanded={!fold} aria-label="Line {n}: {side === 'debit' ? 'Debit' : 'Credit'} {money(amount)}, {acct.number} {acct.name}. Edit" onclick={() => open(line, n)}>
              <span class="ml-fold-n">{n}</span>
              <abbr class="leg-side" title={side === 'debit' ? 'Debit' : 'Credit'}>{side === 'debit' ? 'DR' : 'CR'}</abbr>
              <span class="ml-fold-acct"><span class="combo-num mono">{acct.number}</span><span class="ml-fold-name">{acct.name}</span></span>
              <span class="ml-fold-amt mono">{money(amount)}</span>
              <span class="icon icon-sm"><Icon name="chevronDown" class="" /></span>
            </button>
          {/if}
        </span>
      </div>
      {#if acct && !gone(line)}
        <div class="ml-note ml-effect" class:is-folded={fold} role="row"
          ><span role="cell">Normal balance <NormalBadge side={acct.normalSide} />{normalTail(amount === null ? null : effectSentence(acct.class, side, acct.name, amount, { normalSide: acct.normalSide, contra: acct.contra }))}</span></div
        >
      {/if}
      {#if badAmount(line)}
        <div class="ml-note" role="row"><span role="cell">Enter an amount above $0.00, in dollars and cents.</span></div>
      {/if}
      {#if refused?.line === n}
        <div class="ml-note" role="row"><span role="cell">{refused.help}</span></div>
      {:else if gone(line)}
        <div class="ml-note ml-err" role="row"><span role="cell" class="cap-error">{goneHelp(gone(line)!)}</span></div>
      {:else if inFeed?.line === n}
        <div class="ml-note ml-err" role="row"><span role="cell" class="cap-error">{lineInFeedHelp(inFeed.name, inFeed.span)}</span></div>
      {/if}
      {#if memoBad}
        <div class="ml-note" role="row"><span role="cell">{TEXT_PROBLEM[memoBad]}</span></div>
      {/if}
    {/each}
  </div>
  <div class="ml-add-row">
    <button
      class="btn btn-ghost btn-sm ml-add"
      type="button"
      disabled={locked}
      aria-disabled={full ? 'true' : undefined}
      aria-describedby={full ? 'ml-max' : undefined}
      onclick={add}><span class="icon icon-sm"><Icon name="plus" class="" /></span>Add line</button
    >
    {#if full}<span class="ml-max" id="ml-max">An entry holds at most 50 lines.</span>{/if}
  </div>
  <div class="ml-row ml-total">
    <span class="ml-total-label">Total</span><span class="ml-num" data-label="Debits">{money(sum.debit)}</span><span class="ml-num" data-label="Credits">{money(sum.credit)}</span><span class="ml-rm"></span>
  </div>
  {#if nothing && diff === 0n}
    <div class="ml-diff" aria-live="polite">Debits and credits must add up to the same total.</div>
  {:else}
    <div class="ml-diff {diff === 0n ? 'is-balanced' : 'is-off'}" aria-live="polite">
      <span class="icon icon-sm"><Icon name={diff === 0n ? 'circle-check' : 'circle-x'} class="" /></span
      >{diff === 0n ? 'Debits equal credits' : `Difference ${money(diff)}: ${diff < 0n ? 'debits' : 'credits'} are ${money(diff)} short`}
    </div>
  {/if}
</div>

