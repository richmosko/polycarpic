<script lang="ts">
  // One connection (DESIGN 5.19, styled-screens/connections.html `.conn-card`). Controls come from the GET's `canLink`, `canUnlink`, `canSync` and
  // `canAskAgain`; a control the server would refuse is not drawn (absent, not disabled). Sync now is disabled for a spent provider allowance, and when no account is tracked (POLY-221 C3).
  import Icon from '../shell/Icon.svelte';
  import { btnGhost, btnOutline, card, result as result_, resultBody, resultTitle, tone } from '../export/styles';
  // The ghost button in destructive ink (DESIGN `.conn-unlink`): its own string, since btnGhost's text colour would win over a second one.
  const btnGhostDestructive = 'text-destructive hover:bg-accent focus-visible:ring-ring inline-flex items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm focus-visible:ring-2 focus-visible:outline-none max-md:min-h-11';
  import { syncConnection } from './api';
  import { allowanceLine, lastGoodLine, untrackedLine, nextImportOff, showsNextImport, notSyncedOff, retryInfo, shownHealth, syncInfo, syncRefusal, syncResult, countLine, noCustodialCardLead, NO_CUSTODIAL_CARD_ACT, NO_CUSTODIAL_CARD_ACT_TAIL, NO_CUSTODIAL_CARD_VIEWER_LEAD, NO_CUSTODIAL_LINK, NO_CUSTODIAL, NO_CUSTODIAL_RECORD, UNMAPPED_ACT, UNMAPPED_REST, unmappedHead, attention, badgeOf, failedSync, NOT_SYNCED, retryError, kindOf, lastSyncHead, maskOf, metaLine, OTHERS_UNLINK, resultParts, stillWaitingLine, syncingLine, trackedLine, unlinkedHead, unlinkingLine, unlinkingOffLine, unlinkingSlowLine, waitingLine } from './copy';
  import InfoPop from './InfoPop.svelte';
  import { arrivingInfo, arrivingLine } from './map-cards';
  import type { Batch, Connection, Target } from './types';

  let {
    c,
    entityId,
    entityName,
    canLink,
    canMap,
    targets,
    now,
    slow = false,
    linkOn = true,
    off = false,
    manager = false,
    result = null,
    retryFailed = 0,
    onchange,
    onunlink,
    onsynced = () => {},
    onlimit = () => {},
    ondismiss = () => {},
    onretry = () => {},
  }: {
    c: Connection;
    entityId: string;
    entityName: string;
    canLink: boolean;
    canMap: boolean;
    targets: Target[];
    now: Date;
    /** The page has stopped re-reading and the revoke is still not done. */
    slow?: boolean;
    linkOn?: boolean;
    /** POLY-204: the entity's import schedule is Off. */
    off?: boolean;
    /** The caller is a manager or owner of the entity: the Off wording says "you" (D11: a viewer reads the schedule too). */
    manager?: boolean;
    /** The batch of a Sync now pressed on this page, once it finished: the result line. */
    result?: Batch | null;
    /** The status of a Retry unlink that failed (0: none). */
    retryFailed?: number;
    onchange: (e: MouseEvent) => void;
    onunlink: (e: MouseEvent) => void;
    /** Sync now was accepted (202): the request time, for the card to show Syncing. */
    onsynced?: (requestedAt: string) => void;
    /** The provider's allowance is spent until this time (429 `provider_limit`). */
    onlimit?: (freeAt: string) => void;
    ondismiss?: () => void;
    onretry?: (e: MouseEvent) => void;
  } = $props();

  const lastFinished = $derived(c.lastBatch?.status === 'done' ? c.lastBatch.finishedAt : null);
  const health = $derived(shownHealth(c.linkHealth, off));
  const badge = $derived(badgeOf(c, off));
  const kind = $derived(kindOf(c));
  const head = $derived(lastSyncHead(c.lastBatch, now));
  const parts = $derived(c.lastBatch && c.lastBatch.status === 'done' ? resultParts(c.lastBatch) : null);
  const warn = $derived(c.state === 'linked' && health !== 'ok' ? attention(c, entityName, lastFinished, now) : null);
  const syncing = $derived(c.state === 'linked' && c.syncRequestedAt !== null);
  const failed = $derived(c.state === 'linked' && health === 'ok' && !syncing && c.lastBatch?.status === 'failed' ? c.lastBatch : null);
  // POLY-204 Sync now: drawn from `canSync`; unavailable (aria-disabled, described by its line) while the provider's allowance is spent.
  const showSync = $derived(c.state === 'linked' && c.canSync);
  const freeAt = $derived(showSync && !syncing && c.syncFreeAt !== null && Date.parse(c.syncFreeAt) > now.getTime() ? c.syncFreeAt : null);
  // POLY-221 C3: a linked card with accounts and none tracked has nothing to sync: Sync now dims with the reason, for every role.
  const untracked = $derived(c.state === 'linked' && c.accounts.length > 0 && !c.accounts.some((a) => a.tracked));
  let refusal = $state('');
  let pressing = $state(false);
  async function sync() {
    if (pressing || syncing || freeAt || untracked) return;
    pressing = true;
    refusal = '';
    const r = await syncConnection(entityId, c.id);
    pressing = false;
    if (r.body && 'requestedAt' in r.body) onsynced(r.body.requestedAt);
    else if (r.body && 'retryAt' in r.body) onlimit(r.body.retryAt);
    else refusal = syncRefusal(r.status, r.code, c.providerName);
  }
  const done = $derived(result ? syncResult(c.providerName, result) : null);
  // POLY-204 Retry unlink: an unlink past the re-read window, for whoever may unlink it; absent while connecting is switched off.
  const showRetry = $derived(c.state === 'unlinking' && c.canAskAgain && linkOn);
  const reviewHref = $derived(`/transactions?entity=${entityId}`);
  const destOf = (id: string | null) => (id === null ? null : (targets.find((t) => t.id === id)?.name ?? null));
  const badgeClass = {
    positive: 'text-positive border-[color-mix(in_srgb,var(--positive)_35%,var(--card))] bg-[color-mix(in_srgb,var(--positive)_12%,var(--card))]',
    muted: 'border-border bg-muted text-muted-foreground',
    caution: 'text-warning-foreground dark:text-warning border-transparent bg-[color-mix(in_srgb,var(--warning)_14%,var(--card))]',
    bad: 'text-destructive border-[color-mix(in_srgb,var(--destructive)_40%,var(--card))] bg-[color-mix(in_srgb,var(--destructive)_6%,var(--card))]',
    outline: 'border-border text-foreground',
  } as const;
  const link = 'text-foreground underline underline-offset-2 hover:no-underline focus-visible:ring-ring rounded-sm focus-visible:ring-2 focus-visible:outline-none';
  const unmappedCount = $derived(c.accounts.filter((a) => a.tracked && a.custodialAccountId === null).length);
  // An Unlinking or Unlinked card is a record, not something to act on (DESIGN `#unlinked`): no tracked count, no caution, no note.
  const readOnly = $derived(c.state !== 'linked');
  // With no custodial account in the entity the generic unmapped note is replaced by one that says why and where to add them (POLY-192).
  const noTargets = $derived(targets.length === 0 && c.state === 'linked' && c.accounts.length > 0);
  // POLY-253: while a tracked account's first import has not finished, the card says from when history is arriving, in place of its sync line.
  const arriving = $derived(c.state === 'linked' ? (c.accounts.flatMap((a) => (a.tracked && a.historyFrom ? [a.historyFrom] : [])).sort()[0] ?? null) : null);
  const canChange = $derived(canMap && c.state === 'linked' && c.accounts.length > 0);
