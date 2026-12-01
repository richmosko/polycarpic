<script lang="ts">
  // Settings, Sign-in and multi-factor authentication: the provider rows, link and unlink, and the notes a link attempt returns with (DESIGN 5.15). Every call is a
  // browser fetch to the sign-in service; it decides, and mails the account about each link and unlink.
  import { Dialog } from 'bits-ui';
  import { onMount, tick } from 'svelte';
  import { page } from '$app/state';
  import { forgetReturn, rememberReturn } from './reauth-return';
  import { api } from '../second-step/auth-api';
  import Icon from '../shell/Icon.svelte';
  import ProviderMark from './ProviderMark.svelte';
  import { TOO_MANY } from './messages';
  import { PROVIDER_NAME, type LinkNotice, type Provider } from './notice';
  import { hasPassword, linkedLine, onlyWayInHelp, providerRows, type LinkedAccount } from './provider-rows';

  let {
    providers,
    email,
    notice,
    hasSecondStep,
    stepUp,
    returnKey = 'second-step',
  }: {
    /** The page "Sign in again" comes back to (POLY-174). Only the page: the person presses Link or Unlink again. */
    returnKey?: 'second-step';
    providers: readonly Provider[];
    /** The account's own address; a provider's address is never shown. */
    email: string;
    notice: LinkNotice | null;
    /** Without one there is nothing to confirm with: the sign-in service asks for a recent sign-in instead, and the page just asks it. */
    hasSecondStep: boolean;
    /** Runs `run` after Confirm it's you, or at once while the last confirmation is fresh. `stale` asks again although the page thought it fresh. */
    stepUp: (action: string, run: () => void, stale?: boolean) => void;
  } = $props();

  let accounts = $state<LinkedAccount[] | null>(null);
  let loadFailed = $state(false);
  // svelte-ignore state_referenced_locally
  let returned = $state(notice);
  let unlinking = $state<{ provider: Provider; id: string } | null>(null);
  let unlinked = $state<Provider | null>(null);
  let rowError = $state<{ provider: Provider; text: string } | null>(null);
  let busy = $state(false);
  let signInAgain = $state(false);
  let noteEl = $state<HTMLElement | null>(null);

  const rows = $derived(accounts ? providerRows(providers, accounts) : []);

  async function load() {
    const r = await api<LinkedAccount[]>('GET', '/list-accounts');
    loadFailed = !r.ok || !Array.isArray(r.body);
    accounts = loadFailed ? null : (r.body as unknown as LinkedAccount[]);
  }
  onMount(() => {
    void load();
    void noteEl?.focus();
  });

  const confirmThen = (action: string, run: () => void, stale = false) => (hasSecondStep ? stepUp(action, run, stale) : run());

  // A provider sign-in is refused in a browser that holds a session, so this one ends first (seceng W1). If it doesn't end, the page stays.
  let signInAgainFailed = $state('');
  async function signOutAndSignIn() {
    if (busy) return;
    busy = true;
    signInAgainFailed = '';
    const userId = page.data.session?.user.id;
    if (userId) rememberReturn({ key: returnKey }, userId);
    const r = await api('POST', '/sign-out', {});
    if (r.ok) return location.assign('/sign-in');
    forgetReturn();
    busy = false;
    signInAgainFailed = failure(r.status);
  }

  const failure = (status: number) => (status === 429 ? TOO_MANY : 'That did not work. Try again in a minute.');

  async function link(provider: Provider, again = false) {
    if (busy) return;
    busy = true;
    rowError = null;
    returned = null;
    unlinked = null;
    const r = await api<{ url?: unknown }>('POST', '/link-social', { provider });
    if (r.ok && typeof r.body.url === 'string') return location.assign(r.body.url);
    busy = false;
    const stale = r.status === 403 && r.body.code === 'step_up_required';
    if (stale && !hasSecondStep) signInAgain = true;
    else if (stale && !again) confirmThen(`Linking ${PROVIDER_NAME[provider]}`, () => void link(provider, true), true);
    else rowError = { provider, text: failure(r.status) };
  }

  async function unlink() {
    const target = unlinking;
    if (!target || busy) return;
    busy = true;
    rowError = null;
    returned = null;
    const r = await api('POST', '/unlink-account', { accountId: target.id });
    busy = false;
    unlinking = null;
    if (r.ok) {
      unlinked = target.provider;
      await load();
      await tick();
      noteEl?.focus();
    } else if (r.status === 403 && r.body.code === 'step_up_required') {
      if (!hasSecondStep) signInAgain = true;
      else stepUp(`Unlinking ${PROVIDER_NAME[target.provider]}`, () => (unlinking = target), true);
    } else if (r.status === 400 && r.body.code === 'FAILED_TO_UNLINK_LAST_ACCOUNT') {
      rowError = { provider: target.provider, text: 'This is your only way to sign in, so it stays linked.' };
    } else rowError = { provider: target.provider, text: failure(r.status) };
  }

  const row = 'border-border flex items-center justify-between gap-4 border-t py-3';
  const btn = 'border-border bg-card hover:bg-accent focus-visible:ring-ring rounded-md border px-3 py-1.5 text-sm focus-visible:ring-2 focus-visible:outline-none aria-disabled:cursor-not-allowed aria-disabled:opacity-50';
  const ghost = 'text-foreground hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-sm focus-visible:ring-2 focus-visible:outline-none aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent';
  const note = 'wrap-anywhere my-2 flex items-start gap-2 rounded-md border p-3 text-sm focus:outline-none';
  const done = `${note} border-border bg-muted text-muted-foreground`;
  const caution = `${note} text-warning-foreground dark:text-warning border-transparent bg-[color-mix(in_srgb,var(--warning)_14%,var(--card))]`;
