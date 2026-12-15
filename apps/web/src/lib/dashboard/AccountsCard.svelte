<script lang="ts">
  // Accounts at book value, by nature class then Credit cards (DESIGN §5.2 #dashboard-book, #dashboard-seedless).
  import { formatMoney } from '../format/money';
  import { withEntity } from '../shell/shell-data';
  import type { AccountGroupView } from './compose';

  let { entity, groups, hasAccounts, canManage }: { entity: string; groups: AccountGroupView[]; hasAccounts: boolean; canManage: boolean } = $props();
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
      <div class="[&+&]:mt-2" data-testid="account-group" data-group={g.key}>
        <h3 class="border-border flex items-center gap-3 border-b py-2.5 text-sm font-semibold">
          <span class="min-w-0 truncate">{g.label}</span>
          <a href={to} class="{link} ml-auto font-mono tabular-nums hover:underline hover:underline-offset-3 focus-visible:underline">{formatMoney(g.book)}</a>
        </h3>
        <ul>
          {#each g.accounts as a (a.key)}
            <li>
              <a href={a.to === 'custodial' ? to : gl} class="{link} group border-border grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-3 border-b py-3" data-testid="account-row">
                <span aria-hidden="true" class="bg-secondary text-secondary-foreground grid size-8 place-items-center rounded-full text-[13px] font-semibold">{a.initial}</span>
                <span class="min-w-0">
                  <span class="block truncate text-sm font-medium group-hover:underline group-hover:underline-offset-3 group-focus-visible:underline">{a.name}</span>
                  <span class="text-muted-foreground block truncate text-xs">{a.subtype}</span>
                </span>
                <span class="text-right font-mono text-sm whitespace-nowrap tabular-nums">{formatMoney(a.book)}</span>
              </a>
            </li>
          {/each}
        </ul>
      </div>
    {/each}
  {/if}
</section>
