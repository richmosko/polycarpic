<script lang="ts" module>
  export const TOAST_MS = 8000;
</script>

<script lang="ts" generics="T">
  // Every toast in the app (DESIGN § Transactions workflow, Toasts): an x to dismiss it, and it goes by itself after 8 s. The timer pauses
  // while the pointer is over it or focus is inside. A refusal (role alert) never times out.
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';

  // POLY-169 I6 (seceng): the timer only writes state. It clears the bound `value` (the parent's own toast state), so the parent's
  // `{#if}` goes as it does on the x; `ondismiss` is for the x alone.
  let {
    value = $bindable(),
    ondismiss,
    alert = false,
    class: extra = '',
    children,
  }: { value?: T | null; ondismiss: () => void; alert?: boolean; class?: string; children: Snippet } = $props();

  let hovered = $state(false);
  let focused = $state(false);
  let left = TOAST_MS;
  let started = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function run() {
    if (alert || timer) return;
    started = performance.now();
    timer = setTimeout(() => (value = null), left);
  }
  function pause() {
    if (!timer) return;
    clearTimeout(timer);
    timer = undefined;
    left = Math.max(0, left - (performance.now() - started));
  }
  $effect(() => {
    if (hovered || focused) pause();
    else run();
  });
  onMount(() => () => clearTimeout(timer));
</script>

<div
  class={extra ? `toast ${extra}` : 'toast'}
  role={alert ? 'alert' : 'status'}
  onpointerenter={() => (hovered = true)}
  onpointerleave={() => (hovered = false)}
  onfocusin={() => (focused = true)}
  onfocusout={(e) => (focused = e.currentTarget.contains(e.relatedTarget as Node | null))}
>
  {@render children()}
  <button class="icon-btn toast-close" type="button" aria-label="Dismiss notification" onclick={ondismiss}><span class="icon icon-sm"><Icon name="x" class="" /></span></button>
</div>
