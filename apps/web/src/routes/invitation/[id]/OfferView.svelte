<script lang="ts">
  // One offer, from arrival to its end (invitation.html). Nothing applies on arrival, except a press the person made on the way here. What
  // the page shows is fixed as it opens: accepting reloads the data under it, and the offer leaves the list.
  import { goto, invalidateAll } from '$app/navigation';
  import { onMount, untrack } from 'svelte';
  import InvitationDead from '../../../lib/auth/InvitationDead.svelte';
  import { TOO_MANY } from '../../../lib/auth/messages';
  import { claimReturn } from '../../../lib/auth/reauth-return';
  import { FAILED, ROLE_LABEL } from '../../../lib/entities/copy';
  import Modal from '../../../lib/entities/Modal.svelte';
  import { ROLE_LINE, day } from '../../../lib/entities/offers';
  import { claimIntent, holdRaised, inviter, isRoleOffer } from '../../../lib/notifications/offer';
  import ConfirmItsYou from '../../../lib/second-step/ConfirmItsYou.svelte';
  import SecondStepSetup from '../../../lib/second-step/SecondStepSetup.svelte';
  import Icon from '../../../lib/shell/Icon.svelte';
  import type { PageData } from './$types';
  import { accept, decline, declineCopy, declinedCopy, offerCopy, setUpCopy, stepUpAction } from './offer-page';

  let { data }: { data: PageData } = $props();

  const offer = untrack(() => data.offer);
  type View = 'offer' | 'declined' | 'no-change' | 'unavailable' | 'too-many';
  let view = $state<View>('offer');
  let dialog = $state<'check' | 'setup' | 'decline' | null>(null);
  let returned = $state(false);
  let busy = $state(false);
  let error = $state('');

  async function press(checked = false) {
    if (!offer || busy) return;
    busy = true;
    error = '';
    dialog = null;
    const r = await accept(offer.id, checked);
    if (r.kind === 'sign-in') return location.assign('/sign-in?next=%2Finvitation');
    busy = false;
    if (r.kind === 'step-up') dialog = 'check';
    else if (r.kind === 'setup') {
      await invalidateAll(); // consent is recorded: the set-up dialog starts from the account as it is now
      dialog = 'setup';
    } else if (r.kind === 'joined' || r.kind === 'raised') {
      if (r.kind === 'raised') holdRaised(r.entityId);
      await goto(`/dashboard?entity=${r.entityId}&joined=1`, { invalidateAll: true });
    } else if (r.kind === 'failed') error = FAILED;
    else view = r.kind === 'no_change' ? 'no-change' : r.kind;
  }

  async function confirmDecline(e: SubmitEvent) {
    e.preventDefault();
    if (!offer || busy) return;
    busy = true;
    error = '';
    const r = await decline(offer.id);
    if (r.kind === 'sign-in') return location.assign('/sign-in?next=%2Finvitation');
    busy = false;
    dialog = null;
    if (r.kind === 'failed') error = FAILED;
    else view = r.kind;
  }

  onMount(() => {
    // After "Sign in again" (seceng C5): the page says nothing has changed and waits for the press. A gone offer says so.
    const back = claimReturn('invitation');
    if (back && back.invitation === data.id) {
      if (offer) returned = true;
      else view = 'unavailable';
      return;
    }
    const intent = claimIntent(data.id);
    if (!offer) return;
    if (intent === 'accept') void press();
    else if (intent === 'decline') dialog = 'decline';
  });

  async function signOut() {
    const r = await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    if (r.ok) location.assign('/sign-in?next=%2Finvitation');
    else error = r.status === 429 ? TOO_MANY : FAILED;
  }
</script>

