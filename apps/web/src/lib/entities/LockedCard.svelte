<script lang="ts">
  // POLY-166: the one card for every locked entity, a count and no more. Dashed with no fill, a lock and the word: never colour alone.
  import { openSetUp } from '../second-step/locked.svelte';
  import Icon from '../shell/Icon.svelte';
  import { cardButtonName, cardLine, lockedTitle } from '../shell/locked-copy';

  let { count }: { count: number } = $props();
</script>

<div role="group" aria-labelledby="locked-entities" data-testid="locked-card" class="border-border min-w-0 self-start rounded-lg border border-dashed p-6">
  <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
    <h3 id="locked-entities" class="text-muted-foreground text-base font-semibold">{lockedTitle(count)}</h3>
    <span class="border-border text-muted-foreground inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium"><Icon name="lock" class="size-3" />Locked</span>
  </div>
  <p class="text-muted-foreground flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-[13px]">
    <span>{cardLine(count)}</span>
    <button type="button" aria-haspopup="dialog" aria-label={cardButtonName(count)} onclick={(e) => openSetUp(e.currentTarget)} class="border-border text-foreground hover:bg-accent focus-visible:ring-ring rounded-md border px-3 py-1.5 font-medium focus-visible:ring-2 focus-visible:outline-none max-md:min-h-11">Set up MFA</button>
  </p>
</div>
