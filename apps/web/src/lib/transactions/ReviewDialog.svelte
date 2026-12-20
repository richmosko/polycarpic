<script lang="ts">
  // The one review surface (DESIGN § Reviewing and posting imported drafts): one transaction, or a group of them; a viewer reads it.
  import { memoProblem } from '@poly/posting/checks';
  import { Dialog } from 'bits-ui';
  import { tick, untrack } from 'svelte';
  import { tagName } from '../accounts/copy';
  import Icon from '../shell/Icon.svelte';
  import { fingerprint, managerLines, openingLines, openingMemo, ruleLine } from './edit';
  import { dateTime, longDate, shortDate } from './format';
  import { gatesFor, postHint } from './gates';
  import LineGrid from './LineGrid.svelte';
  import { ruleName } from './list';
  import { cents, signed } from './money';
  import type { Refusal } from './refusals';
  import type { PickerParent, PostableAccount, ReviewRow, Submit } from './types';

  let {
    rows,
    entity,
    role,
    accounts,
    accountParents = [],
    waiting,
    busy,
    refusal,
    onclose,
    onsave,
    onpost,
    onremoverule,
    rulesHref,
    onedit,
    returnFocus,
  }: {
    /** One row, or a group's rows in the order of its bank lines. */
    rows: ReviewRow[];
    entity: string;
    role: 'viewer' | 'manager' | 'owner';
    accounts: PostableAccount[];
    /** POLY-262 K3: the parents above the postable accounts that the picker draws and never offers. */
    accountParents?: PickerParent[];
    /** Every loaded row waiting for review, for what removing a rule will touch. */
    waiting: ReviewRow[];
    busy: 'posting' | 'saving' | 'removing' | null;
    refusal: Refusal | null;
    onclose: () => void;
    onsave: (s: Submit) => void;
    onpost: (s: Submit) => void;
    onremoverule: () => void;
    /** Where the bank-category mapping is changed: Transactions › Rules, Bank categories. */
    rulesHref: string;
    /** The person changed something: a refusal they can fix goes away. */
    onedit: () => void;
    returnFocus?: () => HTMLElement | null;
  } = $props();

  const canPost = $derived(role !== 'viewer');
  const first = $derived(rows[0]!);
  const quiet = $derived(first.proposal.kind === 'none' ? first.proposal.quiet : null);
  const group = $derived(rows.length > 1);
  const saved = $derived(first.proposal.kind === 'saved' ? first.proposal : null);
  const rule = $derived(group ? null : first.rule);
  /** The mapping that filled the line, when the bank's category did (never in a group). */
  const bank = $derived(!group && first.proposal.kind === 'provider_category' ? first.proposal : null);

  // The opening state is read once: a reload under the open dialog never overwrites what the person typed.
  let lines = $state(untrack(() => openingLines(rows)));
  let memo = $state(untrack(() => openingMemo(rows, shortDate(rows[0]!.postedDate))));
  const opening = untrack(() => fingerprint(memo, lines));
  let createRule = $state(false);
  let confirmingRemove = $state(false);

  const one = $derived(!group && lines.length === 1 ? lines[0]! : null);
  const pathOf = $derived(
    new Map<string, string>([
      ...(saved?.lines.flatMap((l) => (l.accountId && l.path ? [[l.accountId, l.path] as const] : [])) ?? []),
      ...(rule ? [[rule.accountId, rule.path] as const] : []),
      ...accounts.map((a) => [a.id, a.path] as const),
    ]),
  );
  const changed = $derived(fingerprint(memo, lines) !== opening);
  const offerRule = $derived(canPost && !rule && !!one && one.account !== '');
  const ticked = $derived(offerRule && createRule);
  const memoBad = $derived(memoProblem(memo) !== null || lines.some((l) => memoProblem(l.memo) !== null));

  const gates = $derived(gatesFor({ rows, lines, accounts, entity, role, refusal }));
  const passing = $derived(gates.filter((g) => g.pass).length);
  const closeOnly = $derived(refusal?.closeOnly === true);
  const ready = $derived(passing === gates.length && !memoBad && !closeOnly);
  const locked = $derived(busy !== null || closeOnly);
  const canSave = $derived(!group && (changed || ticked) && !memoBad);
  const hint = $derived(postHint({ rows, lines, gates, ticked }));
  const invalid = $derived([...gates.flatMap((g) => g.lines), ...(refusal?.line ? [refusal.line] : [])]);

  /** The lines as sent. A save that matches the rule, or touches no line, follows the rule (null). */
  function submit(forSave: boolean): Submit {
    const sent = managerLines(lines);
    const follows =
      forSave &&
      ((!saved && fingerprint('', lines) === fingerprint('', openingLines(rows))) ||
        (!!rule && fingerprint('', lines) === fingerprint('', [ruleLine(first, rule.accountId)])));
    return { lines: follows && !ticked ? null : sent, memo, createRule: ticked };
  }
  const post = () => ready && busy === null && onpost(submit(false));
  const save = () => canSave && busy === null && !closeOnly && onsave(submit(true));

  function useRule() {
    if (rule) lines = [ruleLine(first, rule.accountId)];
  }
  /** Into the question when it opens, and back to the link that asked it when the rule is kept. */
  async function confirmRemove(asking: boolean) {
    confirmingRemove = asking;
    await tick();
    content?.querySelector<HTMLElement>(asking ? '.keep-rule' : '.remove-rule-open')?.focus();
  }

  function removeRule() {
    // The account the rule filled goes with it; one the person chose stays.
    for (const l of lines) if (l.account === rule?.accountId) l.account = '';
    confirmingRemove = false;
    onremoverule();
  }

  let content = $state<HTMLElement | null>(null);
  let postButton = $state<HTMLButtonElement | null>(null);
  let closeButton = $state<HTMLButtonElement | null>(null);
  $effect(() => {
    if (closeOnly) void tick().then(() => closeButton?.focus());
  });
  // Any edit clears a refusal the person can fix.
  $effect(() => {
    const now = fingerprint(memo, lines) + createRule;
    untrack(() => {
      if (now !== last && refusal && !refusal.closeOnly) onedit();
      last = now;
    });
  });
  let last = untrack(() => fingerprint(memo, lines) + createRule);

  function focusFirst(e: Event) {
    e.preventDefault();
    const first = content?.querySelector<HTMLElement>('button[aria-label^="Account"]');
    if (!canPost) closeButton?.focus();
    else if (ready) postButton?.focus();
    else (content?.querySelector<HTMLElement>('button[aria-label^="Account"][data-invalid="true"]') ?? first)?.focus();
  }
  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement) || e.target.type === 'checkbox') return;
    e.preventDefault();
    post();
  }
  const subtitle = $derived(
    group
      ? `${rows.length} transactions from ${shortDate(first.postedDate)} · ${[...new Set(rows.map((r) => r.source.accountName))].join(', ')}`
      : `${shortDate(first.postedDate)} · ${first.payee} · ${signed(cents(first.amount))} · ${first.source.accountName}`,
  );
  const others = $derived(rule ? waiting.filter((r) => r.rawTransactionId !== first.rawTransactionId && r.proposal.kind === 'rule' && r.proposal.ruleId === rule.ruleId).length : 0);
  const chosenPath = $derived(one ? (pathOf.get(one.account) ?? null) : null);
  const chosenTag = $derived(one && one.account !== '' ? (bank && one.account === bank.accountId ? bank.taxTag : (accounts.find((a) => a.id === one.account)?.taxTag ?? null)) : null);
  const bankFrom = $derived(first.source.institution || first.source.provider);
