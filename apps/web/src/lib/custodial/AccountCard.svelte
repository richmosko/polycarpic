<script lang="ts">
  import { figure, maskOf } from './display';
  import Fig from './Fig.svelte';
  import CardMenu from './CardMenu.svelte';
  import Icon from '../shell/Icon.svelte';
  import FeedDetails from './FeedDetails.svelte';
  import { FEED_COPY, feedState, sourceLine } from './feed';
  import { adjustmentsLine, type LinkedCard } from './linked';
  import type { AccountView } from './view';

  type Props = { account: AccountView; entityId?: string | null; linked?: LinkedCard | null; onadjust?: () => void; onopening?: () => void; onentry?: () => void; onmove?: () => void };
  let { account, entityId = null, linked = null, onadjust, onopening, onentry, onmove }: Props = $props();
  let expanded = $state(false);
  const feed = $derived(linked?.feed ?? null);
  const kept = $derived(feed ? feedState(feed) !== 'fed' : false);
  const adjusted = $derived(linked ? adjustmentsLine(linked.adjustments) : null);
  const card = $derived(account.accountType === 'credit_card');
  const mask = $derived(maskOf(account.numberLast4));
</script>

<article class="bg-card text-card-foreground border-border rounded-lg border p-6 shadow-xs" data-testid="custodial-card">
  <div class="flex items-center justify-between gap-3">
    <div class="flex min-w-0 items-center gap-1.5">
    <!-- POLY-221 C5: the app's one disclosure pattern, a left chevron: right when closed, turned down when open; the card menu keeps the right. -->
    {#if feed}
      <button type="button" class="hover:bg-accent focus-visible:ring-ring -ml-1.5 inline-flex size-7 flex-none items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none max-md:size-11" aria-expanded={expanded} aria-controls="details-{account.id}" aria-label="{expanded ? 'Hide' : 'Show'} {account.name} details" data-testid="card-disclosure" onclick={() => (expanded = !expanded)}>
        <Icon name="chevronRight" class="size-4 transition-transform motion-reduce:transition-none {expanded ? 'rotate-90' : ''}" />
      </button>
    {/if}
    <h3 class="flex min-w-0 items-baseline gap-2 text-base font-semibold">
      <span class="min-w-0 truncate">{account.name}</span>
      {#if mask}<span class="text-muted-foreground font-mono text-[13px] font-normal max-md:hidden" title="Account number ending {account.numberLast4}">{mask}</span>{/if}
      <span class="text-muted-foreground text-[13px] font-normal max-md:hidden">{account.institution}</span>
    </h3>
    </div>
    <div class="flex shrink-0 items-center gap-2">
      {#if kept}<span class="border-border max-md:hidden text-muted-foreground inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs" title={FEED_COPY.keptTip}><Icon name="pen-line" class="size-3" />{FEED_COPY.keptBadge}</span>{/if}
      {#if linked?.account && onadjust && onopening && onentry && onmove}<CardMenu id={account.id} name={account.name} {linked} {onadjust} {onopening} {onentry} {onmove} />{/if}
    </div>
  </div>
  {#if feed}<p class="text-muted-foreground m-0 mt-1 text-xs max-md:hidden" data-testid="feed-source">{sourceLine(feed)}</p>{/if}
  <p class="text-muted-foreground m-0 mt-1 hidden text-xs max-md:block"><span class="font-mono">{mask}</span> {account.institution}{feed ? ` · ${sourceLine(feed)}` : ''}</p>
  {#if kept}<span class="border-border text-muted-foreground mt-2 hidden w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-xs max-md:inline-flex" title={FEED_COPY.keptTip}><Icon name="pen-line" class="size-3" />{FEED_COPY.keptBadge}</span>{/if}
  <div class="mt-3.5 grid grid-cols-2 gap-4 min-[1101px]:grid-cols-4">
    <Fig label="Market value · EOD" fig={figure(account.market, 'No price yet')} />
    <Fig label="Book value · GL" fig={figure(account.book, 'No price yet')} />
    <Fig label="Cash" fig={figure(account.cash, 'Not applicable')} />
    <Fig label="Unrealized" fig={figure(account.unrealized, card ? 'Not applicable' : 'No price yet', true)} />
  </div>
  {#if adjusted}
    <div class="border-border mt-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t pt-3.5" data-testid="adjustments-by-hand">
      <div>
        <h4 class="m-0 text-sm font-medium">Adjustments by hand</h4>
        <p class="text-muted-foreground m-0 mt-1 text-xs">{adjusted}</p>
      </div>
    </div>
  {/if}
  {#if feed && expanded}<div id="details-{account.id}"><FeedDetails id={account.id} {feed} {entityId} /></div>{/if}
</article>
