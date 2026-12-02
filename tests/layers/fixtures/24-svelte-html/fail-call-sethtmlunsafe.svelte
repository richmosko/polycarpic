<!-- @virtual-path: apps/web/src/routes/x.svelte -->
<!-- @expect: no-restricted-syntax -->
<!-- red if: a call of setHTMLUnsafe is not refused -->
<script lang="ts">
  let el: HTMLElement;
  const f = (s: string) => {
    el.setHTMLUnsafe(s);
  };
</script>
<div bind:this={el} onclick={() => f('x')}></div>
