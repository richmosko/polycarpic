<script lang="ts">
  // #working-start (no header yet, no number) and #working (the header arrived: time and Journal ID, then "records n of N" against its `rows`).
  import Icon from '../shell/Icon.svelte';
  import { clock, count, jeId } from './format';
  import { btnOutline, card, cardHead, cardTitle, sub, wide } from './styles';

  let {
    label,
    started,
    header,
    rows,
    oncancel,
  }: {
    label: string;
    started: string;
    /** The header line's own time and head; null until the first line arrives. */
    header: { at: string; number: string | null; total: number } | null;
    rows: number;
    oncancel: () => void;
  } = $props();

  const pct = $derived(header && header.total > 0 ? Math.min(100, Math.floor((rows / header.total) * 100)) : header ? 100 : 0);
  const mark = 'flex size-6 items-center justify-center rounded-full border';
  const li = 'grid grid-cols-[24px_1fr] items-start gap-2.5 text-sm';
</script>

<section class={card} aria-labelledby="wk-title">
  <div class={cardHead}>
    <h2 class={cardTitle} id="wk-title">Exporting {label}</h2>
    <span class={sub}>Started {clock(started)}</span>
  </div>
  <ol class="m-0 flex list-none flex-col gap-3.5 p-0" role="status" aria-live="polite" aria-label="Export progress">
    {#if header}
      <li class={li}>
        <span class="{mark} text-positive border-transparent bg-[color-mix(in_srgb,var(--positive)_14%,var(--card))]"><Icon name="check" class="size-3.5" /></span>
        <span class="flex min-w-0 flex-col gap-1.5"><strong>Books held at one moment</strong><span class="{sub} text-xs">At {clock(header.at, true)}{header.number ? `, at ${jeId(header.number)}` : ''}. Entries posted after that go in the next export.</span></span>
      </li>
    {:else}
      <li class={li}>
        <span class="{mark} border-primary text-primary border-2"><span class="bg-current size-2 rounded-full"></span></span>
        <span class="flex min-w-0 flex-col gap-1.5"><strong>Holding the books at one moment…</strong><span class="{sub} text-xs">The file is being put together. Its size shows when the download starts.</span></span>
      </li>
    {/if}
    <li class="{li} {header ? '' : 'text-muted-foreground'}">
      <span class="{mark} {header ? 'border-primary text-primary border-2' : 'border-border bg-card text-muted-foreground'}">{#if header}<span class="bg-current size-2 rounded-full"></span>{:else}<Icon name="download" class="size-3.5" />{/if}</span>
      <span class="flex min-w-0 flex-col gap-1.5">
        <strong>Downloading the file</strong>
        {#if header}
          <span class="bg-muted block h-2 max-w-[360px] overflow-hidden rounded-full" role="progressbar" aria-label="Downloading the file" aria-valuemin="0" aria-valuemax={header.total} aria-valuenow={Math.min(rows, header.total)} aria-valuetext="{count(rows)} of {count(header.total)} records"><span class="bg-primary block h-full" style:width="{pct}%"></span></span>
          <span class="{sub} text-xs">{count(rows)} of {count(header.total)} records</span>
        {/if}
      </span>
    </li>
    <li class="{li} text-muted-foreground">
      <span class="{mark} border-border bg-card text-muted-foreground"><Icon name="check" class="size-3.5" /></span>
      <span class="flex min-w-0 flex-col gap-1.5"><strong>Saved, and recorded as an export</strong></span>
    </li>
  </ol>
  <div class="mt-4 flex flex-wrap items-center justify-between gap-4">
    <span class="{sub} max-w-[56ch]">Keep this page open. An export counts only once the whole file is saved; leaving the page or Cancel stops it, and nothing is kept.</span>
    <button type="button" class="{btnOutline} {wide}" onclick={oncancel}>Cancel export</button>
  </div>
</section>
