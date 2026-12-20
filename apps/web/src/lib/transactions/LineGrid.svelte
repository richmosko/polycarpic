<script lang="ts">
  // The lines grid: the bank's lines, locked and never controls, then the manager's own (editable, or text for a viewer).
  import { tick, type Snippet } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import AcctPath from './AcctPath.svelte';
  import { badAmount, emptyLine, MAX_LINES, totals, type EditLine } from './edit';
  import { cents, decimal, money } from './money';
  import CategoryPicker, { type PickerItem } from '../accounts/CategoryPicker.svelte';
  import { placeByPath, readParents } from '../accounts/picker';
  import type { PickerParent, PostableAccount, ReviewRow, Side } from './types';

  /** A locked line read from a posted entry (POLY-219 §5 `bankLines`); `from` names the entry it came from when several are combined (POLY-223). */
  type BankLine = { path: string; side: Side; amount: string; memo: string | null; from?: string };

  let {
    rows,
    lines = $bindable(),
    accounts,
    parents = [],
    editable,
    locked = false,
    paths = new Map<string, string>(),
    invalid = [],
    fixId,
    note,
    noteClass = '',
    after,
    bank,
    bankNote,
    bankInfo,
    lineLabel = 'Account',
    changed,
    errors,
    known = [],
    pickerEmpty,
    pickerFoot,
    diffText,
    minLines = 1,
  }: {
    rows: ReviewRow[];
    lines: EditLine[];
    accounts: PostableAccount[];
    /** POLY-262 K3: the parents above the postable accounts that the picker draws and never offers. */
    parents?: PickerParent[];
    editable: boolean;
    /** Fields shown but disabled: while a request runs, and after a refusal that only Close answers. */
    locked?: boolean;
    /** Account paths by id, for a reader with no account list. */
    paths?: Map<string, string>;
    /** Line numbers (as shown) whose account control is marked invalid. */
    invalid?: number[];
    fixId?: string;
    /** Under the manager's one line. */
    note?: Snippet;
    /** A class on the note's row (Combine's zero-sum note). */
    noteClass?: string;
    /** Under the lines. */
    after?: Snippet;
    /** Correcting a posted entry: its locked lines, shown instead of `rows`. */
    bank?: BankLine[];
    /** The words under the locked lines, and what follows them (the (i) and its popover). */
    bankNote?: string;
    bankInfo?: Snippet;
    /** The picker's name per line: "Category, line 2". */
    lineLabel?: string;
    /** A line (0-based among the manager's) that differs from the entry being corrected. */
    changed?: (i: number) => boolean;
    /** Words under a line's category, by line number as shown: the control is marked invalid. */
    errors?: Map<number, string>;
    /** Accounts a line may hold that the picker no longer lists. */
    known?: PickerItem[];
    pickerEmpty?: Snippet<[string]>;
    pickerFoot?: string;
    /** The difference line when the lines do not balance. */
    diffText?: (diff: bigint) => string;
    /** The fewest of the manager's lines a remove leaves: 0 when the bank lines balance each other (Combine's $0.00). */
    minLines?: number;
  } = $props();

  const bankSigned = (l: BankLine) => (l.side === 'debit' ? cents(l.amount) : -cents(l.amount));
  /** The locked lines' amounts, signed, debit positive. */
  const lockedAmounts = $derived(bank ? bank.map((l) => ({ amount: decimal(bankSigned(l)) })) : rows);
  const sum = $derived(totals(lockedAmounts, lines));
  const diff = $derived(sum.debit - sum.credit);
  const full = $derived(lines.length >= MAX_LINES);
  const number = (i: number) => (bank?.length ?? rows.length) + i + 1;

  let box = $state<HTMLElement | null>(null);
  /** Focus follows the line added, or the one before the line removed, so a keyboard user keeps their place. */
  async function focusLine(i: number) {
    await tick();
    box?.querySelector<HTMLElement>(`[data-line="${number(i)}"] [role="combobox"]`)?.focus();
  }
  function add() {
    if (full) return;
    lines = [...lines, emptyLine()];
    void focusLine(lines.length - 1);
  }
  function remove(i: number) {
    lines = lines.filter((_, at) => at !== i);
    void focusLine(Math.max(i - 1, 0));
  }
  /** A category's name is its path's last segment; the rest is the group path the picker shows under it. */
  const pickParents = $derived(readParents(parents));
  const pickItems = $derived<PickerItem[]>(
    accounts.map((a) => {
      const parts = a.path.split(' › ');
      return { id: a.id, number: a.number, name: parts.at(-1) ?? a.path, path: parts.slice(0, -1).join(' › ') || undefined, tag: a.taxTag, contra: a.contra ? { side: a.normalSide, cls: a.class } : null, parentId: a.parentId, ...placeByPath(a) };
    }),
  );
