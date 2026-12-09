<script lang="ts">
  // The ledger fingerprint panel (DESIGN flow 5.18, #done): Journal ID, version, the 64 characters in eight groups, Copy, and the gloss.
  import Icon from '../shell/Icon.svelte';
  import { copyLine, hashGroups, hashSpaced, jeId } from './format';
  import { btnSm } from './styles';

  let { number, alg, hash, id }: { number: string; alg: number; hash: string; id: string } = $props();
  let copied = $state(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(copyLine(number, alg, hash));
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      copied = false;
    }
  }
</script>

<div role="group" aria-labelledby={id} class="flex flex-col gap-2.5 rounded-lg border border-[color-mix(in_srgb,var(--primary)_30%,var(--border))] bg-[color-mix(in_srgb,var(--primary)_5%,var(--card))] px-[18px] py-4">
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
    <span class="text-muted-foreground text-xs font-medium tracking-[0.06em] uppercase" {id}>Ledger fingerprint</span>
    <span class="font-mono text-sm font-semibold">{jeId(number)}</span>
    <span class="border-border text-muted-foreground rounded-full border px-2 py-0.5 text-xs" title="Fingerprint version {alg}: a SHA-256 hash chain">v{alg}</span>
    <button type="button" class="{btnSm} ml-auto max-[760px]:ml-0" aria-label="Copy the ledger fingerprint: Journal ID, version and the 64 characters" onclick={copy}><Icon name={copied ? 'check' : 'copy'} class="size-4" />{copied ? 'Copied' : 'Copy'}</button>
  </div>
  <p class="m-0 grid grid-cols-[repeat(4,max-content)] gap-x-3.5 gap-y-1 font-mono text-[15px] tracking-[0.04em] max-md:grid-cols-[repeat(2,max-content)]" aria-label="Fingerprint {hashSpaced(hash)}">
    {#each hashGroups(hash) as g, i (i)}<span>{g}</span>{/each}
  </p>
  <p class="text-muted-foreground m-0 max-w-[70ch] text-xs">A code computed from every posted entry up to {jeId(number)}, in order (a SHA-256 hash chain). Change any of those entries and the code changes. Copy puts the Journal ID, the version and the code on one line.</p>
</div>
