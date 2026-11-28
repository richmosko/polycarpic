<script lang="ts">
  // The one line in the buttons' place when this instance offers no provider (DESIGN 5.1, 5.15).
  import Icon from '../shell/Icon.svelte';

  let { localHost, page }: { localHost: string | null; page: 'sign-in' | 'sign-up' } = $props();
</script>

<div class="auth-note" role="note">
  <Icon name="info" class="size-3.5" />
  <span>
    {#if localHost}
      Google and GitHub sign-in are not available on this home box, because it runs on a local network name (<span class="mono">{localHost}</span>). Sign in with your email, password and second step.
    {:else if page === 'sign-in'}
      Google and GitHub sign-in aren’t turned on for this instance. Sign in with your email, password and second step.
    {:else}
      Google and GitHub sign-in aren’t turned on for this instance, so create your account with your email and a password.
    {/if}
  </span>
</div>
