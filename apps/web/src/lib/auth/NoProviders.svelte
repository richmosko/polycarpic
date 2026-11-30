<script lang="ts">
  // The line in the buttons' place when this instance offers no provider (DESIGN 5.1, 5.15, 5.16). On Sign in it is a note above the passkey
  // button; on Sign up it is the quiet line under the heading over the one way left.
  import Icon from '../shell/Icon.svelte';

  let { localHost, page = 'sign-up' }: { localHost: string | null; page?: 'sign-in' | 'sign-up' } = $props();
</script>

{#snippet why()}
  {#if localHost}
    Google and GitHub sign-in are not available on this home box, because it runs on a local network name (<span class="mono">{localHost}</span>).
  {:else}
    Google and GitHub sign-in aren’t turned on for this instance.
  {/if}
{/snippet}

{#if page === 'sign-in'}
  <div class="auth-note" role="note">
    <Icon name="info" class="size-3.5" />
    <span>{@render why()} Sign in with a passkey, or with your email, password and multi-factor authentication.</span>
  </div>
{:else}
  <p class="auth-choose-help">{@render why()}</p>
{/if}
