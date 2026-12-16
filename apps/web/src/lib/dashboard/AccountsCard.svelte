<script lang="ts">
  // Accounts at book value, by nature class then Credit cards (DESIGN §5.2 #dashboard-book, #dashboard-seedless).
  // Each row: its sparkline over the hero's range (cash and card rows) and when its feed last ran (DESIGN §5.2 "Last fed", "Sparkline").
  import Sparkline from '../chart/Sparkline.svelte';
  import { formatMoney } from '../format/money';
  import Icon from '../shell/Icon.svelte';
  import { withEntity } from '../shell/shell-data';
  import type { AccountGroupView, Range } from './compose';
  import { fedText, fedTitle, sparkLabel } from './view';

  let {
    entity,
    groups,
    hasAccounts,
    canManage,
    range,
    span,
    now,
  }: {
    entity: string;
    groups: AccountGroupView[];
    hasAccounts: boolean;
    canManage: boolean;
    /** The hero's range, and its first and last dates, which every sparkline is drawn and named over. */
    range: Range;
    span: { first: string; last: string } | null;
    /** The moment the page was read, so the last-fed text agrees between server and browser. */
    now: string;
  } = $props();
  const clock = $derived(new Date(now));
  const to = $derived(withEntity('/custodial-accounts', entity));
  const gl = $derived(withEntity('/general-ledger', entity));
  const link = 'focus-visible:ring-ring rounded-sm focus-visible:ring-2 focus-visible:outline-none';
</script>

<section class="bg-card text-card-foreground border-border min-w-0 rounded-lg border p-6 shadow-xs" aria-labelledby="dash-accounts" data-testid="accounts-card">
  <h2 id="dash-accounts" class="font-heading mb-3 text-[17px] font-semibold">Accounts</h2>
  {#if !hasAccounts}
    {#if canManage}
      <p class="text-muted-foreground py-2 text-[13px]"><strong class="text-foreground font-semibold">No accounts yet.</strong> Add the bank, brokerage and credit card accounts this entity holds, and their balances show here.</p>
      <a href={to} class="bg-primary text-primary-foreground focus-visible:ring-ring mt-2 inline-flex min-h-8 items-center rounded-md px-3 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none max-md:min-h-11">Go to Custodial Accounts</a>
    {:else}
      <p class="text-muted-foreground py-2 text-[13px]"><strong class="text-foreground font-semibold">No accounts yet.</strong> A manager or owner of this entity adds them, and their balances show here.</p>
    {/if}
  {:else}
    {#each groups as g (g.key)}
      <div class="account-group [&+&]:mt-2" data-testid="account-group" data-group={g.key}>
        <h3 class="border-border flex items-center gap-3 border-b py-2.5 text-sm font-semibold">
          <span class="min-w-0 truncate">{g.label}</span>
          <a href={to} class="{link} ml-auto font-mono tabular-nums hover:underline hover:underline-offset-3 focus-visible:underline">{formatMoney(g.book)}</a>
        </h3>
        <ul>
          {#each g.accounts as a (a.key)}
            {@const spark = a.spark ? a.spark[range] : null}
            {@const drawn = spark !== null && spark.length >= 2 && span !== null}
            <li>
              <a
                href={a.to === 'custodial' ? to : gl}
                class={[
                  link,
                  'account-row group border-border grid items-center gap-x-3 border-b py-3 max-md:items-start max-md:gap-y-1.5',
                  a.spark ? 'grid-cols-[32px_minmax(0,1fr)_80px_112px] max-md:grid-cols-[32px_minmax(0,1fr)_auto]' : 'grid-cols-[32px_minmax(0,1fr)_auto]',
                ]}
                data-testid="account-row"
              >
                <span aria-hidden="true" class={['bg-secondary text-secondary-foreground grid size-8 place-items-center rounded-full text-[13px] font-semibold', drawn && 'max-md:row-span-2']}>{a.initial}</span>
                <span class="min-w-0">
                  <span class="name block truncate text-sm font-medium group-hover:underline group-hover:underline-offset-3 group-focus-visible:underline max-md:overflow-visible max-md:whitespace-normal max-md:[overflow-wrap:anywhere] max-md:[text-overflow:clip]" title={a.name}>{a.name}</span>
                  <span class="text-muted-foreground block truncate text-xs max-md:overflow-visible max-md:whitespace-normal max-md:[overflow-wrap:anywhere] max-md:[text-overflow:clip]">{a.subtype}</span>
                </span>
                {#if a.spark}
                  <!-- The slot is kept on a wide screen so balances line up; on a phone the line takes its own row under the figures, or none. -->
                  <span
                    class={['spark-slot block h-6 w-20 max-md:col-span-2 max-md:col-start-2 max-md:row-start-2 max-md:w-full', !drawn && 'max-md:hidden']}
                    aria-hidden={drawn ? undefined : 'true'}
                    data-testid="spark-slot"
                  >
                    {#if drawn && spark && span}<Sparkline values={spark.map((p) => p.book)} label={sparkLabel(spark, g.key === 'credit_card' ? 'owed' : 'balance', span.first, span.last)} />{/if}
                  </span>
                {/if}
                <span class="flex min-w-0 flex-col items-end gap-0.5 max-md:col-start-3 max-md:row-start-1">
                  <span class="balance text-right font-mono text-sm whitespace-nowrap tabular-nums">{formatMoney(a.book)}</span>
                  {#if a.fed}
                    <span class={['fed text-xs whitespace-nowrap', a.fed.stale && 'is-stale', a.fed.stale ? 'text-foreground font-semibold' : 'text-muted-foreground']} data-testid="account-fed" data-stale={a.fed.stale}>
                      {#if a.fed.at}
                        <time class="inline-flex items-center gap-1" datetime={a.fed.at} title={fedTitle(a.fed.at, a.fed.attention)}
                          >{#if a.fed.stale}<Icon name="alert" class="text-warning size-[13px] shrink-0" />{/if}{fedText(a.fed.at, clock)}</time
                        >
                      {:else}
                        <span class="inline-flex items-center gap-1" title={a.fed.attention ? 'Its connection needs attention: Custodial Accounts › Connections.' : undefined}
                          >{#if a.fed.stale}<Icon name="alert" class="text-warning size-[13px] shrink-0" />{/if}{fedText(null, clock)}</span
                        >
                      {/if}
                    </span>
                  {/if}
                </span>
              </a>
            </li>
          {/each}
        </ul>
      </div>
    {/each}
  {/if}
</section>