</script>

<section class="{card} mb-0 {c.state === 'unlinked' ? 'border-dashed bg-transparent shadow-none' : ''}" aria-labelledby="conn-{c.id}" aria-busy={badge.label === 'Syncing' || badge.label === 'Unlinking' ? 'true' : undefined} data-testid="connection-card" data-state={c.state}>
  <div class="flex items-start justify-between gap-3 max-[760px]:flex-col max-[760px]:gap-2">
    <span class="flex min-w-0 items-center gap-3">
      <span class="{c.state === 'unlinked' ? 'bg-muted text-muted-foreground' : 'bg-secondary text-secondary-foreground'} inline-flex size-8 flex-none items-center justify-center rounded-md"><Icon name={kind ? 'flask-conical' : 'landmark'} class="size-4" /></span>
      <span>
        <h2 id="conn-{c.id}" class="m-0 text-[15px] leading-snug font-semibold">{c.providerName}{#if kind}{' '}<span class="text-muted-foreground text-[13px] font-normal">{kind}</span>{/if}</h2>
        <span class="text-muted-foreground block text-xs">{metaLine(c, now)}</span>
      </span>
    </span>
    <span class="flex flex-none flex-wrap justify-end gap-1.5 max-[760px]:justify-start">
      <span class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs {badgeClass[badge.tone]}">
        {#if badge.label === 'Unlinking'}<Icon name="unlink" class="size-3" />{:else if badge.label === 'Syncing'}<Icon name="refresh-cw" class="size-3" />{:else}<span class="size-1.5 rounded-full bg-current" aria-hidden="true"></span>{/if}{badge.label}
      </span>
    </span>
  </div>

  {#if warn}
    <div role="note" class="{result_} {tone.caution} mt-3">
      <Icon name="alert" class="icon size-5" /><p class={resultTitle}>{warn.title}</p>
      <div class={resultBody}>{#each warn.body.split('\n\n') as para (para)}<p>{para}</p>{/each}</div>
    </div>
  {:else if failed}
    <div role="note" class="{result_} {tone.bad} mt-3">
      <Icon name="circle-x" class="icon size-5" /><p class={resultTitle}>{failedSync(failed.startedAt).title}</p>
      <div class={resultBody}><p>{failedSync(failed.startedAt, off ? { manager } : null, failed, manager).body}</p></div>
    </div>
  {/if}

  {#if c.state === 'unlinking'}
    <p class="text-muted-foreground m-0 mt-3 text-[13px] leading-normal"><Icon name="unlink" class="mr-1 inline size-3.5 align-[-3px]" />{!linkOn ? unlinkingOffLine(c.providerName) : showRetry ? unlinkingSlowLine(c.providerName) : slow ? unlinkingSlowLine(c.providerName, entityName) : unlinkingLine(c.providerName)}</p>
  {:else if c.state === 'unlinked'}
    <p class="text-muted-foreground m-0 mt-3 text-[13px] leading-normal">
      <Icon name="unlink" class="mr-1 inline size-3.5 align-[-3px]" />{unlinkedHead}{#if c.forReview > 0}: <a class={link} href={reviewHref}>{stillWaitingLine(c.forReview)}</a>{:else}.{/if}
    </p>
  {:else if arriving}
    <p class="conn-row-arriving text-muted-foreground m-0 mt-3 flex items-center gap-1.5 text-[13px] leading-normal" data-testid="history-arriving">
      <Icon name="rotate-cw" class="size-3.5 flex-none" /><span>{arrivingLine(arriving)}</span>
      <InfoPop label="About history arriving" id="arr-{c.id}"><p class="m-0">{arrivingInfo(c.providerName, arriving)}</p></InfoPop>
    </p>
  {:else if syncing && c.syncRequestedAt}
    <p class="text-muted-foreground m-0 mt-3 text-[13px] leading-normal" data-testid="sync-running"><Icon name="refresh-cw" class="mr-1 inline size-3.5 align-[-3px]" />{syncingLine(c.syncRequestedAt, showSync)}</p>
  {:else if failed}
    <p class="text-muted-foreground m-0 mt-3 text-[13px] leading-normal" data-testid="last-good">
      <Icon name="clock" class="mr-1 inline size-3.5 align-[-3px]" />{lastGoodLine(c.lastSyncedAt, now)}
      {#if c.forReview > 0}<a class="{link} ml-1" href={reviewHref}>{waitingLine(c.forReview)}</a>{/if}
    </p>
  {:else if head && parts}
    <p class="text-muted-foreground m-0 mt-3 text-[13px] leading-normal">
      <Icon name="clock" class="mr-1 inline size-3.5 align-[-3px]" />{head}: {#if parts.strong}<strong class="text-foreground font-semibold">{parts.strong}</strong>{/if}{parts.rest}.
      {#if c.forReview > 0}<a class="{link} ml-1" href={reviewHref}>{waitingLine(c.forReview)}</a>{/if}
      {#if showsNextImport(c, off) && !untracked}<span class="mt-0.5 flex items-center gap-1" data-testid="next-import"><Icon name="circle-pause" class="size-3.5 flex-none" />{nextImportOff(manager)}</span>{/if}
    </p>
  {:else if !failed && !warn && !untracked}
    <p class="text-muted-foreground m-0 mt-3 text-[13px] leading-normal"><Icon name="clock" class="mr-1 inline size-3.5 align-[-3px]" />{off ? notSyncedOff(manager) : NOT_SYNCED}</p>
  {/if}

  {#if done && c.state === 'linked'}
    <div role="status" class="border-border bg-muted mt-3 flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-[13px]" data-testid="sync-result">
      <Icon name="circle-check" class="text-positive mt-px size-5 flex-none" />
      <div class="min-w-0 flex-1"><strong class="font-semibold">{done.strong}</strong>{done.rest}{#if done.review}{' '}<a class={link} href={reviewHref}>Open For review</a>{/if}</div>
      <button type="button" aria-label="Dismiss" class="hover:bg-accent focus-visible:ring-ring -my-1.5 -mr-1.5 rounded-md p-1 focus-visible:ring-2 focus-visible:outline-none" onclick={ondismiss}><Icon name="x" class="size-4" /></button>
    </div>
  {/if}

  <div class="border-border mt-4 flex items-baseline justify-between gap-3 border-b pb-1.5">
    <span class="text-muted-foreground font-mono text-[11px] font-medium tracking-[0.06em] uppercase">Accounts</span>
    <span class="text-muted-foreground text-[13px]">{readOnly ? countLine(c.accounts.length) : trackedLine(c.accounts)}</span>
  </div>
  <ul class="m-0 list-none p-0" aria-label="{c.providerName} accounts">
    {#each c.accounts as a (a.id)}
      {@const dest = a.tracked ? destOf(a.custodialAccountId) : null}
      {@const unmapped = a.tracked && a.custodialAccountId === null}
      <li class="border-border grid grid-cols-2 items-center gap-3 border-b py-2 text-[13px] last:border-b-0 max-[760px]:grid-cols-1 max-[760px]:gap-0.5">
        <span class="min-w-0">{a.name}{#if a.numberMask}{' '}<span class="text-muted-foreground font-mono text-[13px]" title="Account number ending {a.numberMask}">{maskOf(a.numberMask)}</span>{/if}</span>
        {#if unmapped && readOnly}
          <span class="text-muted-foreground inline-flex min-w-0 items-center gap-1.5 max-[760px]:pl-0.5">{NO_CUSTODIAL_RECORD}</span>
        {:else if unmapped}
          <span class="inline-flex min-w-0 items-center gap-1.5 max-[760px]:pl-0.5"><Icon name="alert" class="text-warning size-3.5" />{NO_CUSTODIAL}</span>
        {:else if a.tracked}
          <span class="inline-flex min-w-0 items-center gap-1.5 max-[760px]:pl-0.5"><Icon name="arrow-right" class="text-muted-foreground size-3.5" />{dest ?? ''}</span>
        {:else}
          <span class="text-muted-foreground inline-flex items-center gap-1.5 max-[760px]:pl-0.5">Not tracked</span>
        {/if}
      </li>
    {/each}
  </ul>
  {#if noTargets}
    <p class="text-muted-foreground m-0 mt-2.5 flex items-start gap-1.5 text-[13px]" data-testid="no-custodial-note">
      <Icon name="alert" class="text-warning mt-0.5 size-3.5 shrink-0" /><span><strong class="text-foreground font-semibold">{noCustodialCardLead(entityName, c.providerName)}</strong>{canChange ? NO_CUSTODIAL_CARD_ACT : NO_CUSTODIAL_CARD_VIEWER_LEAD}<a class={link} href="/custodial-accounts">{NO_CUSTODIAL_LINK}</a>{canChange ? NO_CUSTODIAL_CARD_ACT_TAIL : '.'}</span>
    </p>
  {:else if unmappedCount > 0 && c.state === 'linked'}
    <p class="text-muted-foreground m-0 mt-2.5 flex items-start gap-1.5 text-[13px]" data-testid="unmapped-note">
      <Icon name="alert" class="text-warning mt-0.5 size-3.5 shrink-0" /><span><strong class="text-foreground font-semibold">{unmappedHead(unmappedCount)}</strong>{UNMAPPED_REST}{#if canChange}{UNMAPPED_ACT}{/if}</span>
    </p>
  {/if}

  {#if c.state === 'linked' && c.canUnlink === false && canLink}
    <p class="text-muted-foreground m-0 mt-3 text-[13px]">{OTHERS_UNLINK}</p>
  {/if}
  {#if untracked}
    <p id="sync-untracked-{c.id}" class="text-muted-foreground m-0 mt-3 flex items-start gap-1.5 text-[13px]" data-testid="sync-untracked">
      <Icon name="circle-alert" class="mt-0.5 size-3.5 flex-none" /><span>{untrackedLine(canChange, entityName)}</span>
    </p>
  {:else if freeAt}
    <p id="sync-limit-{c.id}" role="status" class="text-muted-foreground m-0 mt-3 flex items-start gap-1.5 text-[13px]" data-testid="sync-limit">
      <Icon name="clock" class="mt-0.5 size-3.5 flex-none" /><span>{allowanceLine(c.providerName, freeAt, now)}</span>
    </p>
  {:else if refusal && showSync}
    <p role="status" class="text-muted-foreground m-0 mt-3 flex items-start gap-1.5 text-[13px]" data-testid="sync-refusal">
      <Icon name="circle-alert" class="mt-0.5 size-3.5 flex-none" /><span>{refusal}</span>
    </p>
  {/if}
  {#if showRetry && retryFailed}
    {@const e = retryError(retryFailed, c.providerName, entityName)}
    <div role="alert" class="{result_} {tone.bad} mt-3" data-testid="retry-failed">
      <Icon name="circle-x" class="icon size-5" /><p class={resultTitle}>{e.title}</p>
      <div class={resultBody}><p>{e.body}</p></div>
    </div>
  {/if}
  {#if canChange || (c.state === 'linked' && c.canUnlink) || showSync || showRetry}
    <div class="border-border mt-3 flex flex-wrap justify-end gap-2 border-t pt-3 max-[760px]:[&>button]:flex-1">
      {#if showSync}
        <span class="mr-auto inline-flex items-center gap-0.5 max-[760px]:mr-0 max-[760px]:flex-[1_1_100%] max-[760px]:[&>button]:flex-1">
          <button
            type="button"
            class="{btnOutline} text-[13px] aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            aria-disabled={syncing || freeAt || pressing || untracked ? 'true' : undefined}
            aria-busy={syncing ? 'true' : undefined}
            aria-describedby={untracked ? `sync-untracked-${c.id}` : freeAt ? `sync-limit-${c.id}` : undefined}
            data-testid="sync-now"
            onclick={() => void sync()}
          ><Icon name="refresh-cw" class="size-4" />{syncing ? 'Syncing…' : 'Sync now'}</button>
          <InfoPop label="About Sync now" id="sync-info-{c.id}">{#each syncInfo(c.providerName) as para (para)}<p class="m-0">{para}</p>{/each}</InfoPop>
        </span>
      {/if}
      {#if showRetry}
        <span class="mr-auto inline-flex items-center gap-0.5 max-[760px]:mr-0 max-[760px]:flex-[1_1_100%] max-[760px]:[&>button]:flex-1">
          <button type="button" class="{btnOutline} text-[13px]" data-testid="retry-unlink" onclick={onretry}><Icon name="rotate-ccw" class="size-4" />Retry unlink</button>
          <InfoPop label="About Retry unlink" id="retry-info-{c.id}">{#each retryInfo(c.providerName, entityName) as para (para)}<p class="m-0">{para}</p>{/each}</InfoPop>
        </span>
      {/if}
      {#if canChange}<button type="button" class="{btnGhost} text-[13px]" aria-haspopup="dialog" onclick={onchange}>Change accounts…</button>{/if}
      {#if c.state === 'linked' && c.canUnlink}
        <button type="button" class="{btnGhostDestructive} text-[13px]" aria-haspopup="dialog" onclick={onunlink}><Icon name="unlink" class="size-4" />Unlink…</button>
      {/if}
    </div>
  {/if}
</section>
