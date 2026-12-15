<script lang="ts">
  // Summary: assets and liabilities as proportional bars with a legend in whole dollars (DESIGN §5.2 #dashboard-book).
  import { withEntity } from '../shell/shell-data';
  import type { LegendRow } from './compose';

  let { entity, assets, liabilities }: { entity: string; assets: LegendRow[]; liabilities: LegendRow[] } = $props();
  const sides = $derived([
    { key: 'assets', label: 'Assets', rows: assets },
    { key: 'liabilities', label: 'Liabilities', rows: liabilities },
  ].filter((s) => s.rows.length > 0));
  const href = (r: LegendRow): string => withEntity(r.to === 'custodial' ? '/custodial-accounts' : '/general-ledger', entity);
</script>

<section class="bg-card text-card-foreground border-border min-w-0 rounded-lg border p-6 shadow-xs" aria-labelledby="dash-summary" data-testid="summary-card">
  <h2 id="dash-summary" class="font-heading mb-3 text-[17px] font-semibold">Summary</h2>
  {#if sides.length === 0}
    <p class="text-muted-foreground py-2 text-[13px]">Assets and liabilities show here once an account holds a posted entry.</p>
  {:else}
    {#each sides as s, i (s.key)}
      <div class={i > 0 ? 'mt-5' : 'mt-3'} data-testid="summary-{s.key}">
        <h3 class="text-muted-foreground font-mono text-[11px] font-medium tracking-[0.06em] uppercase">{s.label}</h3>
        <div class="mt-2 mb-3 flex h-2 overflow-hidden rounded-full" aria-hidden="true">
          {#each s.rows as r (r.key)}<div style:width="{r.width}%" style:background={r.color}></div>{/each}
        </div>
        <ul class="flex flex-col gap-1.5">
          {#each s.rows as r (r.key)}
            <li>
              <a href={href(r)} class="group focus-visible:ring-ring flex items-center gap-2 rounded-sm text-[13px] focus-visible:ring-2 focus-visible:outline-none" data-testid="legend-row">
                <span aria-hidden="true" class="size-2 shrink-0 rounded-full" style:background={r.color}></span>
                <span class="text-muted-foreground min-w-0 flex-1 truncate group-hover:underline group-hover:underline-offset-3 group-focus-visible:underline">{r.label}</span>
                <span class="font-mono whitespace-nowrap tabular-nums">{r.whole}</span>
              </a>
            </li>
          {/each}
        </ul>
      </div>
    {/each}
  {/if}
</section>
