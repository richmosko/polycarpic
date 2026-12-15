<script lang="ts">
  import SectionNav from '../../lib/connections/SectionNav.svelte';
  import AccountCard from '../../lib/custodial/AccountCard.svelte';
  import { dayBefore, lastRange, openRange } from '../../lib/custodial/feed';
  import { countOf, figure, owedLine } from '../../lib/custodial/display';
  import Fig from '../../lib/custodial/Fig.svelte';
  import { CREATE_COPY } from '../../lib/custodial/create';
  import { writeGroupBy, type GroupBy } from '../../lib/custodial/group-by';
  import NewAccountDialog from '../../lib/custodial/NewAccountDialog.svelte';
  import { invalidateAll } from '$app/navigation';
  import AdjustDialog from '../../lib/journal/AdjustDialog.svelte';
  import JournalToast, { type Note } from '../../lib/journal/JournalToast.svelte';
  import OpeningDialog from '../../lib/journal/OpeningDialog.svelte';
  import type { LinkedTarget } from '../../lib/journal/types';
  import type { ComponentProps } from 'svelte';
  import { journalId } from '../../lib/transactions/requests';
  import Icon from '../../lib/shell/Icon.svelte';
  import Toast from '../../lib/shell/Toast.svelte';
  import EntryDialog from '../../lib/journal/EntryDialog.svelte';
  import MoveFeedDialog from '../../lib/custodial/MoveFeedDialog.svelte';
  import { MOVE_COPY } from '../../lib/custodial/move';
  import { claimReturn } from '../../lib/auth/reauth-return';
  import { onMount } from 'svelte';

  let { data } = $props();
  // The cookie chose the first render; a click changes the view at once and writes the cookie for the next load (per device).
  let chosen = $state<GroupBy | null>(null);
  const by = $derived(chosen ?? data.groupBy);
  const groups = $derived(by === 'type' ? data.byType : data.byInstitution);
  const pick = (next: GroupBy) => {
    chosen = next;
    writeGroupBy(next);
  };
  const t = $derived(data.totals);
  let creating = $state(false);
  let added = $state<string | null>(null);
  let opener = $state<HTMLElement | null>(null);
  // Adjust balance and Set opening balance on a linked account (POLY-216): one dialog at a time, the toast after it posts.
  type AccountOf = (typeof data.byInstitution)[number]['accounts'][number];
  let adjusting = $state<AccountOf | null>(null);
  let setting = $state<AccountOf | null>(null);
  let note = $state<Note | null>(null);
  // New journal entry on a card's locked account (POLY-220 H1: dated on a day no feed covers) and Move feed start.
  let entering = $state<AccountOf | null>(null);
  let moving = $state<AccountOf | null>(null);
  let moved = $state<{ text: string; waiting: boolean } | null>(null);
  onMount(() => void claimReturn('custodial'));
  const back = () => opener;
  const targetOf = (a: AccountOf): LinkedTarget | null => {
    const l = data.linked[a.id];
    if (!l?.account) return null;
    return {
      custodialId: a.id,
      custodialName: a.name,
      institution: a.institution,
      last4: a.numberLast4,
      accountType: a.accountType as LinkedTarget['accountType'],
      account: l.account,
      feedStart: l.feed.ranges[0]?.start ?? null,
      adjustFrom: (openRange(l.feed) ?? lastRange(l.feed))?.start ?? null,
      adjustTo: lastRange(l.feed)?.end ? dayBefore(lastRange(l.feed)!.end!) : null,
      staged: l.staged,
    };
  };
  const from = (a: AccountOf, what: (a: AccountOf) => void) => {
    opener = document.getElementById(`cm-${a.id}-btn`);
    what(a);
  };
  const handDone: ComponentProps<typeof AdjustDialog>['ondone'] = async (r) => {
    if (r.kind === 'unknown') return void (await invalidateAll());
    if (r.kind === 'reload') return location.reload();
    const adjust = adjusting !== null;
    adjusting = null;
    setting = null;
    await invalidateAll();
    const posted = r.answer.posted;
    if (!posted) return;
    note = { kind: adjust ? 'adjustment' : 'opening', jid: journalId(posted.journalNumber), text: r.summary.text, amount: r.summary.amount, entryId: posted.entryId };
  };
  const entryHref = (entryId: string) => `/transactions?${new URLSearchParams({ entity: data.entityId ?? '', entry: entryId })}`;
  const owed = $derived(t.owed === null ? null : owedLine(t.owed, t.net, t.netOf));
