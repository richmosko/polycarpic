<script lang="ts">
  // One bank transaction waiting for review.
  import Icon from '../shell/Icon.svelte';
  import AcctPath from './AcctPath.svelte';
  import { longDate, shortDate, sourceLine } from './format';
  import { cannotPost, notReady, openLabel, opposite, postLabel, rowName, rowNote, ruleTag } from './list';
  import { tagName } from '../accounts/copy';
  import { cents, signed } from './money';
  import { journalId } from './requests';
  import type { ReviewRow, Side } from './types';

  let {
    row,
    canPost,
    entity,
    selected,
    ontoggle,
    onopen,
    onpost,
    onuserule,
    entryHref,
  }: {
    row: ReviewRow;
    canPost: boolean;
    entity: string;
    selected: boolean;
    ontoggle: () => void;
    onopen: () => void;
    onpost: () => void;
    onuserule: () => void;
    /** Where a posted hand entry opens, for the adjustment this row looks like. */
    entryHref: (entryId: string) => string;
  } = $props();

  const amount = $derived(cents(row.amount));
  const saved = $derived(row.proposal.kind === 'saved' ? row.proposal : null);
  const split = $derived((saved?.lines.length ?? 0) > 1);
  const line = $derived(saved && !split ? (saved.lines[0] ?? null) : null);
  const side = $derived<Side>(line?.side ?? opposite(row.amount));
  const bank = $derived(row.proposal.kind === 'provider_category' ? row.proposal : null);
  const given = $derived(row.proposal.kind === 'rule' || row.proposal.kind === 'provider_category' ? row.proposal : null);
  const path = $derived(given ? given.path : (line?.path ?? null));
  // The tax treatment of the category shown, from the rule, the bank's mapping or the saved line.
  const tag = $derived(given ? given.taxTag : (line?.taxTag ?? null));
  const reason = $derived(
    row.proposal.kind === 'none' && row.proposal.quiet
      ? row.proposal.quiet.source === 'rule'
        ? 'No suggestion: the rule for this payee points to an inactive category.'
        : 'No suggestion: the bank’s category is mapped to an inactive category.'
      : row.bankCategory === null
      ? 'No suggestion: no rule for this payee, and the bank sent no category.'
      : 'No suggestion: no rule for this payee, and the bank’s category isn’t mapped yet.',
  );
  const note = $derived(rowNote(row, canPost));
  const blocked = $derived(cannotPost(row, entity));
  /** R10 from the review side: a live adjustment on this account of the same signed amount within a day. Advice only; Post stays available. */
  const match = $derived(row.adjustmentMatch);
  const matchHref = $derived(match ? entryHref(match.entryId) : '');
  /** A2: dated on or after a live opening balance that already counts it; the books refuse it, so it cannot be selected or posted. */
  const before = $derived(row.beforeOpening);
  /** POLY-220 V1: the row falls on a day its account keeps by hand: listed with why, no Review, no Post, never posted. */
  const held = $derived(row.held);
  const postable = $derived(canPost && before === null && held === null);
</script>

