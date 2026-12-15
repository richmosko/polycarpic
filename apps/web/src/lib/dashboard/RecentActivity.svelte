<script lang="ts">
  // Recent activity: the five latest posted transactions on the entity's custodial accounts (DESIGN §5.2 #dashboard-book, #dashboard-seedless).
  import { withEntity } from '../shell/shell-data';
  import type { ActivityRow } from './activity';

  let { entity, rows, hasAccounts, canManage }: { entity: string; rows: ActivityRow[]; hasAccounts: boolean; canManage: boolean } = $props();
  const all = $derived(withEntity('/transactions', entity));
</script>

<section class="bg-card text-card-foreground border-border min-w-0 rounded-lg border p-6 shadow-xs" aria-labelledby="dash-recent" data-testid="recent-activity">
  <h2 id="dash-recent" class="font-heading mb-3 text-[17px] font-semibold">Recent activity</h2>
  {#if rows.length === 0}
    {#if !hasAccounts}
      <p class="text-muted-foreground py-2 text-[13px]"><strong class="text-foreground font-semibold">No posted transactions yet.</strong></p>
    {:else if canManage}
      <p class="text-muted-foreground py-2 text-[13px]"><strong class="text-foreground font-semibold">No posted transactions yet.</strong> Imported transactions show here once you post them on Transactions; journal entries made by hand show once saved.</p>
      <a href={all} class="border-input bg-card hover:bg-accent focus-visible:ring-ring mt-2 inline-flex min-h-8 items-center rounded-md border px-3 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none max-md:min-h-11">Go to Transactions</a>
    {:else}
      <p class="text-muted-foreground py-2 text-[13px]"><strong class="text-foreground font-semibold">No posted transactions yet.</strong> They show here once a manager or owner posts them.</p>
    {/if}
  {:else}
    <ul>
      {#each rows as r (r.key)}
        <li>
          <a href={r.href} class="group border-border focus-visible:ring-ring grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b py-2.5 focus-visible:ring-2 focus-visible:outline-none" data-testid="activity-row">
            <span class="min-w-0">
              <span class="block truncate text-sm font-medium group-hover:underline group-hover:underline-offset-3 group-focus-visible:underline">{r.name}</span>
              <span class="text-muted-foreground block truncate text-xs">{r.category}</span>
            </span>
            <span class={['font-mono text-sm whitespace-nowrap tabular-nums', r.tone === 'positive' && 'text-positive', r.tone === 'negative' && 'text-destructive']}>{r.amount}</span>
          </a>
        </li>
      {/each}
    </ul>
    <a href={all} class="focus-visible:ring-ring mt-3 inline-flex gap-1.5 rounded-sm text-[13px] font-medium hover:underline hover:underline-offset-3 focus-visible:ring-2 focus-visible:outline-none">All transactions <span aria-hidden="true">→</span></a>
  {/if}
</section>
