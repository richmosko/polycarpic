<!-- @virtual-path: apps/web/src/routes/x.svelte -->
<!-- @expect: poly/no-html-sink -->
<!-- red if: a call of insertAdjacentHTML is not refused -->
<script lang="ts">
  let el: HTMLElement;
  const f = (s: string) => {
    el.insertAdjacentHTML('beforeend', s);
  };
</script>
<div bind:this={el} onclick={() => f('x')}></div>