{#if view === 'unavailable'}
  <h1 class="auth-title">This invitation is no longer available</h1>
  <p class="auth-subtitle">It was withdrawn, or it expired, while this page was open. Nothing was changed.</p>
  <a class="btn btn-default auth-submit" href="/dashboard">Go to your dashboard</a>
{:else if !offer}
  <InvitationDead email={data.email} />
{:else}
  {@const words = offerCopy(offer)}
  {#if view === 'declined'}
    {@const after = declinedCopy(offer)}
    <h1 class="auth-title">You declined</h1>
    <p class="auth-subtitle break-words">{after.line}</p>
    <a class="btn btn-default auth-submit break-words" href={after.href}>{after.button}</a>
  {:else if view === 'no-change'}
    <h1 class="auth-title">Nothing changed</h1>
    <p class="auth-subtitle break-words">You already have this access or more: you’re a {offer.currentRole ?? offer.role} of {offer.entityName}.</p>
    <a class="btn btn-default auth-submit break-words" href="/dashboard?entity={offer.entityId}">Open {offer.entityName}</a>
  {:else if view === 'too-many'}
    <h1 class="auth-title">Your invitation</h1>
    <div class="auth-note" role="status"><Icon name="info" class="size-3.5" /><span>{TOO_MANY}</span></div>
    <button type="button" class="btn btn-default auth-submit" onclick={() => (view = 'offer')}>Try again</button>
  {:else}
    <h1 class="auth-title break-words">{words.title}</h1>
    <p class="auth-subtitle break-words">{words.subtitle}</p>
    {#if returned}
      <div class="auth-note" role="status"><Icon name="info" class="size-3.5" /><span><strong>You’re signed in again.</strong> Nothing has changed yet. {words.returned}</span></div>
    {/if}
    <dl class="offer-terms">
      <dt>Role</dt>
      <dd><strong>{ROLE_LABEL[offer.role]}</strong>. {ROLE_LINE[offer.role]}</dd>
      {#if isRoleOffer(offer)}
        <dt>Your role now</dt>
        <dd>{ROLE_LABEL[offer.currentRole!]}</dd>
      {/if}
      <dt>From</dt>
      <dd>{inviter(offer)}</dd>
      {#if !offer.waiting}
        <dt>Expires</dt>
        <dd>{day(offer.expiresAt)}, unless you accept or decline first</dd>
      {/if}
    </dl>
    {#if offer.role === 'owner'}
      <div class="auth-note" role="note"><Icon name="info" class="size-3.5" /><span><strong>An owner has duties too.</strong> An owner counts for approvals, and the last owner can’t leave the entity.</span></div>
    {/if}
    <p class="auth-body">
      {#if returned}Accepting asks you to confirm it’s you once more: the code from your authenticator app, a backup code or a passkey.
      {:else if data.enrolled}Accepting asks you to confirm it’s you: your password and code, or a passkey.
      {:else if isRoleOffer(offer)}Your account has no multi-factor authentication yet, so accepting opens its set-up. You stay a {offer.currentRole} until it’s done; then you become {offer.role === 'owner' ? 'an' : 'a'} {offer.role}.
      {:else}Joining asks you to set up multi-factor authentication next: a quick check that it’s really you each time you sign in, usually Face ID or your fingerprint. It takes about two minutes.{/if}
    </p>
    {#if error}<p role="alert" class="cap-error">{error}</p>{/if}
    <button type="button" class="btn btn-default auth-submit" aria-disabled={busy ? 'true' : undefined} onclick={() => press()}>Accept</button>
    <div class="auth-actions"><button type="button" class="btn btn-outline" aria-haspopup="dialog" onclick={() => (dialog = 'decline')}>Decline</button></div>
    <p class="auth-signup-line break-words">Signed in as {data.email}. Not you? <button type="button" class="link auth-linkbutton" onclick={signOut}>Sign out</button></p>
  {/if}

  {#if dialog === 'check'}
    <ConfirmItsYou
      action={stepUpAction(offer)}
      confirmLabel="Confirm and accept"
      comeBack="You come back to this invitation to finish accepting"
      returnTo={{ key: 'invitation', action: 'accept', invitation: offer.id }}
      hasApp={data.hasApp}
      hasPasskey={data.hasPasskey}
      hasPassword={data.hasPassword}
      onconfirmed={() => void press(true)}
      onclose={() => (dialog = null)}
    />
  {:else if dialog === 'setup'}
    {@const setUp = setUpCopy(offer)}
    <SecondStepSetup
      resume={data.resume}
      subtitle={setUp.subtitle}
      passwordNote={setUp.passwordNote}
      next="/dashboard?entity={offer.entityId}&joined=1"
      hasPassword={data.hasPassword}
      resetCodeNeeded={data.resetCodeNeeded}
      onfinish={() => {
        if (isRoleOffer(offer)) holdRaised(offer.entityId);
        dialog = null;
      }}
      onclose={() => void goto('/passkey-offer')}
    />
  {:else if dialog === 'decline'}
    <Modal title={declineCopy(offer)} subtitle="{inviter(offer)} will see that you declined. This can’t be undone, but they can send you a new one." onclose={() => (dialog = null)}>
      <form onsubmit={confirmDecline} class="flex justify-end gap-2">
        <button type="button" class="hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none" onclick={() => (dialog = null)}>Cancel</button>
        <button type="submit" aria-disabled={busy ? 'true' : undefined} class="bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:opacity-50">Decline</button>
      </form>
    </Modal>
  {/if}
{/if}
