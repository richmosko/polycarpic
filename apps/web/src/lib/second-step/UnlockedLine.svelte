<script lang="ts">
  // DESIGN 5.11, Locked entities, after set-up: the status line takes focus and stays until dismissed.
  import { onMount } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import { unlockedLine } from '../shell/locked-copy';

  let { count, ondismiss }: { count: number; ondismiss: () => void } = $props();
  let line = $state<HTMLElement | null>(null);
  // After the closing dialog has put focus back where it was, or the line would lose it again.
  onMount(() => {
    const timer = setTimeout(() => line?.focus(), 50);
    return () => clearTimeout(timer);
  });
</script>

<div bind:this={line} role="status" tabindex="-1" class="bg-secondary text-secondary-foreground focus-visible:ring-ring mb-4 flex items-center gap-2 rounded-md px-4 py-2.5 text-[13px] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none">
  <Icon name="circle-check" class="text-positive size-4 shrink-0" />
  <span class="min-w-0 flex-1"><strong>Multi-factor authentication is on.</strong> {unlockedLine(count)}</span>
  <button type="button" aria-label="Dismiss" onclick={ondismiss} class="hover:bg-accent focus-visible:ring-ring flex size-7 shrink-0 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none max-md:size-11"><Icon name="x" class="size-4" /></button>
</div>
