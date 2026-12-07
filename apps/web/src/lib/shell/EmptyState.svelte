<script lang="ts">
  import { openSetUp } from '../second-step/locked.svelte';
  import Icon from './Icon.svelte';
  import { nothingBody, nothingTitle } from './locked-copy';

  // `locked` is POLY-166's variant, chosen by the shell alone: every entity is locked, so the page has nothing it could show.
  let { title, locked = 0 }: { title: string; locked?: number } = $props();
</script>

<svelte:head><title>{title} · Polycarpic</title></svelte:head>

{#if locked > 0}
  <!-- The top bar holds the page's h1, so this heading is an h2. -->
  <section data-testid="page-status" aria-labelledby="locked-nothing" class="relative isolate mx-auto mt-22 mb-12 flex max-w-[480px] flex-col items-center text-center max-md:mt-12 max-md:px-1">
    <span aria-hidden="true" class="page-status-mark bg-accent text-accent-foreground relative mb-7 flex size-16 items-center justify-center rounded-xl"><Icon name="lock" class="size-7" stroke={1.75} /></span>
    <h2 id="locked-nothing" class="font-heading mb-3 text-[30px] leading-[1.2] font-semibold tracking-[-0.015em] text-balance max-md:text-2xl">{nothingTitle(locked)}</h2>
    <p class="text-muted-foreground mb-5 text-[15px] leading-[1.55] text-pretty">{nothingBody(locked)}</p>
    <div class="flex flex-wrap justify-center gap-2 max-md:flex-col max-md:self-stretch">
      <button type="button" aria-haspopup="dialog" onclick={(e) => openSetUp(e.currentTarget)} class="bg-primary text-primary-foreground focus-visible:ring-ring inline-flex min-h-10 items-center justify-center rounded-md px-5 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none max-md:min-h-11">Set up multi-factor authentication</button>
    </div>
  </section>
{:else}
  <section class="border-border bg-card text-card-foreground rounded-xl border p-10 text-center">
    <h2 class="font-heading text-lg font-semibold">Nothing here yet</h2>
    <p class="text-muted-foreground mt-2 text-sm">{title} will appear here once it is built.</p>
  </section>
{/if}