</script>

<span class="eyebrow cl-eyebrow" id="ml-title">Lines</span>
<div class="ml-box" bind:this={box}>
  <div class="ml-table" role="table" aria-labelledby="ml-title">
    <div class="ml-row ml-head" role="row">
      <span role="columnheader"><span class="sr-only">Line</span></span><span role="columnheader">Account</span><span role="columnheader">Line memo</span><span
        role="columnheader"
        class="ml-num">Debit</span
      ><span role="columnheader" class="ml-num">Credit</span><span role="columnheader"><span class="sr-only">Remove</span></span>
    </div>
    {#if bank}
      {#each bank as l, i (i)}
        <div class="ml-row is-bank" role="row">
          <span role="cell" class="ml-label"><span class="icon icon-sm"><Icon name="lock" class="" /></span>Line {i + 1}<span class="sr-only">, from the bank, locked</span></span>
          <span role="cell" class="ml-acct"><AcctPath path={l.path} short /></span>
          <span role="cell" class="ml-memo">{l.memo ?? ''}{#if l.from}<span class="cb-from">From <span class="mono">{l.from}</span></span>{/if}</span>
          <span role="cell" class="ml-num" data-label="Debit">{l.side === 'debit' ? money(cents(l.amount)) : ''}</span>
          <span role="cell" class="ml-num" data-label="Credit">{l.side === 'credit' ? money(cents(l.amount)) : ''}</span>
          <span role="cell" class="ml-rm"></span>
        </div>
      {/each}
    {:else}
      {#each rows as row, i (row.rawTransactionId)}
        {@const amount = cents(row.amount)}
        <div class="ml-row is-bank" role="row">
          <span role="cell" class="ml-label"><span class="icon icon-sm"><Icon name="lock" class="" /></span>Line {i + 1}</span>
          <span role="cell" class="ml-acct">{#if row.lockedAccount}<AcctPath path={row.lockedAccount.path} short />{:else if row.blocked === 'unmapped_account'}<span class="draft-missing">Not linked yet</span>{:else if row.blocked === 'card_account_missing'}<span class="text-muted-foreground">No liability account</span>{/if}</span>
          <span role="cell" class="ml-memo">{row.payee}</span>
          <span role="cell" class="ml-num" data-label="Debit">{amount >= 0n ? money(amount) : ''}</span>
          <span role="cell" class="ml-num" data-label="Credit">{amount < 0n ? money(amount) : ''}</span>
          <span role="cell" class="ml-rm"></span>
        </div>
      {/each}
    {/if}
    <div class="ml-note ml-bank-note" role="row">
      <span role="cell">{bankNote ?? (rows.length > 1 ? 'From the bank, one line per transaction, so they can’t be changed.' : 'From the bank, so it can’t be changed.')}{#if bankInfo}{@render bankInfo()}{/if}</span>
    </div>
    {#each lines as line, i (line.key)}
      {@const n = number(i)}
      {@const isChanged = changed?.(i) ?? false}
      <div class="ml-row" class:ml-own={bank !== undefined} class:is-changed={isChanged} role="row" data-line={n}>
        <span role="cell" class="ml-label">Line {n}{#if isChanged}<span class="ml-changed"><span class="sr-only">, changed</span></span>{/if}</span>
        {#if editable}
          <span role="cell" class="ml-acct" data-label={lineLabel}>
            <CategoryPicker
              id="ml-acct-{n}"
              label="{lineLabel}, line {n}"
              items={pickItems}
              parents={pickParents}
              inRow
              popClass="pk-row-pop mt-1 w-full"
              value={line.account === '' ? null : line.account}
              current={known.find((k) => k.id === line.account) ?? null}
              onchoose={(id) => (line.account = id ?? '')}
              disabled={locked}
              invalid={invalid.includes(n) || errors?.has(n)}
              describedby={errors?.has(n) ? `ml-err-${n}` : invalid.includes(n) ? fixId : undefined}
              empty={pickerEmpty}
              why={pickerFoot}
            />
          </span>
          <span role="cell" class="ml-memo" data-label="Line memo">
            <input class="input ml-input" aria-label="Line memo, line {n}" placeholder="Optional" disabled={locked} bind:value={line.memo} />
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
            {#if lines.length > minLines && !locked}
              <button class="icon-btn" type="button" aria-label="Remove line {n}" onclick={() => remove(i)}><span class="icon"><Icon name="x" class="" /></span></button>
            {/if}
          </span>
        {:else}
          <span role="cell" class="ml-acct">{#if paths.get(line.account)}<AcctPath path={paths.get(line.account)!} />{:else}<span class="draft-missing">No category yet</span>{/if}</span>
          <span role="cell" class="ml-memo">{line.memo}</span>
          <span role="cell" class="ml-num" data-label="Debit">{line.debit ? `$${line.debit}` : ''}</span>
          <span role="cell" class="ml-num" data-label="Credit">{line.credit ? `$${line.credit}` : ''}</span>
          <span role="cell" class="ml-rm"></span>
        {/if}
      </div>
      {#if errors?.has(n)}
        <div class="ml-note ml-err" role="row"><span role="cell" class="cap-error" id="ml-err-{n}">{errors.get(n)}</span></div>
      {/if}
      {#if editable && badAmount(line)}
        <div class="ml-note" role="row"><span role="cell">Enter an amount above $0.00, in dollars and cents.</span></div>
      {/if}
    {/each}
    {#if note}<div class="ml-note {noteClass}" role="row"><span role="cell">{@render note()}</span></div>{/if}
  </div>
  {#if editable}
    <div class="ml-add-row">
      <button
        class="btn btn-ghost btn-sm ml-add"
        type="button"
        disabled={locked}
        aria-disabled={full ? 'true' : undefined}
        aria-describedby={full ? 'ml-full' : undefined}
        onclick={add}><span class="icon icon-sm"><Icon name="plus" class="" /></span>Add line</button
      >
      {#if full}<span class="row-meta" id="ml-full">An entry holds at most 50 of your lines.</span>{/if}
    </div>
  {/if}
  {#if after}<div class="ml-after">{@render after()}</div>{/if}
  <div class="ml-row ml-total">
    <span class="ml-total-label">Total</span><span class="ml-num" data-label="Debits">{money(sum.debit)}</span><span class="ml-num" data-label="Credits">{money(sum.credit)}</span><span
      class="ml-rm"
    ></span>
  </div>
  <div class="ml-diff {diff === 0n ? 'is-balanced' : 'is-off'}" aria-live="polite">
    <span class="icon icon-sm"><Icon name={diff === 0n ? 'circle-check' : 'circle-x'} class="" /></span
    >{diff === 0n ? 'Debits equal credits' : diffText ? diffText(diff) : `Difference ${money(diff)}: ${diff < 0n ? 'debits' : 'credits'} are ${money(diff)} short`}
  </div>
</div>
