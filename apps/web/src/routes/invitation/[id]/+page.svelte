<script lang="ts">
  import AuthShell from '../../../lib/auth/AuthShell.svelte';
  import OfferView from './OfferView.svelte';

  let { data } = $props();
</script>

<svelte:head><title>Your invitation · Polycarpic</title></svelte:head>

<AuthShell art="forest" wide>
  {#key data.id}
    <OfferView {data} />
  {/key}
</AuthShell>
