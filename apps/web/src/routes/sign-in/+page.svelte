<script lang="ts">
  // Login (DESIGN 5.15). The sign-in service answers; the page shows the state for that answer.
  import { onMount } from 'svelte';
  import { tick } from 'svelte';
  import AuthShell from '../../lib/auth/AuthShell.svelte';
  import NoProviders from '../../lib/auth/NoProviders.svelte';
  import PasswordInput from '../../lib/auth/PasswordInput.svelte';
  import ProviderButtons from '../../lib/auth/ProviderButtons.svelte';
  import { PROVIDER_NAME, type Provider } from '../../lib/auth/notice';
  import { startProvider } from '../../lib/auth/start-provider';
  import { BUSY_HOLD_MS, SERVER_BUSY, SIGN_IN_REFUSED, TOO_MANY } from '../../lib/auth/messages';
  import { forgetEnrolled, offerPath } from '../../lib/auth/passkey-offer';
  import { returnWaiting } from '../../lib/auth/reauth-return';
  import { passkeySignIn } from '../../lib/auth/passkey-sign-in';
  import { safeNext } from '../../lib/safe-next';
  import Icon from '../../lib/shell/Icon.svelte';

  let { data } = $props();

  let email = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);
  /** The service was at its cap: a line under the button, not the field's error (DESIGN 5.15 #server-busy). */
  let serverBusy = $state(false);
  let opening = $state<Provider | null>(null);
  type Notice = NonNullable<typeof data.notice> | { kind: 'passkey-none' | 'passkey-refused' | 'passkey-held' | 'passkey-fault' };
  // svelte-ignore state_referenced_locally
  let notice = $state<Notice | null>(data.notice);
  let noteEl = $state<HTMLElement | null>(null);
  /** Two notes the address and the tab ask for (wording.md §4). Display hints: neither grants nor does anything. */
  let hint = $state<'invitation' | 'again' | null>(null);
  /** The passkey attempt on screen: while it is set, the form gives way to the wait line (DESIGN 5.16). */
  let passkey = $state<AbortController | null>(null);

  onMount(() => {
    forgetEnrolled(); // a sign-in starts here, and the offer follows a sign-in
    if (returnWaiting()) hint = 'again';
    else if (new URLSearchParams(location.search).get('next') === '/invitation') hint = 'invitation';
    void tick().then(() => noteEl?.focus());
  });

  async function show(next: Notice) {
    notice = next;
    await tick();
    noteEl?.focus();
  }

  function cancelPasskey() {
    passkey?.abort();
    passkey = null;
  }

  async function usePasskey() {
    if (busy || opening || passkey) return;
    const attempt = new AbortController();
    passkey = attempt;
    error = '';
    serverBusy = false;
    notice = null;
    const outcome = await passkeySignIn(attempt.signal);
    // Cancel, or a newer attempt: this answer is dropped.
    if (passkey !== attempt) return;
    // A passkey is the whole sign-in: straight on, no second page and no offer.
    if (outcome === 'signed-in') return location.assign(safeNext(new URLSearchParams(location.search).get('next')));
    passkey = null;
    if (outcome === 'limited') error = TOO_MANY;
    else if (outcome === 'busy') serverBusy = true;
    else await show({ kind: `passkey-${outcome}` });
  }

  async function choose(provider: Provider) {
    if (busy || opening) return;
    opening = provider;
    error = '';
    notice = null;
    const r = await startProvider(provider);
    if (r.kind === 'go') return location.assign(r.url);
    opening = null;
    if (r.kind === 'limited') {
      error = TOO_MANY;
      return;
    }
    notice = { kind: 'provider', provider };
    await tick();
    noteEl?.focus();
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy || opening) return;
    busy = true;
    error = '';
    serverBusy = false;
    let hold = 0;
    try {
      const res = await fetch('/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 503 && body.code === 'AUTH_BUSY') {
        serverBusy = true;
        hold = BUSY_HOLD_MS;
      } else if (res.status === 429) error = TOO_MANY;
      else if (!res.ok) error = SIGN_IN_REFUSED;
      else {
        const next = safeNext(new URLSearchParams(location.search).get('next'));
        // The held page is shown only from this response (R7): a code hold, or a passkey-only user (a display hint, never a fact the page trusts).
        if (body.twoFactorRedirect) location.assign(`/sign-in/second-step?${new URLSearchParams({ next })}`);
        else if (body.secondStepRequired === 'passkey') location.assign(`/sign-in/second-step?${new URLSearchParams({ with: 'passkey', next })}`);
        // No passkey was used: the offer, then on to `next` (R1.3). The offer's page decides whether it has anything to show.
        else location.assign(offerPath(next));
      }
    } catch {
      error = SIGN_IN_REFUSED;
    } finally {
      if (hold) setTimeout(() => (busy = false), hold);
      else busy = false;
    }
  }
</script>

<svelte:head><title>Sign in · Polycarpic</title></svelte:head>
<!-- A page restored by the Back button must not stay "Opening…". -->
<svelte:window onpageshow={(e) => e.persisted && (opening = null)} />

