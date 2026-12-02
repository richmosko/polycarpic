<script lang="ts">
  // POLY-150 R7: the held sign-in, a bare page with no server code. Web learns to show it only from the sign-in response; the hold itself is a cookie
  // the sign-in service keeps at /api/auth. The page is the same for every caller: no email, no list of factors, no "passkey available". Every
  // write is a browser fetch to /api/auth/*. Wrong codes read one way and show no count of tries; a lock shows no time (D1, D6 a).
  import AuthShell from '../../../lib/auth/AuthShell.svelte';
  import { offerPath } from '../../../lib/auth/passkey-offer';
  import { safeNext } from '../../../lib/safe-next';
  import Icon from '../../../lib/shell/Icon.svelte';
  import { api } from '../../../lib/second-step/auth-api';
  import { getCredential, type RequestOptionsJSON } from '../../../lib/second-step/webauthn';

  type View = 'code' | 'backup' | 'passkey' | 'locked' | 'expired';
  let view = $state<View>('code');
  let code = $state('');
  let backup = $state('');
  let error = $state('');
  // Passkey and code failures are two states (POLY-181 B6): a passkey failure never touches the code field.
  let pkError = $state('');
  let busy = $state(false);
  // D6 (b): a rough band the service sends only on the lock refusal of a valid hold; absent, the page says "later".
  let band = $state('');

  const next = () => new URLSearchParams(location.search).get('next');
  /** A passkey goes straight on; a code or a backup code used none, so it goes by the offer (POLY-169 R1.3). */
  const go = (usedPasskey: boolean) => location.assign(usedPasskey ? safeNext(next()) : offerPath(next()));

  /** One verify call; the answer decides the next view. 401 with no valid hold cookie: expired; 429 with the lock code: locked; anything else wrong: one message. */
  async function verify(path: '/two-factor/verify-totp' | '/two-factor/verify-backup-code', value: string) {
    if (busy) return;
    busy = true;
    error = '';
    pkError = '';
    try {
      const r = await api('POST', path, { code: value });
      if (r.ok) return go(false);
      if (r.status === 401 && r.body.code === 'INVALID_TWO_FACTOR_COOKIE') view = 'expired';
      else if (r.status === 429 && r.body.code === 'ACCOUNT_TEMPORARILY_LOCKED') {
        band = typeof r.body.pausedFor === 'string' ? r.body.pausedFor : '';
        view = 'locked';
      }
      else if (r.status === 429) error = 'Too many attempts. Wait a minute and try again.';
      else error = "That code didn't work. Check it and try again.";
    } finally {
      busy = false;
    }
  }

  async function usePasskey() {
    if (busy) return;
    busy = true;
    error = '';
    pkError = '';
    const back = view === 'locked' ? 'locked' : 'code';
    view = 'passkey';
    try {
      const o = await api<RequestOptionsJSON>('GET', '/passkey/generate-authenticate-options');
      if (o.status === 401) {
        view = 'expired';
        return;
      }
      const response = o.ok ? await getCredential(o.body) : null;
      const v = response ? await api('POST', '/passkey/verify-authentication', { response }) : null;
      if (v?.ok) return go(true);
      view = back;
      pkError = PASSKEY_FAILED;
    } catch {
      view = back;
      pkError = PASSKEY_FAILED;
    } finally {
      busy = false;
    }
  }

  const when = $derived(band === 'under_an_hour' ? 'in under an hour' : band === 'a_few_hours' ? 'in a few hours' : band === 'up_to_a_day' ? 'within a day' : '');
  const PASSKEY_FAILED = 'That passkey didn’t work. Try again, or enter a code.';
  const LOST = 'Lost every method? The person who runs this instance can reset your multi-factor authentication.';
</script>

