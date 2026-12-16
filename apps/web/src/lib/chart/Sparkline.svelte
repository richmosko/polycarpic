<script lang="ts">
  // One series as a line (DESIGN §5.2 "Sparkline"): --chart-1, no fill, no axis, no colour for direction, filling the box its caller sizes.
  // What the series is (book value now, market value in POLY-M4) is the caller's, and so is the accessible name. Under two points it draws nothing.
  import { sparkPoints } from './sparkline';

  let { values, label }: { values: readonly string[]; label: string } = $props();
  const W = 80;
  const H = 24;
  const points = $derived(sparkPoints(values, W, H));
</script>

{#if points}
  <svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" role="img" aria-label={label} class="block size-full overflow-visible" data-testid="account-spark"
    ><polyline {points} fill="none" stroke="var(--chart-1)" stroke-width="1.5" vector-effect="non-scaling-stroke" /></svg
  >
{/if}
