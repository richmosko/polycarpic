<script lang="ts">
  // One provider account's card in New connection and Change accounts… (DESIGN 5.19, connections.html #map-attach … #change-create): its name and
  // what the provider sent, where it goes (Not tracked, Create new account, or one of the entity's custodial accounts), and under a dashed rule what
  // that choice needs: the created account's fields and the Feed start. Explanations sit behind (i); refusals and field errors stay on the card.
  import { CREATE_COPY } from '../custodial/create';
  import { longDate } from '../transactions/format';
  import Icon from '../shell/Icon.svelte';
  import { maskOf } from './copy';
  import { endNote, feedStartMin, FEED_FIELD } from './feed-start';
  import InfoPop from './InfoPop.svelte';
  import { alreadyNote, arrivingInfo, arrivingLine, CREATE, createProblems, createSummary, daysBack, feedStartInfo, feedStartOf, floorOf, typeInfo, startProblem, MAP_TYPE_OPTIONS, refusalWords, savedLine, sentType, sourceLine, startFor, type CardState, type Refusal } from './map-cards';
  import type { MappedAccount, Target } from './types';

  let {
    a,
    provider,
    entity,
    targets,
    card = $bindable(),
    historyDays,
    today,
    fed = null,
    ends = null,
    refusedDay = null,
    refusal = null,
    saved = null,
    arriving = null,
    disabled = false,
    tried = false,
  }: {
    a: MappedAccount;
    provider: string;
    entity: string;
    targets: Target[];
    card: CardState;
    historyDays: number | null;
    today: string;
    /** The open feed's start when the card stays on the account it already feeds: nothing to choose. */
    fed?: string | null;
    /** Not tracked ends this custodial account's feed (Change accounts…). */
    ends?: { name: string; start: string } | null;
    /** `hand_entry_after`: the day an entry by hand was posted meanwhile; the field's floor moves past it. */
    refusedDay?: string | null;
    refusal?: Refusal | null;
    /** The card was saved: it turns to text. */
    saved?: { name: string; mask: string | null; added: boolean; feedStart: string | null; already?: boolean } | null;
    /** The feed start while the first import of its feed has not finished. */
    arriving?: string | null;
    disabled?: boolean;
    tried?: boolean;
  } = $props();

  const field = 'border-input bg-card text-foreground focus-visible:ring-ring aria-invalid:border-destructive w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed';
  const label = 'text-foreground text-[13px] font-medium whitespace-nowrap';
  const target = $derived(card.choice && card.choice !== CREATE ? (targets.find((t) => t.id === card.choice) ?? null) : null);
  /** An account this window added and could not link: the select offers it by its name. */
  const added = $derived(card.createdId ? { id: card.createdId, name: card.create.name.trim(), mask: card.create.numberLast4 ? maskOf(card.create.numberLast4) : null } : null);
  const creating = $derived(card.choice === CREATE && !card.createdId);
  const opensFeed = $derived(!fed && (card.choice === CREATE || (target !== null && !target.feed?.openStart)));
  const destName = $derived(card.choice === CREATE ? card.create.name.trim() : (target?.name ?? ''));
  const feed = $derived(target?.feed);
  const start = $derived(feedStartOf(card.choice === CREATE ? undefined : feed, historyDays, today));
  const floor = $derived(floorOf(feed, refusedDay));
  const startError = $derived(opensFeed ? startProblem({ card, feed: card.choice === CREATE ? undefined : feed, name: destName, historyDays, today, refusedDay, tried }) : null);
  const problems = $derived(creating ? (createProblems(card.create) ?? {}) : {});
  const shown = (f: keyof typeof problems) => (tried ? problems[f] : undefined);
  const info = $derived(feedStartInfo({ provider, name: destName, feed: card.choice === CREATE ? undefined : feed, historyDays, today }));
  const typeSent = $derived(sentType(a.accountType) !== '');
  const end = $derived(ends ? endNote(ends.name, ends.start, a.lastRow) : null);
  const refused = $derived(refusal ? refusalWords(refusal) : null);

  function choose() {
    Object.assign(card, startFor(card.choice, targets, historyDays, today));
    // A box with a field missing opens on its own; a complete one starts folded.
    if (card.choice === CREATE) card.open = createProblems(card.create) !== null;
  }
  // Done folds a complete box only: a box with a field missing stays open.
  function fold() {
    card.open = card.open ? Object.keys(problems).length > 0 : true;
  }
  function earliest() {
    if (card.earliest) card.date = daysBack(today, historyDays ?? 0);
  }