<AuthShell art="forest">
  {#if view === 'code'}
    <form
      onsubmit={(e) => {
        e.preventDefault();
        void verify('/two-factor/verify-totp', code);
      }}
    >
      <h1 class="auth-title">Multi-factor authentication</h1>
      <p class="auth-subtitle">One more check that it’s really you. Use a passkey, or a code from an authenticator app.</p>
      <div class="auth-oauth-row">
        <button type="button" class="btn btn-dark" onclick={usePasskey} disabled={busy} aria-describedby={pkError ? 'si-pk-help si-pk-error' : 'si-pk-help'}><Icon name="key" class="size-4" />Use a passkey</button>
        <p id="si-pk-help" class="auth-passkey-help">Face ID, your fingerprint or a PIN.</p>
        {#if pkError}<p id="si-pk-error" class="cap-error auth-pk-error" role="alert">{pkError}</p>{/if}
      </div>
      <div class="auth-divider" aria-hidden="true">or</div>
      <div class="auth-field">
        <label for="si-code">Code from an authenticator app</label>
        <input id="si-code" class="input code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" bind:value={code} aria-invalid={error ? 'true' : undefined} aria-describedby={error ? 'si-error' : undefined} required />
        {#if error}<p id="si-error" class="cap-error" role="alert">{error}</p>{/if}
      </div>
      <button type="submit" class="btn btn-default auth-submit" disabled={busy}>Continue</button>
      <p class="auth-signup-line auth-left"><button type="button" class="link auth-linkbutton" onclick={() => { view = 'backup'; error = ''; pkError = ''; }}>Use a backup code</button></p>
      <p class="auth-signup-line auth-left">{LOST}</p>
    </form>
  {:else if view === 'backup'}
    <form
      onsubmit={(e) => {
        e.preventDefault();
        void verify('/two-factor/verify-backup-code', backup);
      }}
    >
      <h1 class="auth-title">Use a backup code</h1>
      <p class="auth-subtitle">Enter one of the ten codes you saved when you set up multi-factor authentication. Each works once.</p>
      <div class="auth-field">
        <label for="si-backup">Backup code</label>
        <input id="si-backup" class="input mono" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="xxxxx-xxxxx" bind:value={backup} aria-invalid={error ? 'true' : undefined} aria-describedby={error ? 'si-error' : undefined} required />
        {#if error}<p id="si-error" class="cap-error" role="alert">{error}</p>{/if}
      </div>
      <button type="submit" class="btn btn-default auth-submit" disabled={busy}>Continue</button>
      <p class="auth-signup-line auth-left"><button type="button" class="link auth-linkbutton" onclick={() => { view = 'code'; error = ''; pkError = ''; }}>Use a passkey or an authenticator app</button></p>
      <p class="auth-signup-line auth-left">Once you're in, make new codes in Settings if you are running low.</p>
    </form>
  {:else if view === 'passkey'}
    <h1 class="auth-title">Multi-factor authentication</h1>
    <div class="auth-wait" role="status">
      <span class="auth-wait-icon"><Icon name="key" class="size-6" /></span>
      <span>Follow your browser’s prompt to use a passkey.</span>
    </div>
    <div class="auth-actions"><button type="button" class="btn btn-outline" onclick={() => { view = 'code'; busy = false; pkError = ''; }}>Use a code instead</button></div>
    <p class="auth-signup-line auth-left">Nothing happened? The passkey may be on another device. Use a security key, or a code from an authenticator app.</p>
  {:else if view === 'locked'}
    <h1 class="auth-title">Codes are paused</h1>
    <p class="auth-subtitle">Too many wrong codes were entered.</p>
    <div class="auth-note auth-note--caution" role="status"><Icon name="clock" class="size-3.5" /><span><strong>Codes are paused for this account.</strong> {#if when}They work again {when}. Use a passkey, or try again then.{:else}Use a passkey, or try again later.{/if}</span></div>
    <button type="button" class="btn btn-default auth-submit" onclick={usePasskey} aria-describedby={pkError ? 'si-pk-error' : undefined}><Icon name="key" class="size-4" />Use a passkey</button>
    {#if pkError}<p id="si-pk-error" class="cap-error" role="alert">{pkError}</p>{/if}
    <p class="auth-signup-line auth-left">If this wasn't you, someone may know your password. Tell the person who runs this instance.</p>
    <p class="auth-signup-line auth-left">{LOST}</p>
    <p class="auth-signup-line auth-left"><a href="/sign-in">Back to sign in</a></p>
  {:else}
    <h1 class="auth-title">Sign in again</h1>
    <p class="auth-subtitle">For your safety, this sign-in stopped after 10 minutes or 5 wrong codes. Nothing was changed.</p>
    <a class="btn btn-default auth-submit" href="/sign-in">Start again</a>
    <p class="auth-signup-line auth-left">{LOST}</p>
  {/if}
</AuthShell>
