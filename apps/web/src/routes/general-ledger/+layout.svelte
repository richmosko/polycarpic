<script lang="ts">
  import GlNav from '../../lib/categories/GlNav.svelte';

  let { children } = $props();
</script>

<GlNav />
{@render children()}
