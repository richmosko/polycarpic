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
  import { BUSY_HOLD_MS, isServerBusy, SERVER_BUSY, SIGN_IN_REFUSED, TOO_MANY } from '../../lib/auth/messages';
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
  // svelte-ignore state_referenced_locally
  let notice = $state(data.notice);
  let noteEl = $state<HTMLElement | null>(null);

  onMount(() => void noteEl?.focus());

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
      if (isServerBusy(res.status, body.code)) {
        serverBusy = true;
        hold = BUSY_HOLD_MS;
      } else if (res.status === 429) error = TOO_MANY;
      else if (!res.ok) error = SIGN_IN_REFUSED;
      else {
        const next = safeNext(new URLSearchParams(location.search).get('next'));
        // The held page is shown only from this response (R7): a code hold, or a passkey-only user (a display hint, never a fact the page trusts).
        if (body.twoFactorRedirect) location.assign(`/sign-in/second-step?${new URLSearchParams({ next })}`);
        else if (body.secondStepRequired === 'passkey') location.assign(`/sign-in/second-step?${new URLSearchParams({ with: 'passkey', next })}`);
        else location.assign(next);
      }
    } catch {
      error = SIGN_IN_REFUSED;
    } finally {
      if (hold) setTimeout(() => (busy = false), hold);
      else busy = false;
    }
  }
</script>

<svelte:head><title>Sign in · polycarpic</title></svelte:head>
<!-- A page restored by the Back button must not stay "Opening…". -->
<svelte:window onpageshow={(e) => e.persisted && (opening = null)} />

<AuthShell art="forest">
  <h1 class="auth-title">Welcome back</h1>
  <p class="auth-subtitle">Sign in to your account</p>

  {#if notice}
    <div class="auth-note auth-note--caution" role="alert" tabindex="-1" bind:this={noteEl}>
      <Icon name="alert" class="size-3.5" />
      {#if notice.kind === 'timeout'}
        <span><strong>{PROVIDER_NAME[notice.provider]} took too long to answer.</strong> Nothing was changed. Try again in a minute, or sign in with your email and password.</span>
      {:else}
        <span><strong>{PROVIDER_NAME[notice.provider]} sign-in didn’t finish.</strong> Nothing was changed. Try again, or sign in with your email and password.</span>
      {/if}
    </div>
  {/if}

  {#if data.providers.length > 0}
    <ProviderButtons providers={data.providers} {opening} onchoose={choose} />
    <div class="auth-divider" aria-hidden="true">or</div>
  {:else}
    <NoProviders localHost={data.localHost} page="sign-in" />
  {/if}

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
</AuthShell>
