<script lang="ts">
  // Sign up (DESIGN 5.15; ruling R3, R11). The invitation comes first. A token from the link is held in this component only: read once, stripped
  // from the address bar, never shown. A typed or pasted code is cleared after each submit. Either one leaves the page in a request body.
  import { onMount, tick } from 'svelte';
  import AuthShell from '../../lib/auth/AuthShell.svelte';
  import CodeField from '../../lib/auth/CodeField.svelte';
  import NoProviders from '../../lib/auth/NoProviders.svelte';
  import PasswordInput from '../../lib/auth/PasswordInput.svelte';
  import ProviderButtons from '../../lib/auth/ProviderButtons.svelte';
  import ProviderMark from '../../lib/auth/ProviderMark.svelte';
  import { extractInvitationCode } from '../../lib/auth/invitation-code';
  import { BUSY_HOLD_MS, isServerBusy, PASSWORD_HELP, PASSWORD_PLACEHOLDER, PASSWORD_TOO_COMMON, passwordRefusal, SERVER_BUSY, SIGN_UP_FAILED, TOO_MANY } from '../../lib/auth/messages';
  import { PROVIDER_NAME, type Provider } from '../../lib/auth/notice';
  import { startProvider } from '../../lib/auth/start-provider';
  import Icon from '../../lib/shell/Icon.svelte';

  let { data } = $props();

  // svelte-ignore state_referenced_locally
  let notice = $state(data.notice);
  // svelte-ignore state_referenced_locally
  let held = $state(data.held);
  let heldToken = '';
  // The buttons stay blocked until the token has been read and the address bar cleaned.
  let ready = $state(false);
  let code = $state('');
  let codeError = $state(false);
  let name = $state('');
  let email = $state('');
  let password = $state('');
  let error = $state('');
  /** A refusal of the password itself: it takes the help line's place under the field. */
  let passwordError = $state('');
  let busy = $state(false);
  /** The service was at its cap: a line under the button (DESIGN 5.15 #server-busy). The invitation is not spent. */
  let serverBusy = $state(false);
  let opening = $state<Provider | null>(null);
  let codeEl = $state<HTMLInputElement | null>(null);
  let noteEl = $state<HTMLElement | null>(null);
  let titleEl = $state<HTMLElement | null>(null);

  const refusal = $derived(notice?.kind === 'invite_only' || notice?.kind === 'address' ? { kind: notice.kind, provider: notice.provider } : null);
  const hasProviders = $derived(data.providers.length > 0);
  const typed = $derived(extractInvitationCode(code));
  /** The invitation this page would send: the held token, or the code in the field. Empty when there is none to send. */
  const usable = $derived(ready && (held || typed !== null));
  const waiting = $derived(busy || opening !== null);
  // Not while a hand-off is in flight: the typed code is cleared as soon as it is sent.
  const needsCode = $derived(!held && typed === null && opening === null);

  onMount(() => {
    const url = new URL(location.href);
    if (held) heldToken = url.searchParams.get('invitation') ?? '';
    if (url.searchParams.has('invitation')) {
      url.searchParams.delete('invitation');
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    }
    ready = true;
    void (notice?.kind === 'invite_only' ? titleEl?.focus() : noteEl?.focus());
  });

  /** To the form with the code field, empty and focused. */
  async function manual(wrongCode: boolean) {
    notice = null;
    held = false;
    heldToken = '';
    code = '';
    codeError = wrongCode;
    await tick();
    codeEl?.focus();
  }

  function useDifferentCode(e: MouseEvent) {
    e.preventDefault();
    if (!waiting) void manual(false);
  }

  async function choose(provider: Provider) {
    const token = held ? heldToken : typed;
    if (!ready || waiting || !token) return;
    opening = provider;
    error = '';
    codeError = false;
    const r = await startProvider(provider, token);
    if (!held) code = '';
    if (r.kind === 'go') return location.assign(r.url);
    opening = null;
    if (r.kind === 'wrong-code') return manual(true);
    if (r.kind === 'limited') {
      error = TOO_MANY;
      return;
    }
    notice = { kind: 'provider', provider };
    await tick();
    noteEl?.focus();
  }

  /** DESIGN 5.15: a listed password is cleared and the field focused; the length lines leave it as typed. */
  async function refusePassword(line: string) {
    passwordError = line;
    if (line !== PASSWORD_TOO_COMMON) return;
    password = '';
    await tick();
    document.getElementById('sign-up-password')?.focus();
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const invitationToken = held ? heldToken : typed;
    if (!ready || waiting || !invitationToken) return;
    busy = true;
    error = '';
    passwordError = '';
    codeError = false;
    serverBusy = false;
    let hold = 0;
    try {
      const res = await fetch('/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, email, password, invitationToken }),
      });
      const body = await res.json().catch(() => ({}));
      const turnedAway = isServerBusy(res.status, body.code);
      // A busy answer keeps what was typed, the code included: pressing the button again is all it takes.
      if (!held && !turnedAway) code = '';
      if (turnedAway) {
        serverBusy = true;
        hold = BUSY_HOLD_MS;
      } else if (res.ok) location.assign('/settings/second-step?setup=1'); // R1.1: the set-up dialog opens on Settings (a held manager is sent there anyway)
      else if (res.status === 429) error = TOO_MANY;
      else if (res.status === 403 && body.code === 'invitation_required') await manual(true);
      else if (res.status === 400 && passwordRefusal(body.code)) await refusePassword(passwordRefusal(body.code)!);
      else error = SIGN_UP_FAILED;
    } catch {
      error = SIGN_UP_FAILED;
    } finally {
      if (hold) setTimeout(() => (busy = false), hold);
      else busy = false;
    }
  }
