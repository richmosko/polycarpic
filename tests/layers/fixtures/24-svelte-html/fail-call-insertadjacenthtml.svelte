<!-- @virtual-path: apps/web/src/routes/x.svelte -->
<!-- @expect: no-restricted-syntax -->
<!-- red if: a call of insertAdjacentHTML is not refused -->
<script lang="ts">
  let el: HTMLElement;
  const f = (s: string) => {
    el.insertAdjacentHTML('beforeend', s);
  };
</script>
<div bind:this={el} onclick={() => f('x')}></div>
