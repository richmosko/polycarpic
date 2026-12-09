<script lang="ts">
  // The Last export card (R8): the receipt's time, file name and head from `lastExport`, and the entries posted since. Absent: "None yet".
  import Icon from '../shell/Icon.svelte';
  import { copyLine, hashShort, hashSpaced, jeId, whenLabel } from './format';
  import { btnGhost, card, cardHead, cardTitle, mono, sub } from './styles';

  let {
    receipt,
    since,
  }: {
    receipt: { at: string; byYou: boolean; fileName: string; head: { number: string; alg: number; hash: string } | null } | null;
    since: string | null;
  } = $props();
  let copied = $state(false);
  async function copy() {
    if (!receipt?.head) return;
    try {
      await navigator.clipboard.writeText(copyLine(receipt.head.number, receipt.head.alg, receipt.head.hash));
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      copied = false;
    }
  }
</script>

<section class={card} aria-labelledby="rc-title">
  <div class={cardHead}><h2 class={cardTitle} id="rc-title">Last export</h2></div>
  {#if receipt}
    <div class="border-border flex flex-col gap-1 rounded-md border px-3 py-2.5 text-[13px]" aria-label="Last export">
      <div class="flex flex-wrap items-center gap-2">
        <span class="bg-[color-mix(in_srgb,var(--positive)_14%,var(--card))] text-positive inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"><Icon name="check" class="size-3" />Exported</span>
        <span>{whenLabel(receipt.at)} by {receipt.byYou ? 'you' : 'another owner'} · <span class={mono}>{receipt.fileName}</span></span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class={sub}>Ledger fingerprint</span>
        {#if receipt.head}
          <span class="font-mono text-xs font-semibold">{jeId(receipt.head.number)}</span>
          <span class="font-mono text-xs [overflow-wrap:anywhere]" title={hashSpaced(receipt.head.hash)}>{hashShort(receipt.head.hash)}</span>
          <button type="button" class="{btnGhost} text-xs" aria-label="Copy the ledger fingerprint of the last export" onclick={copy}><Icon name={copied ? 'check' : 'copy'} class="size-3.5" />{copied ? 'Copied' : 'Copy'}</button>
        {:else}
          <span class="border-border text-muted-foreground rounded-full border px-2 py-0.5 text-xs">None yet</span>
          <span class={sub}>No entries were posted when it was exported.</span>
        {/if}
      </div>
      {#if since || (receipt.head && !receipt.byYou)}<span class={sub}>{since ?? ''}{receipt.head && !receipt.byYou ? `${since ? ' ' : ''}Every owner was emailed this fingerprint.` : ''}</span>{/if}
    </div>
  {:else}
    <p class="{sub} m-0">None yet. Each export is listed here with its ledger fingerprint; the file itself stays with you.</p>
  {/if}
</section>