</script>

{#if returned === 'ok'}
  <div class={done} role="status" tabindex="-1" bind:this={noteEl}><Icon name="check" class="mt-0.5 size-4 shrink-0" /><span><strong class="text-foreground">Sign-in linked.</strong> It shows as Linked below. We sent a note about it to {email}.</span></div>
{:else if returned}
  <div class={caution} role="alert" tabindex="-1" bind:this={noteEl}>
    <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
    {#if returned === 'refused'}
      <span><strong>Nothing was linked.</strong> Linking needs a Google or GitHub account whose confirmed email is {email} and that isn’t linked to another account here. If that’s the account you used, try again.</span>
    {:else if returned === 'timeout'}
      <span><strong>The provider took too long to answer.</strong> Nothing was linked. Try again in a minute.</span>
    {:else}
      <span><strong>That sign-in didn’t finish.</strong> Nothing was linked. Try linking again.</span>
    {/if}
  </div>
{/if}
{#if unlinked}
  <div class={done} role="status" tabindex="-1" bind:this={noteEl}><Icon name="check" class="mt-0.5 size-4 shrink-0" /><span><strong class="text-foreground">{PROVIDER_NAME[unlinked]} is unlinked.</strong> We sent a note about it to {email}.</span></div>
{/if}

{#if providers.length > 0}
  {#if signInAgain}
    <div class={done} role="status"><Icon name="info" class="mt-0.5 size-4 shrink-0" /><span>Linking or unlinking needs a recent sign-in. Sign in again, then come back to Settings to finish. <button type="button" class="text-primary focus-visible:ring-ring rounded font-medium underline focus-visible:ring-2 focus-visible:outline-none" onclick={signOutAndSignIn}>Sign in again</button></span></div>
    {#if signInAgainFailed}<p role="alert" class="text-destructive pb-3 text-xs">{signInAgainFailed}</p>{/if}
  {/if}
  {#if loadFailed}
    <p role="alert" class="text-destructive border-border border-t py-3 text-sm">Your sign-in providers could not be loaded. Reload the page.</p>
  {/if}
  {#each rows as r (r.provider)}
    {@const providerName = PROVIDER_NAME[r.provider]}
    <div class="{row} flex-wrap">
      <div class="min-w-48 flex-1 wrap-anywhere">
        <div class="flex items-center gap-1.5 text-sm"><span class="inline-flex size-3.5"><ProviderMark provider={r.provider} /></span>{providerName}</div>
        <div class="text-muted-foreground text-xs" id="provider-help-{r.provider}">
          {#if r.onlyWayIn}
            {onlyWayInHelp(r.provider, providers)}
          {:else if r.account}
            {linkedLine(r.account.createdAt)}You can sign in with {providerName}{accounts && hasPassword(accounts) ? ' instead of your password' : ''}; multi-factor authentication is still asked for.
          {:else}
            Not linked. Linking needs a {providerName} account whose confirmed email is {email}.
          {/if}
        </div>
        {#if rowError?.provider === r.provider}<p role="alert" class="text-destructive mt-1 text-xs">{rowError.text}</p>{/if}
      </div>
      <div class="flex shrink-0 items-center gap-2">
        {#if r.account}
          {@const id = r.account.id}
          <span class="text-positive inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--positive)_35%,var(--card))] bg-[color-mix(in_srgb,var(--positive)_12%,var(--card))] px-2 py-0.5 text-xs"><Icon name="check" class="size-3" />Linked</span>
          <button
            type="button"
            class={ghost}
            aria-label="Unlink {providerName}"
            aria-disabled={r.onlyWayIn ? 'true' : undefined}
            aria-describedby={r.onlyWayIn ? `provider-help-${r.provider}` : undefined}
            onclick={() => !r.onlyWayIn && confirmThen(`Unlinking ${providerName}`, () => (unlinking = { provider: r.provider, id }))}>Unlink</button>
        {:else}
          <span class="border-border rounded-full border px-2 py-0.5 text-xs">Not linked</span>
          <button type="button" class={btn} onclick={() => confirmThen(`Linking ${providerName}`, () => void link(r.provider))}>Link {providerName}</button>
        {/if}
      </div>
    </div>
  {/each}
  {#if accounts && !hasPassword(accounts)}
    {@const first = rows.find((r) => r.account)}
    <div class={row}>
      <div>
        <div class="text-sm font-medium">Password</div>
        <div class="text-muted-foreground text-xs">{first ? `None. You sign in with ${PROVIDER_NAME[first.provider]}.` : 'None.'}</div>
      </div>
    </div>
  {/if}
{/if}

{#if unlinking}
  {@const providerName = PROVIDER_NAME[unlinking.provider]}
  <Dialog.Root open={true} onOpenChange={(o) => !o && (unlinking = null)}>
    <Dialog.Portal to={document.body}>
      <Dialog.Overlay class="fixed inset-0 z-40 bg-black/50" />
      <Dialog.Content class="bg-card text-card-foreground border-border fixed top-1/2 left-1/2 z-50 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border p-6 shadow-lg">
        <Dialog.Title class="font-heading text-lg font-semibold">Unlink {providerName}?</Dialog.Title>
        <Dialog.Description class="text-muted-foreground mt-1 text-sm">You won’t be able to sign in with {providerName}. Your data and your other ways to sign in stay as they are. We’ll send a note about it to {email}.</Dialog.Description>
        <div class="mt-4 flex justify-end gap-2">
          <button type="button" class={ghost} onclick={() => (unlinking = null)}>Cancel</button>
          <button type="button" class="bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none aria-disabled:opacity-50" aria-disabled={busy ? 'true' : undefined} onclick={unlink}>Unlink {providerName}</button>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
{/if}
