<script lang="ts">
  // The passkey offer (DESIGN 5.16, passkey-offer.html). One thing on the page. The server cannot know what this device holds, so the page
  // follows every sign-in that used no passkey, unless this device chose Not now. While an invitation waits it says so instead, and that
  // Not now is not remembered (5.11). Set-up and the extra check run in the existing dialogs, on the existing endpoints (seceng O1).
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount, untrack } from 'svelte';
  import { holdReturn, returnPath, takeReturn } from '../../lib/auth/reauth-return';
  import NotificationsPanel from '../../lib/notifications/NotificationsPanel.svelte';
  import { holdOnClick } from '../../lib/notifications/offer';
  import { severalCopy, waitingCopy } from '../../lib/notifications/waiting';
  import AuthShell from '../../lib/auth/AuthShell.svelte';
  import { afterOffer, dismissOffer, enrolledHere, offerDismissed, takeSetup } from '../../lib/auth/passkey-offer';
  import { api } from '../../lib/second-step/auth-api';
  import ConfirmItsYou from '../../lib/second-step/ConfirmItsYou.svelte';
  import SecondStepSetup from '../../lib/second-step/SecondStepSetup.svelte';
  import { createCredential, type CreationOptionsJSON } from '../../lib/second-step/webauthn';
  import Icon from '../../lib/shell/Icon.svelte';

  let { data } = $props();

  const s = $derived(data.secondStep);
  // What the page offers is fixed as it opens: finishing the dialog reloads the data under it, and the page must not change behind it.
  const opened = untrack(() => ({ waiting: data.secondStep.secondStepAt === null ? data.waiting : [], on: data.secondStep.secondStepAt !== null }));
  /** The one accepted offer the page names; with several it counts them. */
  const only = opened.waiting.length === 1 ? opened.waiting[0]! : null;

  type View = 'offer' | 'add-wait' | 'add-error' | 'added';
  let view = $state<View>('offer');
  let open = $state<'setup' | 'confirm' | null>(null);
  let busy = $state(false);
  let notifications = $state(false);
  /** Nothing is drawn until this device's choice has been read, so a dismissed offer never flashes. */
  let ready = $state(false);
  let next = $state('/');
  let attempt = 0;

  onMount(() => {
    // "Sign in again" from Confirm it's you comes back through here (seceng C5): the tab's item is taken once, and its page goes first.
    const back = takeReturn(page.data.session?.user.id ?? '');
    if (back) {
      holdReturn(back);
      return void goto(returnPath(back), { replaceState: true });
    }
    next = afterOffer(new URLSearchParams(location.search).get('next'));
    // A set-up that had to sign in again opens straight after, whatever this device chose.
    if (takeSetup() && !opened.on) open = 'setup';
    // Nothing is offered after a set-up in this tab: the offer only follows a sign-in.
    else if (!opened.waiting.length && (enrolledHere() || offerDismissed())) return location.replace(next);
    ready = true;
  });


  function notNow() {
    if (!opened.waiting.length) dismissOffer();
  }

  /** A passkey for a user who already has a method: the device's prompt, after Confirm it's you. It is held for a day (O3). */
  async function addPasskey(again = false) {
    if (busy) return;
    busy = true;
    const mine = ++attempt;
    view = 'add-wait';
    try {
      const o = await api<CreationOptionsJSON>('GET', '/passkey/generate-register-options');
      if (mine !== attempt) return;
      if (o.status === 403 && o.body.code === 'step_up_required' && !again) {
        view = 'offer';
        open = 'confirm';
        return;
      }
      const response = o.ok ? await createCredential(o.body) : null;
      if (mine !== attempt) return;
      const v = response ? await api('POST', '/passkey/verify-registration', { response, name: 'Passkey' }) : null; // never createSession (S19)
      if (mine !== attempt) return;
      view = v?.ok ? 'added' : 'add-error';
    } finally {
      if (mine === attempt) busy = false;
    }
  }

  function cancelAdd() {
    attempt++;
    busy = false;
    view = 'offer';
  }

  const start = () => {
    if (!opened.on) open = 'setup';
    else if (data.recentAuthOk) void addPasskey();
    else open = 'confirm';
  };
</script>

<svelte:head><title>Passkey · Polycarpic</title></svelte:head>

