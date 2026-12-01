<script lang="ts">
  // The emailed link's page (invitation.html). Opening it changes nothing. Signed out: two ways in, the same for every link. Signed in: the
  // script finds the offer the link names, or says the one thing every dead link says.
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import AuthShell from '../../lib/auth/AuthShell.svelte';
  import InvitationDead from '../../lib/auth/InvitationDead.svelte';
  import { TOO_MANY } from '../../lib/auth/messages';
  import Icon from '../../lib/shell/Icon.svelte';
  import { lookUp, signUpPath, takeToken, type Found } from './link';

  let { data } = $props();

  /** In memory only: never in the page's data, an address (but Sign up's hold) or storage. */
  let token: string | null = null;
  type View = { kind: 'finding' } | { kind: 'dead' | 'too-many' | 'failed' } | { kind: 'joined'; entityId: string; name: string };
  let view = $state<View>({ kind: 'finding' });

  async function find() {
    if (!token) return;
    view = { kind: 'finding' };
    const found: Found = await lookUp(token);
    if (found.kind === 'offer') return location.replace(`/invitation/${found.id}`);
    if (found.kind === 'signed-out') return location.assign('/sign-in?next=%2Finvitation');
    if (found.kind !== 'joined') {
      view = { kind: found.kind };
      return;
    }
    // The entity's name from the viewer's own list; one they can no longer see reads as any other dead link.
    const entity = (page.data.switcher as { id: string; name: string }[] | undefined)?.find((e) => e.id === found.entityId);
    view = entity ? { kind: 'joined', entityId: entity.id, name: entity.name } : { kind: 'dead' };
  }

  onMount(() => {
    const taken = takeToken(location.href);
    token = taken.token;
    if (token) history.replaceState(history.state, '', taken.clean);
    if (!data.signedIn) return;
    // A full load, never the router's: the router still knows the address the page arrived on.
    if (!token) return location.replace(data.newest ? `/invitation/${data.newest}` : '/');
    void find();
  });

  /** Sign up holds the token (POLY-87). The link on the page never carries it; a full load, so no data request does either. */
  function create(e: MouseEvent) {
    e.preventDefault();
    location.assign(signUpPath(token));
  }
</script>

<svelte:head><title>Your invitation · Polycarpic</title></svelte:head>

<AuthShell art="forest" wide>
  {#if !data.signedIn}
    <h1 class="auth-title">You’ve been invited to Polycarpic</h1>
    <p class="auth-subtitle">Create an account or sign in to open the invitation. You’ll see who invited you, and to what, before you choose to accept.</p>
    <div class="invite-fork" role="group" aria-label="How to open the invitation">
      <div class="fork-card">
        <div class="fork-title"><Icon name="user-plus" class="size-4" />I’m new here</div>
        <p>Create your account with Google, GitHub or your email.</p>
        <a class="btn btn-default btn-sm" href="/sign-up" data-sveltekit-reload onclick={create}>Create an account</a>
      </div>
      <div class="fork-card">
        <div class="fork-title"><Icon name="log-in" class="size-4" />I have an account</div>
        <p>Sign in with the account for the address this was sent to.</p>
        <a class="btn btn-outline btn-sm" href="/sign-in?next=%2Finvitation" data-sveltekit-reload>Sign in</a>
      </div>
    </div>
    <p class="auth-signup-line">Your invitation stays with this page while you sign in or create an account.</p>
  {:else if view.kind === 'dead'}
    <InvitationDead email={data.email} />
  {:else if view.kind === 'joined'}
    <h1 class="auth-title break-words">You’ve already joined {view.name}</h1>
    <p class="auth-subtitle">This invitation was accepted from your account, so there’s nothing more to do.</p>
    <a class="btn btn-default auth-submit break-words" href="/dashboard?entity={view.entityId}" data-sveltekit-reload>Open {view.name}</a>
  {:else if view.kind === 'too-many' || view.kind === 'failed'}
    <h1 class="auth-title">Your invitation</h1>
    <div class="auth-note" role="status"><Icon name="info" class="size-3.5" /><span>{view.kind === 'too-many' ? TOO_MANY : 'That didn’t work, and nothing was changed. Try again in a minute.'}</span></div>
    <button type="button" class="btn btn-default auth-submit" onclick={find}>Try again</button>
  {/if}
</AuthShell>
