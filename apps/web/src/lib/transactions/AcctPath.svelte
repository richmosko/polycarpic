<script lang="ts">
  // An account as its path. In the lines grid (`short`) the middle of a long path folds to "…" on a wide screen and shows on a phone.
  import Icon from '../shell/Icon.svelte';

  let { path, short = false }: { path: string; short?: boolean } = $props();
  const parts = $derived(path.split(' › '));
  const head = $derived(parts.slice(0, -1));
  const folds = $derived(short && parts.length > 2);
</script>

{#snippet sep()}<span class="acct-sep" aria-hidden="true"><Icon name="chevronRight" class="" /></span><span class="sr-only"> › </span>{/snippet}

<span class="acct-path" title={path}
  >{#if folds}<span class="acct-seg">{head[0]}</span>{@render sep()}<span class="acct-mid"
      >{#each head.slice(1) as seg, i (i)}<span class="acct-seg">{seg}</span>{@render sep()}{/each}</span
    ><span class="acct-more" aria-hidden="true">…<span class="acct-sep"><Icon name="chevronRight" class="" /></span></span
    >{:else}{#each head as seg, i (i)}<span class="acct-seg">{seg}</span>{@render sep()}{/each}{/if}<span class="acct-leaf">{parts.at(-1)}</span></span
>
