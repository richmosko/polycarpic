<!-- @virtual-path: apps/web/src/routes/x.svelte -->
<!-- @expect: no-restricted-syntax -->
<!-- red if: an assignment to .outerHTML is not refused -->
<script lang="ts">
  let el: HTMLElement;
  const f = (s: string) => {
    el.outerHTML = s;
  };
</script>
<div bind:this={el} onclick={() => f('x')}></div>
