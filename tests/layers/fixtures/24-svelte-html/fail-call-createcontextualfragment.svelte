<!-- @virtual-path: apps/web/src/routes/x.svelte -->
<!-- @expect: poly/no-html-sink -->
<!-- red if: a call of createContextualFragment is not refused -->
<script lang="ts">
  const f = (s: string) => {
    document.createRange().createContextualFragment(s);
  };
</script>
<div onclick={() => f('x')}></div>
