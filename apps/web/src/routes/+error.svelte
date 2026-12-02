<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import Icon from '../lib/shell/Icon.svelte';

  // DESIGN § Page status. The words depend on the status alone: never the address, the query, the error's message or its stack.
  const notFound = $derived(page.status >= 400 && page.status < 500);
  let title = $state<HTMLElement>();

  onMount(() => title?.focus());

  const solid = 'bg-primary text-primary-foreground focus-visible:ring-ring inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-5 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none max-md:min-h-11';
  const outline = 'border-input hover:bg-accent focus-visible:ring-ring inline-flex min-h-10 items-center justify-center gap-2 rounded-md border px-5 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none max-md:min-h-11';
</script>

<section data-testid="page-status" class="page-status relative isolate mx-auto mt-22 mb-12 flex max-w-[480px] flex-col items-center text-center max-md:mt-12 max-md:px-1">
  <span aria-hidden="true" class="page-status-mark bg-accent text-accent-foreground relative mb-7 flex size-16 items-center justify-center rounded-xl">
    <Icon name={notFound ? 'signpost' : 'circle-alert'} class="size-7" stroke={1.75} />
  </span>
  {#if notFound}<p class="text-muted-foreground mb-2.5 font-mono text-xs tracking-[0.06em] uppercase">Error 404</p>{/if}
  <h1 bind:this={title} tabindex="-1" class="font-heading mb-3 text-[30px] leading-[1.2] font-semibold tracking-[-0.015em] text-balance outline-none max-md:text-2xl">
    {notFound ? 'There’s nothing at this address' : 'This page didn’t load'}
  </h1>
  <p class="text-muted-foreground mb-5 text-[15px] leading-[1.55] text-pretty">
    {notFound ? 'The link may be mistyped or out of date, or the page has moved. Nothing in your books has changed.' : 'Something went wrong while loading it. Try again in a moment, or go to your Dashboard.'}
  </p>
  <div class="flex flex-wrap justify-center gap-2 max-md:flex-col max-md:self-stretch">
    {#if !notFound}
      <button type="button" class={solid} onclick={() => location.reload()}><Icon name="rotate-cw" class="size-4" />Try again</button>
    {/if}
    <a href="/dashboard" class={notFound ? solid : outline}>Go to Dashboard</a>
  </div>
</section>

<style>
  /* Faint rings behind the mark, fading with distance and below it so none runs under the text; decoration only. */
  .page-status-mark::before {
    content: '';
    position: absolute;
    inset: -128px;
    z-index: -1;
    border-radius: 50%;
    background: repeating-radial-gradient(circle at center, transparent 0 35px, var(--border) 35px 36px);
    mask-image: radial-gradient(circle at center, #000 20%, transparent 72%), linear-gradient(to bottom, #000 46%, transparent 60%);
    mask-composite: intersect;
    pointer-events: none;
  }
  @media (max-width: 760px) {
    .page-status-mark::before {
      inset: -76px;
    }
  }
</style>
