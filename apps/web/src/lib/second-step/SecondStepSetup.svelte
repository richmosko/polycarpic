<script lang="ts">
  // POLY-150 R3: the one set-up dialog (and Settings' Make new codes). Rendered by bits-ui into document.body, so it never sits inside a page <form>.
  // Its steps are <form>s of their own with no action and no method: every submit calls preventDefault() and posts only by fetch to /api/auth/*.
  // Every secret (password, code, URI, key, QR, backup codes) lives only in this component's state and is cleared on every way out (R3.5).
  import { Dialog } from 'bits-ui';
  import { beforeNavigate, goto, invalidateAll } from '$app/navigation';
  import { onDestroy, onMount, tick } from 'svelte';
  import { page } from '$app/state';
  import { lockedSetUp } from './locked.svelte';
  import { BUSY_HOLD_MS, SERVER_BUSY, TOO_MANY } from '../auth/messages';
  import { markEnrolled, pastOffer, rememberSetup } from '../auth/passkey-offer';
  import { safeNext } from '../safe-next';
  import { providerNames, type LinkedAccount } from '../auth/provider-rows';
  import WaitDisc from './WaitDisc.svelte';
  import Icon from '../shell/Icon.svelte';
  import { api } from './auth-api';
  import { createCredential, type CreationOptionsJSON } from './webauthn';
  import { keyFromUri, qrPath } from './qr';

  type Step = 'password' | 'recent-sign-in' | 'no-mail' | 'email-not-sent' | 'email' | 'method' | 'scan' | 'wait' | 'restart' | 'codes' | 'done';
  let {
    mode = 'setup',
    resume = 'password',
    title = mode === 'newcodes' ? 'Make new backup codes' : mode === 'addapp' ? 'Add an authenticator app' : 'Set up multi-factor authentication',
    subtitle = mode === 'newcodes'
      ? 'New codes replace the ones you have now.'
      : mode === 'addapp'
        ? 'A 6-digit code from an app on your phone, for when your passkey isn’t at hand.'
        : 'Multi-factor authentication is a quick check that it’s really you each time you sign in, usually Face ID or your fingerprint. It keeps someone who learns your password away from your books. Everyone who shares an entity with others needs it.',
    next,
    passwordNote = 'Next we email you a code, then you choose a passkey or an authenticator app.',
    hasPassword = true,
    resetCodeNeeded = false,
    onfinish,
    onclose,
  }: {
    /** `addapp`: an authenticator app for a user who already has a method, after Confirm it's you. */
    mode?: 'setup' | 'newcodes' | 'addapp';
    /** Where a reopened set-up resumes (my_second_step's `step`). */
    resume?: 'password' | 'email_code' | 'factor';
    title?: string;
    subtitle?: string;
    /** After Done, go here (through safeNext). Absent: stay on the page that opened the dialog. */
    next?: string | null;
    /** The account has a password of its own. Without one the dialog shows no password field anywhere (seceng O4). */
    hasPassword?: boolean;
    /** An operator reset is pending: step 2 also asks for the code read out on the call (my_second_step's flag, R5). */
    resetCodeNeeded?: boolean;
    /** The line under the first step, for a caller with something to add (POLY-129, set-up first). */
    passwordNote?: string;
    /** Called instead of onclose when the dialog closes after multi-factor authentication was turned on, however it closes. */
    onfinish?: () => void;
    onclose: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let step = $state<Step>(mode === 'addapp' ? 'method' : mode === 'setup' && resume === 'email_code' ? 'email' : mode === 'setup' && resume === 'factor' ? 'method' : 'password');
  let busy = $state(false);
  let error = $state('');
  /** A refusal of the read-out code, on its own field. */
  let readoutError = $state('');
  /** The service was at its cap: an info note above the fields, and the button held for a moment (DESIGN 5.15 #server-busy). */
  let serverBusy = $state(false);
  /** The providers a password-less account signs in with, for the lines that name them. */
  let signsInWith = $state('Google or GitHub');
  onMount(async () => {
    if (hasPassword) return;
    const r = await api<LinkedAccount[]>('GET', '/list-accounts');
    if (r.ok && Array.isArray(r.body)) signsInWith = providerNames(r.body as unknown as LinkedAccount[]);
  });
  /** The password field on screen: only one of the steps that has one is shown at a time. */
  let pwEl = $state<HTMLInputElement | null>(null);
  // Secrets: this component's own state, nowhere else.
  let password = $state('');
  let code = $state('');
  let sentTo = $state('');
  let readout = $state('');
  // svelte-ignore state_referenced_locally
  let method = $state<'app' | 'passkey'>(mode === 'addapp' ? 'app' : 'passkey');
  let passkeyName = $state('');
  let totpUri = $state('');
  let codes = $state<string[]>([]);
  let saved = $state(false);
  let confirmLeave = $state(false);
  let pendingTo: URL | null = null;
  let leaving = false;

  const qr = $derived(totpUri ? qrPath(totpUri) : null);
  const key = $derived(totpUri ? keyFromUri(totpUri) : '');
  const stepLabel = $derived(
    mode === 'addapp' && (step === 'method' || step === 'scan')
      ? ''
      : step === 'recent-sign-in' || (!hasPassword && (step === 'password' || step === 'restart' || step === 'email-not-sent' || step === 'no-mail'))
        ? 'Step 1 of 3 · Confirm it’s you'
        : step === 'password' || step === 'restart' || step === 'email-not-sent' || step === 'no-mail'
          ? 'Step 1 of 3 · Your password'
          : step === 'email'
            ? resetCodeNeeded ? 'Step 2 of 3 · Two codes' : 'Step 2 of 3 · Check your email'
            : step === 'scan'
              ? 'Step 3 of 3 · Add Polycarpic to your authenticator app'
              : step === 'method' || step === 'wait'
                ? 'Step 3 of 3 · Choose your method'
                : step === 'codes' ? 'Last step · Save your backup codes' : '',
  );

  function clearSecrets() {
    password = '';
    code = '';
    totpUri = '';
    codes = [];
    saved = false;
    sentTo = '';
    readout = '';
    passkeyName = '';
  }
  let enrolled = false;
  /** POLY-166: how many entities were locked when the dialog opened, wherever it was opened from. */
  const lockedAtOpen = (page.data.locked as number | undefined) ?? 0;
  function turnedOn() {
    enrolled = true;
    markEnrolled(); // before the data reloads: from here the offer has nothing left to say in this tab
  }
  function close() {
    clearSecrets();
    if (enrolled && lockedAtOpen > 0) {
      // Done: the entities are open in the database now, so the page reads itself again in place and says so.
      lockedSetUp.unlocked = lockedAtOpen;
      void invalidateAll();
    }
    if (enrolled && onfinish) onfinish();
    else onclose();
  }
  /** Close, Escape and the backdrop: with codes on screen that were not saved, ask first (R3.4). */
  function requestClose() {
    if (step === 'codes' && !saved) {
      confirmLeave = true;
      return;
    }
    close();
  }

  beforeNavigate(({ cancel, to }) => {
    if (leaving) return;
    if (step === 'codes' && !saved) {
      cancel();
      pendingTo = to?.url ?? null;
      confirmLeave = true;
      return;
    }
    clearSecrets();
  });
  onDestroy(clearSecrets);

  function leaveAnyway() {
    leaving = true;
    const to = pendingTo;
    confirmLeave = false;
    close();
    if (to) void goto(to);
  }

  /** Arrow keys move the choice, as a radio group does: only the checked card is in the tab order. */
  function chooseByKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    method = method === 'app' ? 'passkey' : 'app';
    error = '';
    const cards = (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="radio"]');
    cards[method === 'passkey' ? 0 : 1]?.focus();
  }

  const cleanly = (e: SubmitEvent, run: () => Promise<void>) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    readoutError = '';
    serverBusy = false;
    void run().finally(() => {
      if (serverBusy) setTimeout(() => (busy = false), BUSY_HOLD_MS);
      else busy = false;
    });
  };
  /** Checked before any other reading of an answer: a busy 503 is not "no mail". Focus goes back to the cleared password. */
  const turnedAway = async (r: { status: number; body: { code?: string } }) => {
    serverBusy = r.status === 503 && r.body.code === 'AUTH_BUSY';
    if (serverBusy) {
      await tick();
      pwEl?.focus();
    }
    return serverBusy;
  };
  const lapsed = (r: { status: number; body: { code?: string } }) => {
    if (r.status === 403 && r.body.code === 'email_confirmation_required') {
      step = 'restart';
      password = '';
      return true;
    }
    return false;
  };

  /** A refusal or a fault with no state of its own: it says nothing was changed, with no detail. */
  const FAILED = 'That didn’t work, and nothing was changed. Try again in a minute.';

  /** What a route that takes the password is sent: nothing at all on an account with none (O4). */
  const proof = () => (hasPassword ? { password } : {});

  const sendNow = async () => {
      const r = await api<{ sentTo?: string }>('POST', '/second-step/send-code', proof());
      password = ''; // the dialog keeps no password past its own request (S5, DESIGN 5.15)
      if (await turnedAway(r)) return;
      // Each answer's state is seceng A5.4's. The per-address cap reads as sent, so the dialog never says which rule held a send back.
      if (r.ok || (r.status === 429 && r.body.code === 'mail_capped')) {
        sentTo = typeof r.body.sentTo === 'string' ? r.body.sentTo : '';
        code = '';
        step = 'email';
      } else if (r.status === 429) error = TOO_MANY;
      else if (r.status === 503 && r.body.code === 'mailer_unavailable') step = 'no-mail';
      else if (r.status === 502 && r.body.code === 'mail_send_failed') step = 'email-not-sent';
      else if (r.status === 403 && r.body.code === 'recent_sign_in_required') step = 'recent-sign-in';
      else if (r.body.code === 'invalid_password') error = "That password isn't right.";
      else error = FAILED;
  };
  const sendCode = (e: SubmitEvent) => cleanly(e, sendNow);

  const confirmCode = (e: SubmitEvent) =>
    cleanly(e, async () => {
      // After a reset the read-out code goes first: a mailed code confirmed before it is refused and counted (R1.6). A refused read-out
      // code leaves the mailed one unsent and kept in its field.
      if (resetCodeNeeded) {
        const first = await api('POST', '/second-step/confirm-reset-code', { code: readout });
        if (!first.ok) {
          if (first.status === 429) error = TOO_MANY;
          else if (first.status === 403 && first.body.code === 'invalid_code') readoutError = 'That code didn’t work. It may be mistyped, more than 30 minutes old, or tried too many times. Check it with the person on the call; if it still fails, ask them to reset your multi-factor authentication again.';
          else error = FAILED;
          return;
        }
      }
      const r = await api('POST', '/second-step/confirm-code', { code });
      if (r.ok) {
        code = '';
        readout = '';
        step = 'method';
      } else if (lapsed(r)) return;
      else if (r.status === 429) error = 'Too many attempts. Wait a minute and try again.';
      else error = 'That code is wrong or has expired. Check the latest email, or send a new code. After 5 wrong tries a code stops working.';
    });

  /** A password-less account past the 5 minutes: this session ends first (a provider refuses a browser that holds one), and the tab remembers the set-up. */
  const signInAgain = (e: SubmitEvent) =>
    cleanly(e, async () => {
      const r = await api('POST', '/sign-out', {});
      if (!r.ok) {
        error = r.status === 429 ? TOO_MANY : FAILED;
        return;
      }
      rememberSetup();
      leaving = true;
      location.assign(`/sign-in?${new URLSearchParams({ next: '/settings/second-step?setup=1' })}`);
    });

  const showQr = (e: SubmitEvent) =>
    cleanly(e, async () => {
      const r = await api<{ totpURI?: string; backupCodes?: string[] }>('POST', '/two-factor/enable', proof());
      password = '';
      if (await turnedAway(r)) return;
      if (r.ok && typeof r.body.totpURI === 'string') {
        totpUri = r.body.totpURI;
        codes = Array.isArray(r.body.backupCodes) ? r.body.backupCodes : [];
        code = '';
        step = 'scan';
      } else if (lapsed(r)) return;
      else if (r.body.code === 'invalid_password') error = "That password isn't right.";
      else if (r.status === 429) error = TOO_MANY;
      else error = FAILED;
    });

  const turnOn = (e: SubmitEvent) =>
    cleanly(e, async () => {
      const r = await api('POST', '/two-factor/verify-totp', { code });
      if (r.ok) {
        code = '';
        totpUri = ''; // the URI, the key and the QR are dropped; no route returns them again (S7, S9)
        turnedOn();
        step = 'codes';
        await invalidateAll(); // the session rotated: the host's data loads under the new handle (R3.6)
      } else if (r.status === 429) error = 'Too many attempts. Wait a minute and try again.';
      else error = "That code didn't match. Enter the newest code your app shows; each lasts 30 seconds. If it still fails, check that your phone sets its clock automatically.";
    });

  const createPasskey = (e: SubmitEvent) =>
    cleanly(e, async () => {
      const failed = () => {
        step = 'method';
        error = "The passkey wasn't created. The prompt may have been closed, or this device can't make one. Try again, or choose Authenticator app.";
      };
      step = 'wait';
      const o = await api<CreationOptionsJSON>('GET', '/passkey/generate-register-options');
      if (!o.ok) return failed();
      const response = await createCredential(o.body);
      if (!response) return failed();
      const v = await api('POST', '/passkey/verify-registration', { response, name: passkeyName.trim() || 'Passkey' }); // never createSession (S19)
      if (!v.ok) return failed();
      turnedOn();
      step = 'done';
      await invalidateAll();
    });

  const newCodes = (e: SubmitEvent) =>
    cleanly(e, async () => {
      const r = await api<{ backupCodes?: string[] }>('POST', '/two-factor/generate-backup-codes', proof());
      password = '';
      if (await turnedAway(r)) return;
      if (r.ok && Array.isArray(r.body.backupCodes)) {
        codes = r.body.backupCodes;
        saved = false;
        step = 'codes';
      } else if (r.body.code === 'invalid_password') error = "That password isn't right.";
      else if (r.status === 429) error = TOO_MANY;
      else error = FAILED;
    });

  const restart = (e: SubmitEvent) =>
    cleanly(e, async () => {
      await sendNow(); // a refusal is shown on this step
    });

  async function copyKey() {
    await navigator.clipboard?.writeText(key.replace(/\s/g, '')).catch(() => {});
  }
  async function copyAll() {
    await navigator.clipboard?.writeText(codes.join('\n')).catch(() => {});
  }
  function download() {
    const url = URL.createObjectURL(new Blob([`${codes.join('\n')}\n`], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'polycarpic-backup-codes.txt';
    a.click();
    URL.revokeObjectURL(url); // the object URL is revoked once used
  }
  function finish() {
    const go = mode === 'setup' && next ? pastOffer(safeNext(next)) : null;
    close();
    if (go) void goto(go);
  }

  const field = 'border-input bg-card text-foreground focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none';
  const primary = 'bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50 aria-disabled:opacity-50';
  const ghost = 'text-foreground hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-sm focus-visible:ring-2 focus-visible:outline-none';
  const outline = 'border-border bg-card text-card-foreground hover:bg-accent focus-visible:ring-ring rounded-md border px-3 py-1.5 text-sm focus-visible:ring-2 focus-visible:outline-none';
</script>

<!-- A key or QR restored from the back-forward cache is never shown: the page is left with nothing in it (R3.5). -->
<svelte:window onpagehide={clearSecrets} />

<Dialog.Root open={true} onOpenChange={(o) => !o && requestClose()}>
  <Dialog.Portal to={document.body}>
    <Dialog.Overlay class="fixed inset-0 z-40 bg-black/50" />
    <Dialog.Content
      class="bg-card text-card-foreground border-border fixed top-1/2 left-1/2 z-50 max-h-[90svh] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border p-6 shadow-lg"
    >
      <Dialog.Title class="font-heading text-lg font-semibold">{title}</Dialog.Title>
      <Dialog.Description class="text-muted-foreground mt-1 text-sm">{subtitle}</Dialog.Description>

      {#if confirmLeave}
        <div class="mt-4 flex flex-col gap-3 text-sm" role="alertdialog" aria-label="Leave without saving your codes?">
          <p><strong>Leave without saving your codes?</strong> They are already on, and they will not be shown again.</p>
          <div class="flex justify-end gap-2">
            <button type="button" class={ghost} onclick={() => (confirmLeave = false)}>Stay</button>
            <button type="button" class={primary} onclick={leaveAnyway}>Leave anyway</button>
          </div>
        </div>
      {:else}
        <div class="mt-4 flex flex-col gap-3 text-sm">
          {#if stepLabel}<p class="text-muted-foreground text-xs font-medium">{stepLabel}</p>{/if}
          {#if serverBusy}<div id="ssd-busy" role="status" class="border-border bg-muted text-muted-foreground flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]"><Icon name="clock" class="mt-0.5 size-3.5 shrink-0" /><span>{SERVER_BUSY}</span></div>{/if}

          {#if step === 'password' || step === 'email-not-sent'}
            <form onsubmit={mode === 'newcodes' ? newCodes : sendCode} class="flex flex-col gap-3">
              {#if step === 'email-not-sent'}
                <div role="alert" class="text-warning-foreground dark:text-warning flex items-start gap-2 rounded-md bg-[color-mix(in_srgb,var(--warning)_14%,var(--card))] px-3 py-2.5 text-[13px]"><Icon name="mail" class="mt-0.5 size-3.5 shrink-0" /><span><strong>The email with your code couldn’t be sent just now.</strong> {hasPassword ? 'Nothing was changed. Wait a minute, enter your password and try again.' : 'Nothing was changed. Wait a minute and try again.'}</span></div>
              {/if}
              {#if hasPassword}
                <div class="flex flex-col gap-1">
                  <label for="ssd-pw">Password</label>
                  <input id="ssd-pw" bind:this={pwEl} class={field} type="password" autocomplete="current-password" placeholder="Password" bind:value={password} required />
                </div>
              {:else if mode === 'setup' && step === 'password'}
                <p>You sign in with {signsInWith}, so there is no password to type. You signed in a few minutes ago, and that counts as this check.</p>
              {/if}
              {#if mode === 'setup' && step === 'password'}<p class="text-muted-foreground text-xs">{passwordNote}</p>{/if}
              {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}
              <div class="flex justify-end gap-2">
                <button type="button" class={ghost} onclick={close}>Cancel</button>
                <button type="submit" class={primary} disabled={busy && !serverBusy} aria-disabled={busy && serverBusy ? 'true' : undefined} aria-describedby={serverBusy ? 'ssd-busy' : undefined}>{mode === 'newcodes' ? 'Make new codes' : step === 'email-not-sent' ? 'Send the code' : 'Continue'}</button>
              </div>
            </form>
          {:else if step === 'recent-sign-in'}
            <form onsubmit={signInAgain} class="flex flex-col gap-3">
              <div role="status" class="border-border bg-muted text-muted-foreground flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]"><Icon name="clock" class="mt-0.5 size-3.5 shrink-0" /><span>You sign in with {signsInWith}, so this check needs a sign-in from the last 5 minutes. Sign in again, and this set-up opens straight after.</span></div>
              {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}
              <div class="flex justify-end gap-2">
                <button type="button" class={ghost} onclick={close}>Cancel</button>
                <button type="submit" class={primary} disabled={busy}>Sign in again</button>
              </div>
            </form>
          {:else if step === 'no-mail'}
            <div role="status" class="border-border bg-muted text-muted-foreground flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]"><Icon name="info" class="mt-0.5 size-3.5 shrink-0" /><span>Codes can't be sent from this server yet, so multi-factor authentication can't be set up. Ask the person who runs Polycarpic.</span></div>
            <div class="flex justify-end"><button type="button" class={primary} onclick={close}>Close</button></div>
          {:else if step === 'email'}
            <form onsubmit={confirmCode} class="flex flex-col gap-3">
              {#if resetCodeNeeded}
                <p>Your multi-factor authentication was reset by the person who runs Polycarpic, so this needs two codes: one we’ve asked to be emailed to <span class="font-mono">{sentTo || 'your account email'}</span>, and one they read to you on the phone call they make to you.</p>
              {:else}
                <p>We've asked for a code to be sent to <span class="font-mono">{sentTo || 'your account email'}</span>. It can take a few minutes. This confirms it's really you before multi-factor authentication is first set up.</p>
              {/if}
              <div class="flex flex-col gap-1">
                <label for="ssd-code">Code from the email</label>
                <input id="ssd-code" class="{field} font-mono text-xl tracking-[0.4em] text-center" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" bind:value={code} aria-invalid={error ? 'true' : undefined} aria-describedby={error ? 'ssd-code-error' : undefined} required />
                {#if error}<p id="ssd-code-error" role="alert" class="text-destructive text-xs">{error}</p>{/if}
              </div>
              {#if resetCodeNeeded}
                <div class="flex flex-col gap-1">
                  <label for="ssd-readout">8-digit code from the call</label>
                  <input id="ssd-readout" class="{field} font-mono text-xl tracking-[0.4em] text-center" inputmode="numeric" autocomplete="off" maxlength="9" placeholder="0000 0000" bind:value={readout} aria-invalid={readoutError ? 'true' : undefined} aria-describedby={readoutError ? 'ssd-readout-error' : 'ssd-readout-help'} required />
                  {#if readoutError}<p id="ssd-readout-error" role="alert" class="text-destructive text-xs">{readoutError}</p>
                  {:else}<p id="ssd-readout-help" class="text-muted-foreground text-xs">It works for 30 minutes. Only the person who reset your multi-factor authentication reads it to you, on a call they place. Never give it to anyone who asks for it.</p>{/if}
                </div>
              {/if}
              <!-- An account with no password is never told a password is asked for (O4). -->
              {#if !readoutError}
                <p class="text-muted-foreground text-xs">
                  {resetCodeNeeded ? 'Didn’t get the email? Check spam, or' : error ? "Didn't get it? Check spam, or" : "This code works for 10 minutes, once, in this window. Didn't get it? Check spam, or"}
                  <button type="button" class="underline" onclick={() => { step = 'password'; error = ''; code = ''; readout = ''; }}>send a new code</button>{hasPassword ? ', which asks for your password again.' : '.'}
                  {#if resetCodeNeeded}Not on the call any more? Ask them to call you back and reset your multi-factor authentication again; that gives a new phone code.{:else if error}A new code replaces the last one.{/if}
                </p>
              {/if}
              <div class="flex justify-end gap-2">
                <button type="button" class={ghost} onclick={close}>Cancel</button>
                <button type="submit" class={primary} disabled={busy}>Continue</button>
              </div>
            </form>
          {:else if step === 'restart'}
            <form onsubmit={restart} class="flex flex-col gap-3">
              <p>This set-up took longer than 10 minutes, so for your safety it starts again from your password. Nothing was turned on.</p>
              {#if hasPassword}
                <div class="flex flex-col gap-1">
                  <label for="ssd-restart">Password</label>
                  <input id="ssd-restart" bind:this={pwEl} class={field} type="password" autocomplete="current-password" placeholder="Password" bind:value={password} required />
                </div>
              {/if}
              {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}
              <div class="flex justify-end gap-2">
                <button type="button" class={ghost} onclick={close}>Cancel</button>
                <button type="submit" class={primary} disabled={busy && !serverBusy} aria-disabled={busy && serverBusy ? 'true' : undefined} aria-describedby={serverBusy ? 'ssd-busy' : undefined}>Continue</button>
              </div>
            </form>
          {:else if step === 'method'}
            {#if mode !== 'addapp'}
            <div role="radiogroup" aria-label="Multi-factor authentication method" class="grid gap-2 sm:grid-cols-2" tabindex="-1" onkeydown={chooseByKey}>
              {#each [{ id: 'passkey', name: 'Passkey', text: 'Face ID, your fingerprint or your device PIN. Nothing to type, and it signs you in without a password.' }, { id: 'app', name: 'Authenticator app', text: 'A 6-digit code from an app on your phone, typed after your password.' }] as m (m.id)}
                <button
                  type="button"
                  role="radio"
                  aria-checked={method === m.id}
                  tabindex={method === m.id ? 0 : -1}
                  class="border-border rounded-md border p-3 text-left {method === m.id ? 'border-primary bg-accent' : 'bg-card'} focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none"
                  onclick={() => { method = m.id as 'app' | 'passkey'; error = ''; }}
                >
                  <span class="flex items-center gap-1.5 font-medium"><Icon name={m.id === 'passkey' ? 'key' : 'smartphone'} class="size-3.5 shrink-0" />{m.name}</span>
                  <span class="text-muted-foreground text-xs">{m.text}</span>
                </button>
              {/each}
            </div>
            {/if}
            {#if method === 'app'}
              <form onsubmit={showQr} class="flex flex-col gap-3">
                {#if hasPassword}
                  <div class="flex flex-col gap-1">
                    <label for="ssd-pw2">Your password, again</label>
                    <input id="ssd-pw2" bind:this={pwEl} class={field} type="password" autocomplete="current-password" placeholder="Password" bind:value={password} required />
                  </div>
                  <p class="text-muted-foreground text-xs">Your password unlocks the QR code for your app. This window keeps none of it.</p>
                {/if}
                {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}
                <div class="flex justify-end gap-2">
                  <button type="button" class={ghost} onclick={close}>Cancel</button>
                  <button type="submit" class={primary} disabled={busy && !serverBusy} aria-disabled={busy && serverBusy ? 'true' : undefined} aria-describedby={serverBusy ? 'ssd-busy' : undefined}>Show the QR code</button>
                </div>
              </form>
            {:else}
              <form onsubmit={createPasskey} class="flex flex-col gap-3">
                <div class="flex flex-col gap-1">
                  <label for="ssd-pk">Name this passkey</label>
                  <input id="ssd-pk" class={field} type="text" bind:value={passkeyName} />
                  <p class="text-muted-foreground text-xs">So you can tell your passkeys apart in Settings.</p>
                </div>
                <p class="text-muted-foreground text-xs">Your device asks for Face ID, your fingerprint or its PIN next. Using a security key instead? It needs a PIN of its own; if it has none, your browser helps you set one.</p>
                <p class="text-muted-foreground text-xs">A passkey comes with no backup codes; add an authenticator app in Settings to get them.</p>
                {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}
                <div class="flex justify-end gap-2">
                  <button type="button" class={ghost} onclick={close}>Cancel</button>
                  <button type="submit" class={primary} disabled={busy}>{error ? 'Try again' : 'Create passkey'}</button>
                </div>
              </form>
            {/if}
          {:else if step === 'wait'}
            <WaitDisc>Follow your browser's prompt to create the passkey.</WaitDisc>
            <div class="flex justify-end"><button type="button" class={ghost} onclick={close}>Cancel</button></div>
          {:else if step === 'scan'}
            <form onsubmit={turnOn} class="flex flex-col gap-3">
              <div class="flex items-start gap-4">
                {#if qr}
                  <svg role="img" aria-label="QR code for your authenticator app" viewBox="-2 -2 {qr.size + 4} {qr.size + 4}" class="size-40 shrink-0 rounded-md bg-white text-black" shape-rendering="crispEdges">
                    <path d={qr.d} fill="currentColor" />
                  </svg>
                {/if}
                <div>
                  Scan this with your authenticator app, or enter the key by hand:
                  <div class="text-foreground mt-1.5 font-mono" data-testid="totp-key">{key}</div>
                  <button type="button" class="{ghost} mt-1 -ml-3 inline-flex items-center gap-1.5" onclick={copyKey}><Icon name="copy" class="size-4" />Copy key</button>
                </div>
              </div>
              <div class="flex flex-col gap-1">
                <label for="ssd-totp">Enter the 6-digit code it shows</label>
                <input id="ssd-totp" class="{field} font-mono text-xl tracking-[0.4em] text-center" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" bind:value={code} aria-invalid={error ? 'true' : undefined} required />
                {#if error}<p role="alert" class="text-destructive text-xs">{error}</p>{/if}
              </div>
              <p class="text-muted-foreground text-xs">Next you get ten backup codes to keep somewhere safe.</p>
              <div class="flex justify-end gap-2">
                <button type="button" class={ghost} onclick={close}>Cancel</button>
                <!-- On Add authenticator app it is already on: the button says what it adds. -->
                <button type="submit" class={primary} disabled={busy}>{mode === 'addapp' ? 'Add the app' : 'Turn on multi-factor authentication'}</button>
              </div>
            </form>
          {:else if step === 'codes'}
            <p>Each code signs you in once when your phone isn't at hand. This is the only time they are shown.</p>
            <ol aria-label="Ten backup codes" class="bg-background grid grid-cols-2 gap-1 rounded-md p-3 font-mono">
              {#each codes as c (c)}<li data-testid="backup-code">{c}</li>{/each}
            </ol>
            <div class="flex gap-2">
              <button type="button" class={outline} onclick={copyAll}>Copy all</button>
              <button type="button" class={outline} onclick={download}>Download (.txt)</button>
            </div>
            <label class="flex items-start gap-2" for="ssd-saved">
              <input id="ssd-saved" type="checkbox" bind:checked={saved} />
              <span>I have saved these codes somewhere safe, away from this device.</span>
            </label>
            <div class="flex justify-end">
              <button type="button" class={primary} disabled={!saved} aria-disabled={!saved} onclick={() => (mode === 'newcodes' ? close() : (step = 'done'))}>Finish</button>
            </div>
          {:else if step === 'done'}
            {#if mode === 'addapp'}
              <WaitDisc icon="shield-check">Your authenticator app is added. It works for sign-in a day after you added it. We’ve emailed you about it.</WaitDisc>
            {:else if method === 'passkey'}
              <WaitDisc icon="shield-check">Your passkey is set up. Next time, choose <strong class="text-foreground">Sign in with a passkey</strong> and use Face ID, your fingerprint or your device PIN. No password needed.</WaitDisc>
              <p class="text-muted-foreground text-center text-xs">A passkey has no backup codes. To get them, add an authenticator app in Settings.</p>
            {:else}
              <WaitDisc icon="shield-check">Multi-factor authentication is on. From now on, every new sign-in asks for a code from your app.</WaitDisc>
            {/if}
            <div class="flex justify-end"><button type="button" class={primary} onclick={finish}>Done</button></div>
          {/if}
        </div>
      {/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
