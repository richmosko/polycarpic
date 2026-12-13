<script lang="ts">
  import { figure, maskOf } from './display';
  import Fig from './Fig.svelte';
  import CardMenu from './CardMenu.svelte';
  import { adjustmentsLine, type LinkedCard } from './linked';
  import type { AccountView } from './view';

  let { account, linked = null, onadjust, onopening }: { account: AccountView; linked?: LinkedCard | null; onadjust?: () => void; onopening?: () => void } = $props();
  const adjusted = $derived(linked ? adjustmentsLine(linked.adjustments) : null);
  const card = $derived(account.accountType === 'credit_card');
  const mask = $derived(maskOf(account.numberLast4));
</script>

<article class="bg-card text-card-foreground border-border rounded-lg border p-6 shadow-xs" data-testid="custodial-card">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <h3 class="flex min-w-0 items-baseline gap-2 text-base font-semibold">
      <span class="min-w-0 break-words">{account.name}</span>
      {#if mask}<span class="text-muted-foreground font-mono text-[13px] font-normal" title="Account number ending {account.numberLast4}">{mask}</span>{/if}
      <span class="text-muted-foreground text-[13px] font-normal">{account.institution}</span>
    </h3>
    {#if linked?.canAdjust && onadjust && onopening}<CardMenu id={account.id} name={account.name} {linked} {onadjust} {onopening} />{/if}
  </div>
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
      <a class="text-[13px] underline underline-offset-2" href="/transactions">See them on Posted</a>
    </div>
  {/if}
</article>
