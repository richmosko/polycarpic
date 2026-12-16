<script lang="ts">
  // The net-worth hero at book value (DESIGN §5.2 #dashboard-book): figure, 1-month change, the basis line, and the 1 month / 1 year chart.
  import { withEntity } from '../shell/shell-data';
  import { chartDates } from './compose';
  import { changeLine, seriesPaths } from './view';

  type Point = { date: string; netWorth: string };
  let {
    entity,
    figure,
    change,
    hasEntries,
    series,
    range = $bindable('1m'),
  }: {
    entity: string;
    figure: string;
    change: { amount: string; percent: string | null } | null;
    hasEntries: boolean;
    series: { '1m': Point[]; '1y': Point[] };
    /** The chosen range; the Accounts card's sparklines follow it. */
    range?: '1m' | '1y';
  } = $props();

  const W = 600;
  const H = 160;
  const RANGES = [
    { key: '1m', label: '1 month' },
    { key: '1y', label: '1 year' },
  ] as const;
  const points = $derived(series[range]);
  const paths = $derived(seriesPaths(points, W, H));
  const dates = $derived(points.length > 0 ? chartDates(points[0]!.date, points[points.length - 1]!.date) : null);
  const line = $derived(change ? changeLine(change.amount, change.percent) : null);

  function onkey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const i = RANGES.findIndex((r) => r.key === range);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? RANGES.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : RANGES.length - 1)) % RANGES.length;
    range = RANGES[next]!.key;
    (e.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  }
</script>

<section class="bg-card text-card-foreground border-border mb-6 rounded-lg border p-6 shadow-xs" aria-labelledby="nw-eyebrow" data-testid="net-worth">
  <div class="flex items-start justify-between gap-3 max-md:flex-col">
    <div class="min-w-0">
      <h2 id="nw-eyebrow" class="text-muted-foreground mb-1.5 font-mono text-[11px] font-medium tracking-[0.06em] uppercase">Net worth</h2>
      <div class="flex flex-wrap items-baseline gap-3">
        <a
          href={withEntity('/general-ledger', entity)}
          data-testid="net-worth-figure"
          class="focus-visible:ring-ring rounded-sm text-[32px] font-bold tabular-nums hover:underline hover:underline-offset-3 focus-visible:underline focus-visible:ring-2 focus-visible:outline-none max-md:text-[28px]">{figure}</a
        >
        {#if line}
          <span
            data-testid="net-worth-change"
            class={['inline-flex items-center gap-1 text-sm font-medium', line.tone === 'positive' && 'text-positive', line.tone === 'negative' && 'text-destructive', line.tone === 'neutral' && 'text-muted-foreground']}
            >{line.text} 1 month change</span
          >
        {/if}
      </div>
      <p class="text-muted-foreground mt-1 text-xs">At book value: the ledger’s cost basis from posted entries, not market value.</p>
    </div>
    {#if hasEntries}
      <div role="tablist" aria-label="Chart range" class="bg-muted inline-flex shrink-0 gap-0.5 rounded-md p-1">
        {#each RANGES as r (r.key)}
          <button
            type="button"
            role="tab"
            id="nw-tab-{r.key}"
            aria-selected={range === r.key}
            aria-controls="nw-chart"
            tabindex={range === r.key ? 0 : -1}
            onclick={() => (range = r.key)}
            onkeydown={onkey}
            class={[
              'focus-visible:ring-ring rounded-sm px-3.5 py-1.5 text-[13px] font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none max-md:min-h-11',
              range === r.key ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground',
            ]}>{r.label}</button
          >
        {/each}
      </div>
    {/if}
  </div>
  {#if hasEntries && dates}
    <div id="nw-chart" role="tabpanel" aria-labelledby="nw-tab-{range}" class="mt-4" data-testid="net-worth-chart">
      <svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" role="img" aria-label={dates.label} class="block h-40 w-full">
        <defs>
          <linearGradient id="nw-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" style="stop-color: var(--chart-1); stop-opacity: 0.25" />
            <stop offset="1" style="stop-color: var(--chart-1); stop-opacity: 0" />
          </linearGradient>
        </defs>
        <path d={paths.area} fill="url(#nw-fill)" />
        <path d={paths.line} fill="none" stroke="var(--chart-1)" stroke-width="2" vector-effect="non-scaling-stroke" />
      </svg>
      <p class="text-muted-foreground mt-1.5 flex justify-between text-xs" aria-hidden="true"><span>{dates.first}</span><span>{dates.last}</span></p>
    </div>
  {:else}
    <p class="border-border text-muted-foreground mt-4 rounded-md border border-dashed px-3 py-6 text-center text-[13px]" data-testid="chart-empty">The chart starts with the first posted entry.</p>
  {/if}
</section>