<div class="draft-row" class:is-selected={selected} data-row={row.rawTransactionId}>
  {#if postable}
    <input type="checkbox" class="pending-checkbox" aria-label="Select {rowName(row)}" checked={selected} onchange={ontoggle} />
  {:else if before || held}
    <input type="checkbox" class="pending-checkbox" aria-label="Select {rowName(row)}" disabled aria-describedby={held ? `held-${row.rawTransactionId}` : undefined} />
  {:else}
    <span class="draft-check-gap" aria-hidden="true"></span>
  {/if}
  <div class="draft-main">
    <div class="draft-title"><span class="draft-date">{shortDate(row.postedDate)}</span> · {row.payee}</div>
    <div class="row-source"><span class="icon"><Icon name="custodial" class="" /></span>{sourceLine(row.source)}</div>
  </div>
  <div class="draft-offset" class:is-missing={!split && path === null}>
    <div class="draft-offset-acct">
      {#if split}
        <span class="leg-side" aria-hidden="true"></span><span class="acct-path"><span class="acct-leaf">Split · {saved!.lines.length} lines</span></span>
      {:else}
        <abbr class="leg-side" title={side === 'debit' ? 'Debit' : 'Credit'}>{side === 'debit' ? 'DR' : 'CR'}</abbr>
        {#if path === null}<span class="draft-missing">No category yet</span>{:else}<AcctPath {path} />{/if}
      {/if}
    </div>
    {#if tag}<div class="row-meta acct-tag-line">{tagName(tag)}</div>{/if}
    {#if blocked}
      <div class="row-meta">{blocked}</div>
    {:else if bank}
      <div class="rule-tag source-line"><span class="icon"><Icon name="tag" class="" /></span>Suggested by the bank’s category</div>
    {:else if row.proposal.kind === 'rule' && row.rule}
      <div class="rule-tag"><span class="icon"><Icon name="zap" class="" /></span>{ruleTag(row.rule)}</div>
    {:else if saved && row.rule}
      <div class="rule-tag is-changed">
        <span class="icon"><Icon name="pencil" class="" /></span>Changed from rule ({row.rule.path}){#if canPost}{' · '}<button class="link-btn" type="button" onclick={onuserule}
            >Use rule’s account</button
          >{/if}
      </div>
    {:else if !split && path === null}
      <div class="row-meta">{reason}</div>
    {/if}
    {#if note}<div class="row-meta">{note}</div>{/if}
  </div>
  <div class="draft-amount {amount > 0n ? 'positive' : amount < 0n ? 'negative' : ''}">{signed(amount)}</div>
  <span class="draft-actions">
    {#if !held}<button
      class="btn btn-outline btn-sm draft-open"
      type="button"
      aria-haspopup="dialog"
      aria-label={openLabel(row, canPost ? 'Review' : 'View')}
      aria-disabled={before || held ? 'true' : undefined}
      aria-describedby={before ? `before-${row.rawTransactionId}` : held ? `held-${row.rawTransactionId}` : undefined}
      onclick={before || held ? undefined : onopen}
    >
      <span class="draft-open-text">{canPost ? 'Review' : 'View'}</span><span class="icon draft-open-chev"><Icon name="chevronRight" class="" /></span>
    </button>{/if}
    {#if postable && notReady(row) === null}
      <button class="btn btn-default btn-sm draft-post" type="button" aria-label={postLabel(row)} onclick={onpost}>Post</button>
    {/if}
  </span>
  {#if held}
    <div class="row-meta draft-mirror" role="status" id="held-{row.rawTransactionId}">
      <span class="icon"><Icon name="eye-off" class="" /></span>
      <span>
        {#if 'feedStart' in held}Dated before {row.source.accountName}’s feed start (the bank feed’s start date), {longDate(held.feedStart)}. Its entries for that day are kept by hand, so this isn’t offered for posting.{:else if 'feedEnd' in held}Dated after {row.source.accountName}’s feed ended, {longDate(held.feedEnd)}. Its entries for that day are kept by hand, so this isn’t offered for posting.{:else}{row.source.accountName} has no feed start (the bank feed’s start date). Its entries are kept by hand, so this isn’t offered for posting.{/if} <a class="je-link underline underline-offset-2" href="/custodial-accounts">Where its entries come from</a>
      </span>
    </div>
  {:else if before}
    <div class="je-dup-warning draft-mirror" role="status" id="before-{row.rawTransactionId}">
      <span class="icon"><Icon name="alert" class="" /></span>
      <span>Dated on or before this account’s opening balance, <span class="mono">{journalId(before.journalNumber)}</span> ({longDate(before.date)}), which already counts it, so it can’t post. To post it, use Correct entry on the opening balance with an earlier date.</span>
    </div>
  {:else if match}
    <div class="je-dup-warning draft-mirror" role="status">
      <span class="icon"><Icon name="alert" class="" /></span>
      <span>Looks like adjustment <a class="je-link" href={matchHref}>{journalId(match.journalNumber)}</a> · {shortDate(match.date)} · {signed(cents(match.amount))}</span>
    </div>
  {/if}
</div>
