<!-- @virtual-path: apps/web/src/routes/x.svelte -->
<!-- red if: bind:textContent, a read of innerHTML, or a comparison is over-blocked -->
<script lang="ts">
  let t = '';
  let el: HTMLElement;
  const read = () => el.innerHTML.length > 0 && el.innerHTML === '';
</script>
<div contenteditable bind:textContent={t} bind:this={el} onclick={read}></div>