<AuthShell art="forest">
  {#if ready}
    {#if opened.waiting.length}
      {@const words = only ? waitingCopy(only) : severalCopy(opened.waiting)}
      <h1 class="auth-title break-words">{words.title}</h1>
      <p class="auth-subtitle break-words">{words.subtitle}</p>
      <p class="auth-body break-words">It takes about two minutes: {s.hasPassword ? 'your password, ' : ''}a code we email you, then your device’s prompt. {words.after}</p>
      <button type="button" class="btn btn-default auth-submit" aria-haspopup="dialog" onclick={start}>Set up multi-factor authentication</button>
      <div class="auth-actions"><a class="btn btn-outline" href={next} data-sveltekit-reload>Not now</a></div>
      <p class="auth-signup-line">
        {words.foot} Changed your mind?
        {#if only}<a href="/invitation/{only.id}" onclick={(e) => holdOnClick(e, only.id, 'decline')}>Decline it</a>
        {:else}<button type="button" class="link auth-linkbutton" aria-haspopup="dialog" onclick={() => (notifications = true)}>Decline one</button>{/if}
      </p>
    {:else if view === 'added'}
      <h1 class="auth-title">Your passkey is added</h1>
      <div class="auth-wait" role="status">
        <span class="auth-wait-icon"><Icon name="shield-check" class="size-6" /></span>
        <span>It can sign you in from tomorrow: a new passkey works for sign-in a day after it was added. Until then, sign in as you did today.</span>
      </div>
      <a class="btn btn-default auth-submit" href={next} data-sveltekit-reload>Continue</a>
      <p class="auth-signup-line">We’ve emailed you about it. If you didn’t add it, the email lets you cancel it.</p>
    {:else if view === 'add-wait'}
      <h1 class="auth-title">Use a passkey on this device?</h1>
      <div class="auth-wait" role="status">
        <span class="auth-wait-icon"><Icon name="key" class="size-6" /></span>
        <span>Follow your device’s prompt to create the passkey.</span>
      </div>
      <div class="auth-actions"><button type="button" class="btn btn-outline" onclick={cancelAdd}>Cancel</button></div>
    {:else if view === 'add-error'}
      <h1 class="auth-title">Use a passkey on this device?</h1>
      <p class="cap-error" role="alert">The passkey wasn’t created. The prompt may have been closed, or this device can’t make one. Try again, or carry on without one.</p>
      <button type="button" class="btn btn-default auth-submit" onclick={start}>Try again</button>
      <div class="auth-actions"><a class="btn btn-outline" href={next} data-sveltekit-reload onclick={notNow}>Not now</a></div>
    {:else}
      {#if opened.on}
        <h1 class="auth-title">Use a passkey on this device?</h1>
        <p class="auth-subtitle">Next time, sign in with Face ID, your fingerprint or this device’s PIN, instead of your password and a code.</p>
        <p class="auth-body">We’ll ask you to confirm it’s you first. A new passkey can sign you in from a day after you add it.</p>
        <button type="button" class="btn btn-default auth-submit" onclick={start}>Add a passkey</button>
      {:else}
        <h1 class="auth-title">Sign in with one glance next time</h1>
        <p class="auth-subtitle">Set up a passkey and you won’t need your password here. Face ID, your fingerprint or your device PIN is enough.</p>
        <p class="auth-body">It also turns on multi-factor authentication, the check that keeps someone who learns your password away from your books. It takes about two minutes: {s.hasPassword ? 'your password, ' : ''}a code we email you, then your device’s prompt.</p>
        <button type="button" class="btn btn-default auth-submit" aria-haspopup="dialog" onclick={start}>Set up a passkey</button>
      {/if}
      <div class="auth-actions"><a class="btn btn-outline" href={next} data-sveltekit-reload onclick={notNow}>Not now</a></div>
      <p class="auth-signup-line">Not now won’t ask again on this device. You can {opened.on ? 'add' : 'set up'} a passkey any time in Settings.</p>
    {/if}
  {/if}
</AuthShell>

{#if open === 'setup'}
  <!-- After one accepted offer, the entity's dashboard says what was gained; after several, "/" picks the landing entity. -->
  <SecondStepSetup
    resume={s.step}
    next={only ? `/dashboard?entity=${only.entityId}&joined=1` : opened.waiting.length ? '/' : next}
    hasPassword={s.hasPassword}
    resetCodeNeeded={s.resetCodeNeeded}
    onclose={() => (open = null)}
  />
{:else if open === 'confirm'}
  <ConfirmItsYou
    action="Adding a passkey"
    hasApp={s.totpAddedAt !== null}
    hasPasskey={s.passkeys.length > 0}
    hasPassword={s.hasPassword}
    onconfirmed={() => {
      open = null;
      void addPasskey(true);
    }}
    onclose={() => (open = null)}
  />
{/if}

{#if notifications}
  <NotificationsPanel placement="center" onclose={() => (notifications = false)} />
{/if}
