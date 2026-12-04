<!-- @virtual-path: apps/web/src/routes/x.svelte -->
<!-- @expect: poly/no-html-sink -->
<!-- red if: a call of document.write is not refused -->
<script lang="ts">
  const f = (s: string) => {
    document.write(s);
  };
</script>
<div onclick={() => f('x')}></div>
