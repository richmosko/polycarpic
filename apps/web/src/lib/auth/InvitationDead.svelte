<script lang="ts">
  // The one state for every invitation that doesn't work (invitation.html #link-dead and #wrong-account, identical; seceng C6.3): expired,
  // withdrawn, cancelled, declined, replaced, used, garbled, another account's. Only a signed-in visitor sees it.
  import { api } from '../second-step/auth-api';
  import Icon from '../shell/Icon.svelte';
  import { LINK_DEAD, TOO_MANY } from './messages';

  let { email }: { email: string } = $props();
  let error = $state('');
  let busy = $state(false);

  /** Signing out keeps the invitation: it belongs to its address, and Sign in with that account finds it. */
  async function signOut() {
    if (busy) return;
    busy = true;
    const r = await api('POST', '/sign-out', {});
    if (r.ok) return location.assign('/sign-in?next=%2Finvitation');
    busy = false;
    error = r.status === 429 ? TOO_MANY : 'That didn’t work, and nothing was changed. Try again in a minute.';
  }
</script>

<h1 class="auth-title">This invitation link doesn’t work</h1>
<div class="auth-note auth-note--caution" role="alert"><Icon name="alert" class="size-3.5" /><span>{LINK_DEAD}</span></div>
<p class="auth-body break-words">You’re signed in as {email}.</p>
<button type="button" class="btn btn-default auth-submit" aria-disabled={busy ? 'true' : undefined} onclick={signOut}>Sign out</button>
{#if error}<p role="alert" class="cap-error">{error}</p>{/if}
<p class="auth-signup-line">Signing out keeps the invitation, so you can sign in with the right account.</p>