</script>

{#snippet feedStart()}
  {@const id = `feed-${a.id}`}
  <div class="fs-ctrl flex min-w-0 flex-col gap-1">
    <label for={id} class={label}>{FEED_FIELD.label}</label>
    <div class="flex flex-wrap items-center gap-2">
      <input
        {id}
        type="date"
        class="{field.replace('w-full ', '')} fs-date w-[11.5rem] flex-none disabled:bg-muted disabled:text-muted-foreground disabled:border-dashed max-[760px]:w-auto max-[760px]:flex-[1_1_100%]"
        bind:value={card.date}
        min={feedStartMin(floor) ?? undefined}
        max={today}
        disabled={disabled || (card.earliest && start.earliestOffered)}
        aria-invalid={startError ? 'true' : undefined}
        aria-describedby={startError ? `${id}-err` : undefined}
      />
      <label class="fs-earliest inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap max-[760px]:flex-1 {start.earliestOffered ? 'text-foreground cursor-pointer' : 'text-muted-foreground cursor-not-allowed'}">
        <input type="checkbox" class="accent-primary m-0 size-4" bind:checked={card.earliest} onchange={earliest} disabled={disabled || !start.earliestOffered} />
        Earliest available date
      </label>
      <InfoPop label="About the feed start for this account" id="{id}-about">
        <p class="m-0"><strong>{info.strong}</strong>{info.rest}</p>
        {#if info.more}<p class="m-0">{info.more}</p>{/if}
      </InfoPop>
    </div>
    {#if startError}<div class="text-destructive text-xs" id="{id}-err">{startError}</div>{/if}
  </div>
{/snippet}

{#snippet refusedNote()}
  {#if refused}
    <div role="alert" class="post-refusal conn-row-refused flex items-start gap-2 rounded-md px-3 py-2.5 text-[13px] text-[color-mix(in_srgb,var(--destructive)_85%,var(--foreground))] [background:color-mix(in_srgb,var(--destructive)_10%,var(--card))] dark:text-[var(--destructive)]">
      <Icon name="circle-alert" class="mt-0.5 size-4 flex-none" />
      <span><strong>{refused.strong}</strong>{refused.rest}</span>
    </div>
  {/if}
{/snippet}

<div role="group" aria-labelledby="src-{a.id}" class="conn-map-row conn-card border-border bg-card mb-3 grid grid-cols-[1fr_220px] items-start gap-3 rounded-lg border px-4 py-3.5 max-[760px]:grid-cols-1 max-[760px]:gap-1.5 max-[760px]:p-3 {saved ? 'is-saved' : ''}" data-testid="map-card">
  <label for="map-{a.id}" class="conn-src-wrap flex min-w-0 flex-col gap-0.5">
    <span id="src-{a.id}">{a.name}{#if a.numberMask}{' '}<span class="text-muted-foreground font-mono text-[13px]" title="Account number ending {a.numberMask}">{maskOf(a.numberMask)}</span>{/if}</span>
    {#if !saved}<span class="text-muted-foreground text-xs">{sourceLine(provider, a.accountType)}</span>{/if}
  </label>
  {#if saved}
    <span class="conn-dest inline-flex min-w-0 items-center gap-1.5 justify-self-start text-[13px] whitespace-nowrap">
      {#if saved.name}
        <Icon name="arrow-right" class="text-muted-foreground size-3.5" /><span>{saved.name}{saved.mask ? ` ${saved.mask}` : ''}</span>
        {#if saved.added}<span class="bg-secondary text-secondary-foreground rounded-full px-1.5 py-px text-[11px] font-medium">New</span>{/if}
      {:else}<span class="text-muted-foreground">Not tracked</span>{/if}
    </span>
    {#if saved.name}
      <div class="conn-card-body border-border col-span-full flex min-w-0 flex-col gap-2.5 border-t border-dashed pt-2.5">
        <p class="conn-row-saved m-0 flex items-center gap-1.5 text-[13px] text-[color-mix(in_srgb,var(--positive)_75%,var(--foreground))] dark:text-[var(--positive)]"><Icon name="circle-check" class="size-3.5 flex-none" /><span>{savedLine(saved.added, saved.feedStart)}</span></p>
        {#if saved.already}
          {@const n = alreadyNote(saved.name, saved.feedStart)}
          <p class="conn-row-arriving text-muted-foreground m-0 flex items-start gap-1.5 text-[13px]" role="note" data-testid="already-linked">
            <Icon name="info" class="mt-0.5 size-3.5 flex-none" /><span><strong class="text-foreground font-semibold">{n.strong}</strong>{n.rest}{n.act}<a class="text-foreground underline underline-offset-2 hover:no-underline focus-visible:ring-ring rounded-sm focus-visible:ring-2 focus-visible:outline-none" href="/custodial-accounts">Custodial Accounts</a>.</span>
          </p>
        {:else if arriving}
          <p class="conn-row-arriving text-muted-foreground m-0 flex items-center gap-1.5 text-[13px]">
            <Icon name="rotate-cw" class="size-3.5 flex-none" /><span>{arrivingLine(arriving)}</span>
            <InfoPop label="About history arriving" id="arr-{a.id}"><p class="m-0">{arrivingInfo(provider, arriving)}</p></InfoPop>
          </p>
        {/if}
      </div>
    {/if}
  {:else}
    <select id="map-{a.id}" class={field} bind:value={card.choice} onchange={choose} {disabled} aria-label="Where it goes in {entity}">
      <option value="">Not tracked</option>
      {#if added}<option value={CREATE}>{added.name}{added.mask ? ` ${added.mask}` : ''}</option>{:else}<option value={CREATE}>Create new account</option>{/if}
      {#if targets.length > 0}
        <optgroup label="{entity}’s custodial accounts">
          {#each targets as o (o.id)}<option value={o.id} disabled={!!o.feed?.openStart && o.id !== a.custodialAccountId}>{o.name}{o.mask ? ` ${o.mask}` : ''}{o.feed?.openStart ? ' (fed)' : ''}</option>{/each}
        </optgroup>
      {/if}
    </select>
    {#if creating}
      <div class="conn-card-body conn-create border-border col-span-full flex min-w-0 flex-col gap-2.5 border-t border-dashed pt-2.5">
        <div class="conn-create-head flex items-center gap-2 text-[13px]">
          <Icon name="plus" class="text-muted-foreground size-3.5 flex-none" /><strong>New custodial account</strong>
          <button type="button" class="hover:bg-accent focus-visible:ring-ring ml-auto rounded-md px-2.5 py-1 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none max-md:min-h-9" aria-expanded={card.open} aria-controls="cc-{a.id}" {disabled} onclick={fold}>{card.open ? 'Done' : 'Edit'}</button>
        </div>
        {#if card.open}
          <div class="conn-create-grid grid grid-cols-2 gap-3 max-[760px]:grid-cols-1" id="cc-{a.id}">
            <div class="flex min-w-0 flex-col gap-1">
              <div class="flex min-h-6 items-center gap-1"><label for="cn-{a.id}" class={label}>Name</label><InfoPop label="About the name" id="cn-{a.id}-about"><p class="m-0">{CREATE_COPY.help.name(entity)}</p></InfoPop></div>
              <input id="cn-{a.id}" class={field} type="text" autocomplete="off" bind:value={card.create.name} {disabled} aria-invalid={shown('name') ? 'true' : undefined} aria-describedby={shown('name') ? `cn-${a.id}-err` : undefined} />
              {#if shown('name')}<div class="text-destructive text-xs" id="cn-{a.id}-err">{shown('name')}</div>{/if}
            </div>
            <div class="flex min-w-0 flex-col gap-1">
              <div class="flex min-h-6 items-center gap-1"><label for="ci-{a.id}" class={label}>Institution</label></div>
              <input id="ci-{a.id}" class={field} type="text" autocomplete="off" bind:value={card.create.institution} {disabled} aria-invalid={shown('institution') ? 'true' : undefined} aria-describedby={shown('institution') ? `ci-${a.id}-err` : undefined} />
              {#if shown('institution')}<div class="text-destructive text-xs" id="ci-{a.id}-err">{shown('institution')}</div>{/if}
            </div>
            <div class="flex min-w-0 flex-col gap-1">
              <div class="flex min-h-6 items-center gap-1"><label for="ct-{a.id}" class={label}>Account type</label><InfoPop label="About the account type" id="ct-{a.id}-about">{#each typeInfo(provider, typeSent) as p (p)}<p class="m-0">{p}</p>{/each}</InfoPop></div>
              <select id="ct-{a.id}" class={field} bind:value={card.create.accountType} {disabled} aria-invalid={shown('accountType') ? 'true' : undefined} aria-describedby={shown('accountType') ? `ct-${a.id}-err` : undefined}>
                <option value="">{CREATE_COPY.typePlaceholder}</option>
                {#each MAP_TYPE_OPTIONS as [k, l] (k)}<option value={k}>{l}</option>{/each}
              </select>
              {#if shown('accountType')}<div class="text-destructive text-xs" id="ct-{a.id}-err">{shown('accountType')}</div>{/if}
            </div>
            <div class="flex min-w-0 flex-col gap-1">
              <div class="flex min-h-6 items-center gap-1"><label for="cl-{a.id}" class={label}>Last 4 <span class="text-muted-foreground font-normal">{CREATE_COPY.optional}</span></label></div>
              <input id="cl-{a.id}" class="{field} max-w-28 font-mono max-[760px]:max-w-none" type="text" spellcheck="false" autocomplete="off" bind:value={card.create.numberLast4} {disabled} aria-invalid={shown('numberLast4') ? 'true' : undefined} aria-describedby={shown('numberLast4') ? `cl-${a.id}-err` : undefined} />
              {#if shown('numberLast4')}<div class="text-destructive text-xs" id="cl-{a.id}-err">{shown('numberLast4')}</div>{/if}
            </div>
            {#if card.warned?.length}
              <div role="note" class="col-span-full rounded-md px-3 py-2.5 text-[13px] [background:color-mix(in_srgb,var(--warning)_14%,var(--card))]">
                <p class="m-0 font-semibold">{CREATE_COPY.warnTitle(card.warned)}</p>
                <p class="m-0">{CREATE_COPY.warnBody(card.warned, entity)}</p>
              </div>
            {/if}
            <div class="col-span-full">{@render feedStart()}</div>
          </div>
        {:else}
          <p class="conn-create-sum text-muted-foreground -mt-1.5 mb-0 text-[13px] [overflow-wrap:anywhere]" id="cc-{a.id}">{createSummary(card.create)}</p>
          {@render feedStart()}
        {/if}
        {@render refusedNote()}
      </div>
    {:else if fed}
      <div class="conn-card-body border-border col-span-full flex min-w-0 flex-col gap-2.5 border-t border-dashed pt-2.5">
        <p class="conn-fed text-muted-foreground m-0 flex items-center gap-1.5 text-[13px]">Feed start {longDate(fed)}<InfoPop label="About this feed start" id="fed-{a.id}"><p class="m-0">{FEED_FIELD.open(fed, target?.name ?? 'the account')}</p></InfoPop></p>
      </div>
    {:else if opensFeed}
      <div class="conn-card-body border-border col-span-full flex min-w-0 flex-col gap-2.5 border-t border-dashed pt-2.5">
        {@render feedStart()}
        {@render refusedNote()}
      </div>
    {:else if end}
      <div class="conn-card-body border-border col-span-full flex min-w-0 flex-col gap-2.5 border-t border-dashed pt-2.5">
        <div class="feed-start-ends rounded-md border px-3 py-2 text-[13px]" style="border-color: color-mix(in srgb, var(--warning) 45%, var(--card))"><strong>{end.lead}</strong>{end.rest}</div>
        {@render refusedNote()}
      </div>
    {:else if refused}
      <div class="conn-card-body border-border col-span-full flex min-w-0 flex-col gap-2.5 border-t border-dashed pt-2.5">{@render refusedNote()}</div>
    {/if}
  {/if}
</div>
