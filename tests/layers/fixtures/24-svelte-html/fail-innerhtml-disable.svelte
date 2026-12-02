<!-- @virtual-path: apps/web/src/routes/x.svelte -->
<!-- @expect: no-restricted-syntax -->
<!-- red if: an inline eslint-disable silences the innerHTML rule (noInlineConfig dropped) -->
<script lang="ts">
  let el: HTMLElement;
  /* eslint-disable no-restricted-syntax */
  const f = (s: string) => {
    el.innerHTML = s;
  };
</script>
<div bind:this={el} onclick={() => f('x')}></div>