</script>

<svelte:head><title>Create your account · polycarpic</title></svelte:head>
<svelte:window onpageshow={(e) => e.persisted && (opening = null)} />

<AuthShell art="sunrise">
  {#if refusal}
    {@const p = refusal.provider}
    {@const providerName = PROVIDER_NAME[p]}
    <h1 class="auth-title" tabindex="-1" bind:this={titleEl}>{refusal.kind === 'address' ? 'That sign-in didn’t match' : 'Invitation needed'}</h1>
    <p class="auth-subtitle">
      {#if refusal.kind === 'address'}
        This invitation works only with the address it was sent to.
      {:else}
        {providerName} signed you in, but there’s no account here for that sign-in.
      {/if}
    </p>
    {#if refusal.kind === 'address'}
      <div class="auth-note auth-note--caution" role="alert" tabindex="-1" bind:this={noteEl}>
        <Icon name="alert" class="size-3.5" />
        <span><strong>{providerName} sign-in didn’t match this invitation.</strong> Nothing was created. Continue with the {providerName} account whose confirmed email is the invited address, or create your account with email and password.</span>
      </div>
    {:else}
      <div class="auth-note" role="status">
        <Icon name="info" class="size-3.5" />
        <span><strong>Invited?</strong> Open the link in your invitation email, or paste its code below and continue with {providerName} again.</span>
      </div>
    {/if}

    <CodeField bind:value={code} bind:input={codeEl} />
    <button
      type="button"
      class="btn btn-dark auth-submit"
      aria-busy={opening === p ? 'true' : undefined}
      aria-disabled={!usable || waiting ? 'true' : undefined}
      aria-describedby={needsCode ? 'need-code' : undefined}
      onclick={() => choose(p)}
    >
      <span class="oauth-glyph" aria-hidden="true"><ProviderMark provider={p} /></span>{opening === p ? `Opening ${providerName}…` : `Continue with ${providerName}`}
    </button>
    {#if needsCode}<p class="auth-help" id="need-code">Enter your invitation code first.</p>{/if}
    {#if error}<p class="cap-error" role="alert">{error}</p>{/if}

    <p class="auth-signup-line">Or <a href="/sign-up" onclick={useDifferentCode}>create your account with email and password</a></p>
    {#if refusal.kind === 'address'}
      <p class="auth-signup-line">Want to use a different address? Ask the person who invited you to send the invitation there.</p>
      <p class="auth-signup-line">Already have an account here? <a href="/sign-in">Sign in with your email and password</a>; you can link {providerName} in Settings afterwards.</p>
    {:else}
      <p class="auth-signup-line">Already have an account? <a href="/sign-in">Sign in with your email and password</a></p>
      <p class="auth-signup-line">No invitation? Ask an owner of the entity you’re joining to invite you.</p>
      <p class="auth-signup-line">Setting up your own? Set up your own instance</p>
    {/if}
  {:else}
    <h1 class="auth-title">Create your account</h1>
    <p class="auth-subtitle">Accounts on this instance are by invitation.</p>

    {#if notice}
      <div class="auth-note auth-note--caution" role="alert" tabindex="-1" bind:this={noteEl}>
        <Icon name="alert" class="size-3.5" />
        <span><strong>{PROVIDER_NAME[notice.provider]} sign-in didn’t finish.</strong> Nothing was created. Paste your invitation code again and retry, or open the link in your invitation email.</span>
      </div>
    {/if}

    {#if held}
      <div class="auth-field">
        <span class="auth-field-label" id="invitation-label">Invitation</span>
        <div class="invite-held" role="group" aria-labelledby="invitation-label">
          <span class="badge"><Icon name="link" class="size-3.5" />Invitation from your link</span>
          <span>Checked when you create your account.</span>
        </div>
        <p class="field-help">
          {#if opening}
            <span class="link" aria-disabled="true">Use a different code</span>
          {:else}
            <a href="/sign-up" onclick={useDifferentCode}>Use a different code</a>
          {/if}
        </p>
      </div>
    {:else}
      <CodeField bind:value={code} bind:input={codeEl} invalid={codeError} />
      <!-- With no provider buttons the line sits under the field; it is what the blocked submit reads. -->
      {#if needsCode && !hasProviders}<p class="auth-help" id="need-code">Enter your invitation code first.</p>{/if}
    {/if}

    <div class="auth-section-break">{hasProviders ? 'Then create your account, with Google, GitHub or email' : 'Then create your account with email'}</div>
    {#if hasProviders}
      <ProviderButtons providers={data.providers} {opening} blocked={(!usable && opening === null) || busy} describedby={needsCode ? 'need-code' : undefined} onchoose={choose} />
      {#if needsCode}<p class="auth-help" id="need-code">Enter your invitation code first.</p>{/if}
      <div class="auth-divider" aria-hidden="true">or</div>
    {:else}
      <NoProviders localHost={data.localHost} page="sign-up" />
    {/if}

    <form method="post" action="/sign-up" onsubmit={submit}>
      <div class="auth-field">
        <label for="sign-up-name">Name</label>
        <input id="sign-up-name" class="input" name="name" type="text" autocomplete="name" bind:value={name} required />
      </div>
      <div class="auth-field">
        <label for="sign-up-email">Email</label>
        <input id="sign-up-email" class="input" name="email" type="email" autocomplete="username" bind:value={email} required />
      </div>
      <div class="auth-field">
        <label for="sign-up-password">Password</label>
        <PasswordInput id="sign-up-password" name="password" autocomplete="new-password" placeholder={PASSWORD_PLACEHOLDER} minlength={10} maxlength={128} required aria-invalid={passwordError ? 'true' : undefined} aria-describedby={[passwordError ? 'sign-up-password-error' : 'sign-up-password-help', error ? 'sign-up-error' : ''].join(' ').trim()} bind:value={password} />
        {#if passwordError}<p id="sign-up-password-error" class="cap-error" role="alert">{passwordError}</p>
        {:else}<p id="sign-up-password-help" class="field-help">{PASSWORD_HELP}</p>{/if}
        {#if error}<p id="sign-up-error" class="cap-error" role="alert">{error}</p>{/if}
      </div>
      <button type="submit" class="btn btn-default auth-submit" aria-disabled={!usable || waiting ? 'true' : undefined} aria-describedby={serverBusy ? 'sign-up-busy' : needsCode ? 'need-code' : undefined}>Create account</button>
      {#if serverBusy}<div class="auth-note" id="sign-up-busy" role="status"><Icon name="clock" class="size-3.5" /><span>{SERVER_BUSY}</span></div>{/if}
    </form>

    <p class="auth-signup-line">Already have an account? <a href="/sign-in">Sign in</a></p>
    <p class="auth-signup-line">No invite? Set up your own instance</p>
    <p class="auth-legal-footer">By creating an account you agree to our Terms of Service and Privacy Policy.</p>
  {/if}
</AuthShell>
