<script lang="ts">
  // POLY-150 Addendum 3 A2: Confirm it's you before a step-up action. Password and an authenticator code, or a passkey with user verification. Opening it
  // sends `begin` for the method shown first; switching method begins again. After a pass the host's data reloads (invalidateAll) and the action that
  // opened the dialog runs as a new request, never a replay. Same mounting (portal on document.body, no page form, fetch only to /api/auth) and clearing
  // as the set-up dialog: the password and code live only here and go on every way out. A backup code is the lost-phone path (D7 b).
  import { Dialog } from 'bits-ui';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import { onDestroy, onMount, tick } from 'svelte';
  import { BUSY_HOLD_MS, SERVER_BUSY } from '../auth/messages';
  import { PROVIDER_NAME, PROVIDER_ORDER, type Provider } from '../auth/notice';
  import ProviderMark from '../auth/ProviderMark.svelte';
  import { providerNames, type LinkedAccount } from '../auth/provider-rows';
  import { forgetReturn, rememberReturn, type PendingReturn } from '../auth/reauth-return';
  import Icon from '../shell/Icon.svelte';
  import AltMethods from './AltMethods.svelte';
  import { api } from './auth-api';
  import { getCredential, type RequestOptionsJSON } from './webauthn';

  let {
    action,
    hasApp,
    hasPasskey,
    hasPassword = true,
    confirmLabel = 'Confirm',
    destructive = false,
    returnFocus,
    returnTo = { key: 'second-step' },
    onconfirmed,
    onclose,
  }: {
    /** Where a provider-only account comes back to after "Sign in again", and the action still to press there (POLY-174, seceng C5). */
    returnTo?: PendingReturn;
    /** The submit button's words, and whether what it confirms takes something away (POLY-129). */
    confirmLabel?: string;
    destructive?: boolean;
    /** Where focus goes when the dialog closes, for a caller whose opener is gone by then. */
    returnFocus?: () => HTMLElement | null;
    /** Without a password of its own the account types none: a sign-in under 5 minutes old stands in for it (seceng O4). */
    hasPassword?: boolean;
    /** The action's name as a phrase that starts a sentence: "Making new backup codes". */
    action: string;
    /** The user has an authenticator app (my_second_step's totp_added_at); without one the dialog is the passkey-only variant. */
    hasApp: boolean;
    /** The user has a passkey: the paused state offers it only then. */
    hasPasskey: boolean;
    /** Runs after a pass, once the data has reloaded. */
    onconfirmed: () => void;
    onclose: () => void;
  } = $props();

  type Method = 'totp' | 'backup_code' | 'passkey';
  /** The provider variant's last sentence, by the page it comes back to (wording.md). */
  const RETURN_LINE: Record<PendingReturn['key'], string> = {
    invitation: 'You come back to this invitation to finish accepting; nothing changes until you do.',
    entities: '',
    'second-step': '',
  };
  // svelte-ignore state_referenced_locally
  let method = $state<Method>(hasApp ? 'totp' : 'passkey');
  let challengeId = $state('');
  let options = $state<RequestOptionsJSON | null>(null);
  let password = $state('');
  let code = $state('');
  let backupCode = $state('');
  let error = $state('');
  let paused = $state(false);
  let signInAgain = $state(false);
  let busy = $state(false);
  /** The service was at its cap: an info note, and the same challenge is tried again (DESIGN 5.15 #server-busy). */
  let serverBusy = $state(false);
  let pwEl = $state<HTMLInputElement | null>(null);

  const clear = () => {
    password = '';
    code = '';
    backupCode = '';
    challengeId = '';
    options = null;
  };
  const close = () => {
    clear();
    onclose();
  };
  onDestroy(clear);

  async function begin(m: Method) {
    method = m;
    error = '';
    options = null;
    const r = await api<{ challengeId?: string; options?: RequestOptionsJSON }>('POST', '/second-step/reauth/begin', { method: m });
    if (r.ok && typeof r.body.challengeId === 'string') {
      challengeId = r.body.challengeId;
      options = r.body.options ?? null;
    } else refused(r);
  }
  onMount(() => void begin(method));

  /** For the provider variant: the providers this account signs in with, read only when it is shown. */
  let accounts = $state<LinkedAccount[]>([]);
  const providerList = $derived(providerNames(accounts));
  const glyph = $derived<Provider>(PROVIDER_ORDER.find((p) => accounts.some((a) => a.providerId === p)) ?? 'google');
  async function askToSignInAgain() {
    const r = await api<LinkedAccount[]>('GET', '/list-accounts');
    if (r.ok && Array.isArray(r.body)) accounts = r.body as unknown as LinkedAccount[];
    signInAgain = true;
  }

  async function passed() {
    clear();
    await invalidateAll();
    onconfirmed();
  }
  /** A refusal, by status and code only (Addendum 4); the service's message is never shown. */
  function refused(r: { status: number; body: { code?: string } }) {
    serverBusy = r.status === 503 && r.body.code === 'AUTH_BUSY';
    if (serverBusy) error = '';
    else if (r.status === 401) location.assign('/sign-in');
    else if (r.status === 429 && r.body.code === 'ACCOUNT_TEMPORARILY_LOCKED') paused = true;
    else if (r.status === 429) error = 'Too many attempts. Wait a minute and try again.';
    else if (r.status === 403 && r.body.code === 'challenge_expired') {
      error = 'Try again.';
      void renew();
    } else if (r.status === 403 && r.body.code === 'recent_sign_in_required') void askToSignInAgain();
    else if (r.status === 403 && r.body.code === 'step_up_failed') error = method === 'passkey' ? "That passkey didn't work. Try again." : hasPassword ? "That password or code didn't work. Check both and try again." : "That code didn't work. Check it and try again.";
    else error = 'That did not work. Close this and try again.';
  }
  /** A new challenge for the method on screen, keeping the message that asked for it. */
  async function renew() {
    const keep = error;
    await begin(method);
    if (!error && !paused) error = keep;
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy || !challengeId) return;
    busy = true;
    error = '';
    serverBusy = false;
    try {
      const proof = hasPassword ? { challengeId, password } : { challengeId };
      const r = await api('POST', '/second-step/reauth', method === 'backup_code' ? { ...proof, backupCode } : { ...proof, code });
      if (r.ok) return await passed();
      password = ''; // a refusal clears both: the password does not outlive its request, and step_up_failed does not say which was wrong
      code = '';
      backupCode = '';
      refused(r);
      await tick();
      pwEl?.focus(); // back to the password: both fields are empty and the one message above them names neither
      // a wrong password or code does not consume the challenge, so the same one is retried
    } finally {
      if (serverBusy) setTimeout(() => (busy = false), BUSY_HOLD_MS);
      else busy = false;
    }
  }

  /** This session ends first: a provider refuses a browser that already holds one. */
  async function signOutAndSignIn() {
    const userId = page.data.session?.user.id;
    if (userId) rememberReturn(returnTo, userId);
    const r = await api('POST', '/sign-out', {});
    if (r.ok) return location.assign('/sign-in');
    forgetReturn();
    error = r.status === 429 ? 'Too many attempts. Wait a minute and try again.' : 'That did not work. Close this and try again.';
  }

  async function usePasskey() {
    if (busy) return;
    busy = true;
    error = '';
    serverBusy = false;
    try {
      if (method !== 'passkey' || !options) await begin('passkey');
      const o = options;
      const response = o ? await getCredential(o) : null;
      const r = response ? await api('POST', '/second-step/reauth/passkey', { challengeId, response }) : null;
      if (r?.ok) return await passed();
      if (r) refused(r);
      else error = "That passkey didn't work. Try again.";
      if (!paused && !(r?.status === 403 && r.body.code === 'challenge_expired')) await begin('passkey'); // a failed assertion consumed the challenge
      if (!error) error = "That passkey didn't work. Try again.";
    } finally {
      busy = false;
    }
  }

  const field = 'border-input bg-card text-foreground focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none';
  const primary = 'bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50 aria-disabled:opacity-50';
  const submitClass = $derived(destructive ? primary.replace('bg-primary text-primary-foreground', 'bg-destructive text-destructive-foreground') : primary);
  const ghost ='text-foreground hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-sm focus-visible:ring-2 focus-visible:outline-none';
  const link = 'text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded text-sm underline focus-visible:ring-2 focus-visible:outline-none';
