<script lang="ts">
  // General Ledger › Balance sheet map (general-ledger.html #map, #map-loss, #map-empty). Every label is a Svelte text node (G12): names and
  // amounts are never put in as HTML. Laid out again when the card's width changes; at 760px and below the equation shows instead.
  import type { ChartPeriod } from '../accounts/types';
  import { withEntity } from '../shell/shell-data';
  import { longDate } from '../transactions/format';
  import { layoutMap, type MapRow } from './map';

  let { rows, gl, entityId, entityName }: { rows: readonly MapRow[]; gl: ChartPeriod; entityId: string; entityName: string } = $props();

  const H = 240;
  let width = $state(900);
  const m = $derived(layoutMap(rows, gl.equity, Math.max(width, 320), H));
  const reg = (id: string) => withEntity(`/general-ledger/accounts/${id}`, entityId);
  const style = (t: { x: number; y: number; w: number; h: number }) => `left:${t.x.toFixed(2)}%;top:${t.y.toFixed(2)}%;width:${t.w.toFixed(2)}%;height:${t.h.toFixed(2)}%`;
  const cls = (t: (typeof m.tiles)[number]) => `tm-tile ${t.deduct ? `tm-deduct tm-deduct-${t.element}` : `tm-${t.element}`}${t.computed ? ' tm-computed' : ''}`;
</script>

<section class="card gl" aria-labelledby="tm-title">
  <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
    <h2 class="m-0 text-base font-semibold" id="tm-title">Balance sheet map</h2>
    {#if !m.empty}<span class="text-muted-foreground text-[13px]">as of {longDate(gl.asOf)}</span>{/if}
  </div>
  {#if m.empty}
    <div class="gl-empty-card" style:padding="8px 0" data-testid="map-empty"><strong>Nothing to draw yet.</strong>{' '}The map draws each balance once an entry posts. Every account is on the <a class="underline" href="#chart">Chart of accounts</a> tab, at $0.00.</div>
  {:else}
    <div class="tm-wide">
      <div class="tm-cols" aria-hidden="true">
        <span><span class="tm-swatch tm-assets"></span>Assets{' '}<span class="mono">{m.totals.assets}</span></span>
        <span
          ><span class="tm-swatch tm-liabilities"></span>Liabilities{' '}<span class="mono">{m.totals.liabilities}</span>{' '}<span class="tm-plus">+</span>{' '}<span class="tm-swatch tm-equity"></span>Equity{' '}<span class="mono">{m.totals.equity}</span></span
        >
      </div>
      <div class="tm-map" role="group" aria-label="Balance sheet map: Assets {m.totals.assets} on the left; Liabilities {m.totals.liabilities} and Equity {m.totals.equity} on the right" bind:clientWidth={width} data-testid="bs-map">
        {#each m.groups as g, i (i)}<span class="tm-group" style={style(g)} aria-hidden="true"></span>{/each}
        {#each m.tiles as t (t.key)}
          {#if t.accountId}
            <a class={cls(t)} href={reg(t.accountId)} style={style(t)} title={t.name} data-testid="gl-map-tile" aria-label={t.name}><span class="tm-inner"><span class="tm-label">{t.label}</span><span class="tm-value">{t.amount}</span></span></a>
          {:else}
            <!-- svelte-ignore a11y_no_noninteractive_tabindex (DESIGN: a computed tile is focusable so a keyboard reader reaches its name; it links nowhere) -->
            <span class={cls(t)} role="img" tabindex="0" style={style(t)} title={t.name} data-testid="gl-map-tile" aria-label={t.name}><span class="tm-inner" aria-hidden="true"><span class="tm-label">{t.label}</span><span class="tm-value">{t.amount}</span></span></span>
          {/if}
        {/each}
      </div>
      <div class="tm-key" aria-hidden="true">
        <span><span class="tm-swatch tm-key-computed"></span>Dashed: worked out from income and expenses</span>
        <span><span class="tm-swatch tm-key-deduct"></span>Striped: an amount taken off, drawn on the other side</span>
      </div>
      <p class="tm-note">Each block’s size is its balance: what {entityName} owns on the left, what it owes and what is left over on the right. The two sides always match.</p>
      {#if m.small.length}
        <p class="tm-note tm-list-head">Too small to label here (point at a block, or tab to it, to see its name):</p>
        <ul class="tm-list" data-testid="map-small">
          {#each m.small as t (t.key)}
            <li>{#if t.accountId}<a href={reg(t.accountId)}>{t.label}</a>{:else}{t.label}{/if}{' '}<span class="mono">{t.amount}</span>{#if t.words}{' · '}{t.words}{/if}</li>
          {/each}
        </ul>
      {/if}
    </div>
    <div class="tm-phone" data-testid="map-narrow">
      <p>The map needs a wider screen. Each balance is on the <a class="underline" href="#chart">Chart of accounts</a> tab.</p>
      <dl class="gl-equation">
        <div><dt>Assets</dt><dd>{m.totals.assets}</dd></div>
        <div><dt>Liabilities</dt><dd>{m.totals.liabilities}</dd></div>
        <div><dt>Equity</dt><dd>{m.totals.equity}</dd></div>
      </dl>
    </div>
  {/if}
</section>
