<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  import Icon from '../shell/Icon.svelte';

  let { value = $bindable(''), ...rest }: HTMLInputAttributes & { value?: string } = $props();
  let shown = $state(false);
</script>

<div class="input-with-icon">
  <input {...rest} class="input" type={shown ? 'text' : 'password'} bind:value />
  <button type="button" class="reveal-icon" aria-label={shown ? 'Hide password' : 'Show password'} onclick={() => (shown = !shown)}><Icon name="eye" class="size-4" /></button>
</div>
