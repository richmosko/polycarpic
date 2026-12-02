<!-- @virtual-path: apps/web/src/routes/x.svelte -->
<!-- @expect: no-restricted-syntax -->
<!-- red if: bind:innerHTML is not refused -->
<script lang="ts">
  let x = '';
</script>
<div contenteditable bind:innerHTML={x}></div>
