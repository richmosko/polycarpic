<script lang="ts">
  import type { Figure } from './display';

  let { label, fig, large = false }: { label: string; fig: Figure; large?: boolean } = $props();
</script>

<div class="flex min-w-0 flex-col gap-1">
  <span class="text-muted-foreground font-mono text-[11px] font-medium tracking-[0.06em] whitespace-nowrap uppercase">{label}</span>
  <span
    class="font-mono font-semibold whitespace-nowrap tabular-nums {large ? 'text-lg' : 'text-[15px]'} {fig.tone === 'gain' ? 'text-positive' : ''} {fig.tone === 'loss' ? 'text-destructive' : ''}"
    >{#if fig.label}<span aria-label={fig.label}>{fig.text}</span>{:else}{fig.text}{/if}</span
  >
</div>