</script>

<svelte:window onpagehide={clear} />

<Dialog.Root open={true} onOpenChange={(o) => !o && close()}>
  <Dialog.Portal to={document.body}>
    <Dialog.Overlay class="fixed inset-0 z-40 bg-black/50" />
    <Dialog.Content
      onCloseAutoFocus={(e) => {
        const to = returnFocus?.();
        if (!to) return;
        e.preventDefault();
        to.focus();
      }}
      class="bg-card text-card-foreground border-border fixed top-1/2 left-1/2 z-50 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border p-6 shadow-lg">
      <Dialog.Title class="font-heading text-lg font-semibold">Confirm it's you</Dialog.Title>
      <Dialog.Description class="text-muted-foreground mt-1 text-sm">{action} needs a fresh check. You won't be asked again for 5 minutes.</Dialog.Description>
      <div class="mt-4 flex flex-col gap-3 text-sm">
        {#if serverBusy}<div id="ciy-busy" role="status" class="border-border bg-muted text-muted-foreground flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]"><Icon name="clock" class="mt-0.5 size-3.5 shrink-0" /><span>{SERVER_BUSY}</span></div>{/if}
        {#if paused}
          <div role="status" class="flex items-start gap-2 rounded-md bg-[color-mix(in_srgb,var(--warning)_14%,var(--card))] p-3 text-sm text-warning-foreground dark:text-warning"><Icon name="clock" class="mt-0.5 size-4 shrink-0" /><span><strong>Codes are paused</strong> after too many wrong codes. Try again later.</span></div>
          {#if hasPasskey}<p class="text-muted-foreground text-xs">Use a passkey if you have one; it still works.</p>{/if}
          <div class="flex justify-end gap-2">
            <button type="button" class={ghost} onclick={close}>Cancel</button>
            {#if hasPasskey}<button type="button" class={primary} disabled={busy} onclick={() => { paused = false; void usePasskey(); }}>Use a passkey</button>{/if}
          </div>
        {:else if signInAgain}
          <p>You signed in with {providerList} more than 5 minutes ago. Sign in with {providerList} again to confirm. {RETURN_LINE[returnTo.key]}</p>
          {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}
          {#if hasPasskey}<AltMethods onpasskey={usePasskey} />{/if}
          <div class="flex flex-wrap justify-end gap-2">
            <button type="button" class={ghost} onclick={close}>Cancel</button>
            <button type="button" class="bg-foreground text-background focus-visible:ring-ring inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none" onclick={signOutAndSignIn}><span class="inline-flex size-4" aria-hidden="true"><ProviderMark provider={glyph} /></span>Sign in again to confirm</button>
          </div>
        {:else if method === 'passkey'}
          <p>Your browser asks for Touch ID, Face ID or your security key.</p>
          {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}
          {#if hasApp}<p class="text-xs"><button type="button" class={link} onclick={() => begin('totp')}>Use your authenticator app</button></p>{/if}
          <div class="flex justify-end gap-2">
            <button type="button" class={ghost} onclick={close}>Cancel</button>
            <button type="button" class={primary} disabled={busy} onclick={usePasskey}>{hasApp ? 'Use a passkey' : 'Use your passkey'}</button>
          </div>
        {:else if method === 'backup_code'}
          <form onsubmit={submit} class="flex flex-col gap-3">
            {#if error}<p id="ciy-msg" role="alert" class="text-destructive text-sm">{error}</p>{/if}
            {#if hasPassword}
              <div class="flex flex-col gap-1">
                <label for="ciy-pw-b">Password</label>
                <input id="ciy-pw-b" bind:this={pwEl} class={field} type="password" autocomplete="current-password" aria-describedby={error ? 'ciy-msg' : undefined} bind:value={password} required />
              </div>
            {/if}
            <div class="flex flex-col gap-1">
              <label for="ciy-backup">Backup code</label>
              <input id="ciy-backup" class="{field} font-mono" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="xxxxx-xxxxx" aria-describedby={error ? 'ciy-msg' : undefined} bind:value={backupCode} required />
            </div>
            <p class="text-muted-foreground text-xs">Each backup code works once. <button type="button" class={link} onclick={() => begin('totp')}>Use your authenticator app</button></p>
            <div class="flex justify-end gap-2">
              <button type="button" class={ghost} onclick={close}>Cancel</button>
              <button type="submit" class={submitClass} disabled={(busy && !serverBusy) || !challengeId} aria-disabled={busy && serverBusy ? 'true' : undefined} aria-describedby={serverBusy ? 'ciy-busy' : undefined}>{confirmLabel}</button>
            </div>
          </form>
        {:else}
          <form onsubmit={submit} class="flex flex-col gap-3">
            {#if error}<p id="ciy-msg" role="alert" class="text-destructive text-sm">{error}</p>{/if}
            {#if hasPassword}
              <div class="flex flex-col gap-1">
                <label for="ciy-pw">Password</label>
                <input id="ciy-pw" bind:this={pwEl} class={field} type="password" autocomplete="current-password" aria-describedby={error ? 'ciy-msg' : undefined} bind:value={password} required />
              </div>
            {/if}
            <div class="flex flex-col gap-1">
              <label for="ciy-code">Code from your authenticator app</label>
              <input id="ciy-code" class="{field} font-mono text-xl tracking-[0.4em] text-center" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" aria-describedby={error ? 'ciy-msg' : undefined} bind:value={code} required />
            </div>
            <AltMethods onpasskey={usePasskey} onbackup={() => begin('backup_code')} />
            <div class="flex justify-end gap-2">
              <button type="button" class={ghost} onclick={close}>Cancel</button>
              <button type="submit" class={submitClass} disabled={(busy && !serverBusy) || !challengeId} aria-disabled={busy && serverBusy ? 'true' : undefined} aria-describedby={serverBusy ? 'ciy-busy' : undefined}>{confirmLabel}</button>
            </div>
          </form>
        {/if}
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