{#snippet passkeyButton()}
  <button type="button" class="btn btn-dark" aria-disabled={busy || opening ? 'true' : undefined} aria-describedby="sign-in-passkey-help" onclick={usePasskey}>
    <span class="oauth-glyph" aria-hidden="true"><Icon name="key" class="size-full" /></span>Sign in with a passkey
  </button>
  <p class="auth-passkey-help" id="sign-in-passkey-help">Face ID, your fingerprint or a PIN. No password needed.</p>
{/snippet}

<AuthShell art="forest">
  <h1 class="auth-title">Welcome back</h1>
  {#if passkey}
    <p class="auth-subtitle">Sign in with a passkey</p>
    <div class="auth-wait" role="status">
      <span class="auth-wait-icon"><Icon name="key" class="size-6" /></span>
      <span>Follow your device’s prompt: look at the screen, touch the sensor, or enter your device PIN.</span>
    </div>
    <div class="auth-actions"><button type="button" class="btn btn-outline" onclick={cancelPasskey}>Cancel</button></div>
    <p class="auth-signup-line">Using a security key? Plug it in or hold it to your phone, then enter its PIN.</p>
  {:else}
    <p class="auth-subtitle">Sign in to your account</p>

    {#if hint === 'invitation'}
      <div class="invite-ready mb-4" role="note"><Icon name="mail-check" class="size-4" /><span><strong>Sign in to open your invitation.</strong> Use the account for the address it was sent to. After you sign in, you see the invitation and choose whether to accept.</span></div>
    {:else if hint === 'again' && !notice}
      <div class="auth-note" role="status" tabindex="-1" bind:this={noteEl}><Icon name="info" class="size-3.5" /><span><strong>Sign in again to finish.</strong> Use the same account. Nothing has changed yet: after you sign in, you go back to finish what you started.</span></div>
    {/if}

    {#if notice}
      {@const caution = notice.kind === 'timeout' || notice.kind === 'provider' || notice.kind === 'passkey-refused' || notice.kind === 'passkey-fault' || notice.kind === 'link'}
      <div class={['auth-note', caution && 'auth-note--caution']} role={caution ? 'alert' : 'status'} tabindex="-1" bind:this={noteEl}>
        <Icon name={caution ? 'alert' : notice.kind === 'passkey-none' ? 'info' : 'clock'} class="size-3.5" />
        {#if notice.kind === 'timeout'}
          <span><strong>{PROVIDER_NAME[notice.provider]} took too long to answer.</strong> Nothing was changed. Try again in a minute, or sign in with your email and password.</span>
        {:else if notice.kind === 'provider'}
          <span><strong>{PROVIDER_NAME[notice.provider]} sign-in didn’t finish.</strong> Nothing was changed. Try again, or sign in with your email and password.</span>
        {:else if notice.kind === 'passkey-none'}
          <span><strong>No passkey was used, so you’re not signed in.</strong> Try again, or sign in with your email and password.</span>
        {:else if notice.kind === 'passkey-refused'}
          <span><strong>That passkey wasn’t accepted.</strong> Try again, or sign in with your email and password. A passkey that was removed or replaced no longer works.</span>
        {:else if notice.kind === 'passkey-fault'}
          <span><strong>Sign-in isn’t working right now.</strong> The problem is on our side, not with your passkey. Nothing was changed. Try again in a few minutes.</span>
        {:else if notice.kind === 'passkey-held'}
          <span><strong>That passkey is too new to sign in with.</strong> A new passkey works for sign-in a day after it was added. Until then, sign in with your email and password.</span>
        {:else if notice.kind === 'link'}
          <span><strong>That sign-in link didn’t work.</strong> A link works once, for a short time. Nothing was changed. Sign in below.</span>
        {:else if notice.kind === 'ended'}
          <span><strong>You were signed out.</strong> Sign in again to carry on. If your password no longer works, use Forgot your password, then tell the person who runs Polycarpic.</span>
        {/if}
      </div>
    {/if}

    <!-- The passkey button leads the row on every state, with no provider and on a home box too. -->
    {#if data.providers.length === 0}<NoProviders localHost={data.localHost} page="sign-in" />{/if}
    <ProviderButtons providers={data.providers} {opening} lead={passkeyButton} onchoose={choose} />
    <div class="auth-divider" aria-hidden="true">or</div>

  <form method="post" action="/sign-in" onsubmit={submit}>
    <div class="auth-field">
      <label for="sign-in-email">Email</label>
      <input id="sign-in-email" class="input" name="email" type="email" autocomplete="username" placeholder="you@example.com" bind:value={email} required />
    </div>
    <div class="auth-field">
      <div class="field-label-row">
        <label for="sign-in-password">Password</label>
        <a class="forgot-link" href="/sign-in/forgot">Forgot your password?</a>
      </div>
      <PasswordInput id="sign-in-password" name="password" autocomplete="current-password" required aria-describedby={error ? 'sign-in-error' : undefined} bind:value={password} />
      {#if error}<p id="sign-in-error" class="cap-error" role="alert">{error}</p>{/if}
    </div>
    <button type="submit" class="btn btn-default auth-submit" aria-disabled={busy || opening ? 'true' : undefined} aria-describedby={serverBusy ? 'sign-in-busy' : undefined}>Sign in</button>
    {#if serverBusy}<div class="auth-note" id="sign-in-busy" role="status"><Icon name="clock" class="size-3.5" /><span>{SERVER_BUSY}</span></div>{/if}
  </form>

  <p class="auth-signup-line">Have an invite? <a href="/sign-up">Create your account</a></p>
  <!-- The pages these name don't exist yet, so they are text, not links (DESIGN 5.15). -->
  <p class="auth-signup-line">No invite? Set up your own instance</p>
  <p class="auth-legal-footer">By signing in you agree to our Terms of Service and Privacy Policy.</p>
  {/if}
</AuthShell>
