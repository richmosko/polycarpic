<script lang="ts">
  // The buttons of a pending row or an offer line (#pending). A send again on a two-owner entity is shown unavailable, with the card's reason.
  import type { Line, RowButton } from './offers';

  let {
    id,
    line,
    about,
    blockedBy,
    onpress,
  }: { id: string; line: Line; about: string; blockedBy: string | null; onpress: (kind: RowButton['kind'], triggerId: string) => void } = $props();
</script>

{#each line.buttons as b (b.kind)}
  {@const unavailable = b.kind === 'again' && blockedBy !== null}
  <button
    id="{id}-{b.kind}"
    type="button"
    aria-label="{b.label}: {about}"
    aria-disabled={unavailable ? 'true' : undefined}
    aria-describedby={unavailable ? (blockedBy ?? undefined) : undefined}
    onclick={() => !unavailable && onpress(b.kind, `${id}-${b.kind}`)}
    class="hover:bg-accent focus-visible:ring-ring rounded-md px-2 py-1 text-[13px] font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent">{b.label}</button>
{/each}