</script>

{#snippet bankDate()}<span class="icon icon-sm"><Icon name="lock" class="" /></span>{longDate(first.postedDate)}{/snippet}

{#snippet viewerNote()}
  <div class="auth-note"><span class="icon"><Icon name="eye" class="" /></span><span>You can view drafts in {entity}. A manager or owner reviews and posts them.</span></div>
{/snippet}

{#snippet removeLink()}
  {#if canPost && !locked && !confirmingRemove}<button class="link-btn remove-rule-open" type="button" onclick={() => confirmRemove(true)}>Remove this rule</button>{/if}
{/snippet}

{#snippet removeConfirm()}
  {#if refusal?.inRemove}
    <div class="rule-remove" role="alert"><strong>{refusal.lead}</strong> {refusal.text}</div>
  {:else if confirmingRemove && rule}
    <div class="rule-remove" role="group" aria-labelledby="rr-q">
      <p id="rr-q">
        <strong>Remove the rule for “{ruleName(rule)}”?</strong>
        {#if others === 0}This transaction will lose the account it filled in, and will need one chosen.{:else}This transaction and {others} other{others === 1 ? '' : 's'} waiting for review will lose the account it filled in, and each will need one chosen.{/if}
        Posted entries don’t change.
      </p>
      <div class="rule-remove-actions">
        <button class="btn btn-outline btn-sm keep-rule" type="button" onclick={() => confirmRemove(false)}>Keep rule</button>
        <button class="btn btn-destructive-outline btn-sm" type="button" onclick={removeRule}>Remove rule</button>
      </div>
    </div>
  {/if}
{/snippet}

{#snippet lineNote()}
  {#if rule && one && one.account === rule.accountId}
    <span class="icon icon-xs"><Icon name="zap" class="" /></span>Filled by the rule for “{ruleName(rule)}”. {@render removeLink()}
    {@render removeConfirm()}
  {:else if rule && one}
    <span class="icon icon-xs"><Icon name="pencil" class="" /></span>Changed from the rule’s account, {rule.path}, for this transaction only. The rule itself stays as it is.
    {#if canPost && !locked}<button class="link-btn" type="button" onclick={useRule}>Use the rule’s account</button>{/if}
    {#if canPost && chosenPath}
      <span class="cl-note-more">To send every “{ruleName(rule)}” transaction to {chosenPath} instead, remove the rule first, then tick “Always use …” here or on another of its transactions. {@render removeLink()}</span>
    {/if}
    {@render removeConfirm()}
  {:else if offerRule}
    {#if bank && one && one.account === bank.accountId}
      <span class="icon icon-xs"><Icon name="tag" class="" /></span><strong>Suggested by the bank’s category.</strong>
      {#if first.bankCategory}{bankFrom} calls this “{first.bankCategory.text}”, which {entity} maps to {bank.number} {bank.path.split(' › ').at(-1)}.{/if}
      {#if canPost && !locked}<a class="link-btn" href={rulesHref}>Change the mapping</a>{/if}
    {/if}
    {#if chosenTag}<div class="acct-tag-line">Tax treatment: {tagName(chosenTag)}</div>{/if}
    <label class="rule-create">
      <input type="checkbox" class="rule-create-box" bind:checked={createRule} disabled={locked} />
      <span>
        <span class="rule-create-label">Always use {chosenPath?.split(' › ').at(-1)} for “{first.payee}”</span>
        <span class="rule-create-help"
          >{#if first.bankCategory}A rule for this payee, on any of {entity}’s accounts. It comes before the bank’s category.{:else}Matches transactions from exactly this payee, as the bank names it, on any of {entity}’s accounts. Other transactions from this payee waiting for review pick it up too, and
          you can still change any of them.{/if}</span
        >
      </span>
    </label>
  {:else if canPost}
    <span class="icon icon-xs"><Icon name="tag" class="" /></span><strong>No suggestion.</strong>
    {#if quiet?.source === 'provider_category' && first.bankCategory}
      No rule matches this payee, and {bankFrom}’s category for it, “{first.bankCategory.text}”, is mapped to {quiet.number} {quiet.name}, which is inactive, so it suggests nothing.
      {#if !locked}<a class="link-btn" href={rulesHref}>Change the mapping</a>{/if}
    {:else if quiet?.source === 'rule'}
      The rule for this payee points to {quiet.number} {quiet.name}, which is inactive, so it suggests nothing. Choose a category for this line.
    {:else if first.bankCategory === null}
      No rule matches this payee, and the bank sent no category.
    {:else}
      No rule matches this payee, and {bankFrom}’s category for it, “{first.bankCategory.text}”, isn’t mapped to one of {entity}’s categories.
      <a class="link-btn" href={rulesHref}>Map it on Bank categories</a>
    {/if}
  {/if}
{/snippet}

{#snippet afterNote()}
  <span class="icon icon-xs"><Icon name={group ? 'zap' : 'pencil'} class="" /></span>
  {#if group}
    Each transaction’s own lines to start. Change, remove or add lines; only debits and credits have to match.
  {:else if rule}
    Split from the rule’s one line ({rule.path}), for this transaction only. The rule itself stays as it is.
    {#if canPost && !locked}<button class="link-btn" type="button" onclick={useRule}>Use the rule’s account</button>{/if}
  {:else}
    A rule fills one account for the whole amount, so “Always use …” is offered only when the entry has one line of yours.
  {/if}
{/snippet}

<Dialog.Root open={true} onOpenChange={(o) => !o && busy === null && onclose()}>
  <Dialog.Portal>
    <Dialog.Content
      bind:ref={content}
      class="txn txn-dialog"
      aria-busy={busy === null ? undefined : 'true'}
      onOpenAutoFocus={focusFirst}
      onInteractOutside={(e) => e.preventDefault()}
      onEscapeKeydown={(e) => busy !== null && e.preventDefault()}
      onCloseAutoFocus={(e) => {
        const to = returnFocus?.();
        if (!to?.isConnected) return;
        e.preventDefault();
        to.focus();
      }}
      {onkeydown}
    >
      <div class="modal-layer">
        <div class="je-modal confirm-modal">
          <div class="je-modal-head">
            <Dialog.Title class="je-modal-title">{!canPost ? 'Draft' : group ? 'Group into 1 entry' : 'Review and post'}</Dialog.Title>
            <button class="icon-btn dialog-close" type="button" aria-label="Close" disabled={busy !== null} onclick={onclose}><span class="icon"><Icon name="x" class="" /></span></button>
          </div>
          <Dialog.Description class="je-modal-subtitle">{subtitle}{#if canPost}{' · '}<span class="cl-jid">Journal ID assigned at posting</span>{/if}</Dialog.Description>
          {#if refusal && !refusal.inRemove}
            <div class="post-refusal" role="alert"><span class="icon"><Icon name="circle-alert" class="" /></span><span><strong>{refusal.lead}</strong> {refusal.text}</span></div>
          {/if}
          {#if !canPost}{@render viewerNote()}{/if}
          <div class="cl-fields">
            <div class="field">
              {#if canPost}
                <span class="field-label" id="f-date-l">Date</span>
                <div class="input input-readonly" role="textbox" aria-readonly="true" aria-labelledby="f-date-l">{@render bankDate()}</div>
              {:else}
                <!-- A viewer's dialog has no fields: the date is a label and its value. -->
                <dl>
                  <dt class="field-label">Date</dt>
                  <dd class="input input-readonly">{@render bankDate()}</dd>
                </dl>
              {/if}
              <div class="row-meta">The bank date. Every line posts on it.</div>
            </div>
            <div class="field">
              {#if canPost}
                <label for="f-memo">Description</label>
                <input class="input" id="f-memo" bind:value={memo} disabled={locked} aria-invalid={memoProblem(memo) ? 'true' : undefined} aria-describedby={memoProblem(memo) ? 'f-memo-error' : undefined} />
                {#if memoProblem(memo)}<div class="row-meta" id="f-memo-error">A description can be up to 500 characters with no hidden formatting characters.</div>{/if}
              {:else}
                <span class="field-label">Description</span>
                <div class="input input-readonly">{memo}</div>
              {/if}
            </div>
          </div>

          <LineGrid
            parents={accountParents}
            {rows}
            bind:lines
            {accounts}
            editable={canPost}
            {locked}
            paths={pathOf}
            {invalid}
            fixId="gate-G2-fix"
            note={one && !group ? lineNote : undefined}
            after={group || lines.length > 1 ? afterNote : undefined}
          />

          {#if !group}
            <details class="bank-details">
              <summary><span class="icon icon-sm"><Icon name="chevronDown" class="" /></span>Bank details</summary>
              <div class="bank-details-body">
                <div class="bank-detail"><span>Bank’s description</span><span>{first.bank.description}</span></div>
                <div class="bank-detail"><span>Bank reference</span><span>{first.bank.reference ?? 'None from the bank'}</span></div>
                <div class="bank-detail"><span>Imported</span><span>{dateTime(first.bank.importedAt)}</span></div>
              </div>
            </details>
          {/if}

          {#if canPost}
            <div class="gate-block">
              <div class="gate-head"><span class="eyebrow">Checks before posting</span><span class="gate-count">{passing} of {gates.length} pass</span></div>
              <ul class="gate-list" aria-live="polite">
                {#each gates as g (g.gate)}
                  <li class="gate-item {g.pass ? 'is-pass' : 'is-fail'}">
                    <span class="icon gate-icon"><Icon name={g.pass ? 'circle-check' : 'circle-x'} class="" /></span>
                    <span class="gate-text"
                      ><span class="sr-only">{g.pass ? 'Passes: ' : 'Not yet: '}</span>{g.label}{#if g.fix}<span class="gate-fix" id="gate-{g.gate}-fix">{g.fix}</span>{/if}</span
                    >
                  </li>
                {/each}
              </ul>
            </div>
          {/if}

          <div class="je-modal-footer">
            {#if !canPost || closeOnly}
              <button bind:this={closeButton} class="btn btn-default" type="button" onclick={onclose}>Close</button>
            {:else}
              <span class="footer-hint" id="post-hint">{hint}</span>
              <button class="btn btn-ghost" type="button" aria-disabled={busy ? 'true' : undefined} onclick={() => busy === null && onclose()}>Cancel</button>
              {#if !group}
                <button class="btn btn-outline" type="button" aria-disabled={busy || !canSave ? 'true' : undefined} aria-describedby={canSave ? undefined : 'save-hint'} onclick={save}
                  >Save draft</button
                >
                {#if !canSave}<span class="sr-only" id="save-hint">Nothing to save yet</span>{/if}
              {/if}
              <button
                bind:this={postButton}
                class="btn btn-default"
                class:is-pending={busy === 'posting'}
                type="button"
                aria-disabled={busy || !ready ? 'true' : undefined}
                aria-describedby={ready ? undefined : 'post-hint'}
                onclick={post}>{busy === 'posting' ? 'Posting…' : 'Post'}</button
              >
            {/if}
          </div>
        </div>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
