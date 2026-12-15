<script lang="ts">
  // An account as its path. In the lines grid (`short`) the middle of a long path folds to "…" on a wide screen and shows on a phone.
  // The "…" is a button (POLY-218): a click or a tap unfolds the path in place, at the row's text size, and focus moves to the path.
  import { tick } from 'svelte';
  import Icon from '../shell/Icon.svelte';

  let { path, short = false }: { path: string; short?: boolean } = $props();
  const parts = $derived(path.split(' › '));
  const head = $derived(parts.slice(0, -1));
  let open = $state(false);
  const folds = $derived(short && parts.length > 2);
  let el = $state<HTMLSpanElement | null>(null);

  async function unfold() {
    open = true;
    await tick();
    el?.focus();
  }
</script>

{#snippet sep()}<span class="acct-sep" aria-hidden="true"><Icon name="chevronRight" class="" /></span><span class="sr-only"> › </span>{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex (focus lands here only once the path is unfolded, so it is never lost; -1 keeps it out of the tab order) -->
<span class="acct-path" class:is-unfolded={folds && open} title={path} bind:this={el} tabindex={folds && open ? -1 : undefined}
  >{#if folds}<span class="acct-seg">{head[0]}</span>{@render sep()}<span class="acct-mid"
      >{#each head.slice(1) as seg, i (i)}<span class="acct-seg">{seg}</span>{@render sep()}{/each}</span
    >{#if !open}<button class="acct-more" type="button" aria-label="Show full path" onclick={unfold}
        >…<span class="acct-sep" aria-hidden="true"><Icon name="chevronRight" class="" /></span></button
      >{/if}{:else}{#each head as seg, i (i)}<span class="acct-seg">{seg}</span>{@render sep()}{/each}{/if}<span class="acct-leaf">{parts.at(-1)}</span></span
>