</script>

<svelte:head><title>Custodial Accounts · Polycarpic</title></svelte:head>

<SectionNav />

<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
  <p class="text-muted-foreground m-0 text-[13px]">{CREATE_COPY.intro}</p>
  {#if data.canManage}
    <button
      type="button"
      bind:this={opener}
      aria-haspopup="dialog"
      onclick={() => (creating = true)}
      class="bg-primary text-primary-foreground focus-visible:ring-ring inline-flex items-center justify-center gap-2 rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none max-md:min-h-11 max-md:w-full"
      ><Icon name="plus" class="size-4" />{CREATE_COPY.open}</button
    >
  {/if}
</div>

{#if creating && data.entityId}
  <NewAccountDialog entity={{ id: data.entityId, name: data.entity?.name ?? 'this entity' }} returnFocus={() => opener} onadded={(n) => (added = n)} onclose={() => (creating = false)} />
{/if}
{#if added}
  <div role="status" class="bg-card text-card-foreground border-border fixed right-4 bottom-4 z-30 flex max-w-sm items-start gap-3 rounded-lg border px-4 py-3 text-[13px] shadow-lg">
    <Icon name="check" class="mt-0.5 size-4 shrink-0" />
    <span>{CREATE_COPY.added(added)} <a href="/custodial-accounts/connections" class="underline underline-offset-2">{CREATE_COPY.openConnections}</a></span>
    <button type="button" aria-label="Dismiss" onclick={() => (added = null)} class="focus-visible:ring-ring -m-1 rounded-sm p-1 focus-visible:ring-2 focus-visible:outline-none"><Icon name="x" class="size-4" /></button>
  </div>
{/if}

<div class="flex flex-col gap-0">
  <section class="bg-card text-card-foreground border-border rounded-lg border p-6 shadow-xs" aria-labelledby="custodial-totals">
    <h2 id="custodial-totals" class="flex flex-wrap items-baseline gap-2 text-base font-semibold">
      All custodial accounts
      {#if t.count > 0}<span class="text-muted-foreground text-[13px] font-normal">{countOf(t.count)}</span>{/if}
    </h2>
    {#if t.count === 0}
      <p class="text-muted-foreground py-2 text-[13px]">
        No custodial accounts yet. Each bank, brokerage or credit card account this entity holds gets its own card here, with its book value and cash.
        {data.canManage ? 'Add the first with New account. Its menu then holds what you can post on it, such as its opening balance.' : 'An owner or manager of this entity adds them.'}
      </p>
    {:else}
      <div class="mt-3.5 grid grid-cols-2 gap-4 min-[1101px]:grid-cols-4">
        <Fig large label="Market value · EOD" fig={figure(t.market, 'No price yet')} />
        <Fig large label="Book value · GL" fig={figure(t.book, 'No price yet')} />
        <Fig large label="Cash" fig={figure(t.cash, 'No price yet')} />
        <Fig large label="Unrealized" fig={figure(t.unrealized, 'No price yet', true)} />
      </div>
      <!-- Only while some asset account shows a dash: with cash alone (or no asset account) there is nothing a price would change. -->
      {#if !data.pricesAvailable && t.market === null}
        <p class="text-muted-foreground mt-3 text-[13px]">Prices are not available yet, so market value and Unrealized show only for accounts that hold cash alone.</p>
      {/if}
      {#if owed}
        <p class="text-muted-foreground mt-3 text-[13px]">
          Assets only. Owed on credit cards <span class="font-mono">{owed.owed}</span>{#if owed.net !== null}, {owed.netWord} <span class="font-mono">{owed.net}</span>{/if}.
        </p>
      {/if}
    {/if}
  </section>

  {#if t.count > 0}
    <div class="mt-5 mb-1 flex items-center gap-2.5">
      <span class="text-muted-foreground text-[13px]">Group by</span>
      <div class="bg-muted inline-flex gap-0.5 rounded-md p-1" role="group" aria-label="Group accounts by">
        {#each [['institution', 'Institution'], ['type', 'Account type']] as [value, label] (value)}
          <button
            type="button"
            aria-pressed={by === value}
            onclick={() => pick(value as GroupBy)}
            class="focus-visible:ring-ring cursor-pointer rounded-sm px-3.5 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none {by === value
              ? 'bg-card text-foreground shadow-xs'
              : 'text-muted-foreground'}">{label}</button
          >
        {/each}
      </div>
    </div>

    {#each groups as g, i (g.key)}
      <!-- The id is the grouping and the position, never the key: an institution key holds spaces, and aria-labelledby splits on them. -->
      <section aria-labelledby="group-{by}-{i}">
        <div class="mt-5 mb-2.5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 id="group-{by}-{i}" class="flex items-baseline gap-2 text-[15px] font-semibold">
            {g.label}
            <span class="text-muted-foreground font-normal">{countOf(g.count)}</span>
          </h2>
          <div class="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
            {#each [['Market', figure(g.market, 'No price yet')], ['Book', figure(g.book, 'No price yet')], ['Cash', figure(g.cash, 'Not applicable')]] as const as [label, fig] (label)}
              <span class="inline-flex items-baseline gap-1.5 whitespace-nowrap">
                <span class="text-muted-foreground font-mono text-[11px] font-medium tracking-[0.06em] uppercase">{label}</span>
                <span class="font-mono font-semibold tabular-nums">{#if fig.label}<span aria-label={fig.label}>{fig.text}</span>{:else}{fig.text}{/if}</span>
              </span>
            {/each}
          </div>
        </div>
        <div class="flex flex-col gap-6">
          {#each g.accounts as account (account.id)}
            <AccountCard {account} linked={data.linked[account.id] ?? null} onadjust={() => from(account, (a) => (adjusting = a))} onopening={() => from(account, (a) => (setting = a))} onentry={() => from(account, (a) => (entering = a))} onmove={() => from(account, (a) => (moving = a))} entityId={data.entityId} />
          {/each}
        </div>
      </section>
    {/each}
  {/if}
</div>

{#if adjusting && data.entityId && targetOf(adjusting)}
  <AdjustDialog entityId={data.entityId} entity={data.entity?.name ?? 'this entity'} target={targetOf(adjusting)!} accounts={data.entryAccounts} returnFocus={back} onclose={() => (adjusting = null)} ondone={handDone} />
{/if}
{#if setting && data.entityId && targetOf(setting)}
  {@const t = targetOf(setting)!}
  <OpeningDialog
    entityId={data.entityId}
    entity={data.entity?.name ?? 'this entity'}
    account={{ ...t.account, contra: false, inactive: false }}
    linked={{ custodialName: t.custodialName, institution: t.institution, last4: t.last4, accountType: t.accountType, feedStart: t.feedStart }}
    returnFocus={back}
    onclose={() => (setting = null)}
    ondone={handDone}
  />
{/if}
{#if entering && data.entityId && data.linked[entering.id]?.account}
  <EntryDialog entity={data.entity?.name ?? 'this entity'} entityId={data.entityId} accounts={data.entryAccounts} startAccount={data.linked[entering.id]!.account!.id} returnFocus={back} onclose={() => (entering = null)} ondone={async (r) => { entering = null; await handDone(r); }} />
{/if}
{#if moving && data.entityId && data.linked[moving.id]}
  <MoveFeedDialog
    entityId={data.entityId}
    custodialId={moving.id}
    name={moving.name}
    accountLine={data.linked[moving.id]!.account ? `${data.linked[moving.id]!.account!.number} ${data.linked[moving.id]!.account!.name}` : moving.name}
    feed={data.linked[moving.id]!.feed}
    secondStep={data.secondStep}
    returnFocus={back}
    onclose={() => (moving = null)}
    ondone={async (r) => {
      const was = moving;
      moving = null;
      await invalidateAll();
      if ('feedStart' in r && was) moved = { text: MOVE_COPY.toast(was.name, r.feedStart, r.waiting), waiting: r.waiting > 0 };
    }}
  />
{/if}
{#if moved}
  <div class="txn">
    {#key moved}<Toast bind:value={moved} ondismiss={() => (moved = null)}>
      <span class="icon toast-icon"><Icon name="circle-check" class="" /></span>
      <span>{moved.text}</span>
      {#if moved.waiting}<a class="toast-action" href="/transactions">Open For review</a>{/if}
    </Toast>{/key}
  </div>
{/if}
{#if note}{#key note}<JournalToast bind:note href={entryHref(note.entryId)} ondismiss={() => (note = null)} />{/key}{/if}
