<script lang="ts">
  // New connection (DESIGN 5.19): choose a provider (read from the server, never typed here), Confirm it's you when the link is refused for a stale
  // check, ask the provider for its accounts, then map each one to a custodial account or Not tracked. The connection exists from the moment the
  // link answers; Skip for now leaves every account untracked.
  import ConfirmItsYou from '../second-step/ConfirmItsYou.svelte';
  import SecondStepSetup from '../second-step/SecondStepSetup.svelte';
  import Icon from '../shell/Icon.svelte';
  import { linkConnection, needsStepUp, type Linked } from './api';
  import { saveChoices, skipAll } from './map-requests';
  import { CONNECT_ERRORS, CONNECT_LEAD, SAVE_FAILED, CONNECT_MFA, defaultTarget, groupLabel, groupOrder, linkErrorOf, markOf, MAP_HELP_LEAD, MAP_HELP_TAIL, noCustodialTitle, NO_CUSTODIAL_LINK, NO_CUSTODIAL_MAP_1, NO_CUSTODIAL_MAP_2_LEAD, NO_CUSTODIAL_MAP_2_TAIL, stepUpAction, type ConnectError } from './copy';
  import Frame from './Frame.svelte';
  import MapRows from './MapRows.svelte';
  import type { Provider, Target } from './types';

  type SecondStep = { on: boolean; hasPassword: boolean; hasApp: boolean; hasPasskey: boolean; resume: unknown };
  let {
    entity,
    entityName,
    providers,
    targets,
    secondStep,
    returnFocus,
    onchanged,
    ondone,
    onunlink,
    onclose,
  }: {
    entity: string;
    entityName: string;
    providers: Provider[];
    targets: Target[];
    secondStep: SecondStep | null;
    returnFocus: () => HTMLElement | null;
    /** The list is read again: the connection now exists. */
    onchanged: () => void;
    /** The connection is done: the status line's words. */
    ondone: (line: string) => void;
    /** From the none-found state: unlink what was just made. */
    onunlink: (connectionId: string) => void;
    onclose: () => void;
  } = $props();

  type Step = 'provider' | 'discovering' | 'map' | 'none' | 'check' | 'setup';
  let step = $state<Step>('provider');
  let picked = $state<string | null>(null);
  let query = $state('');
  let error = $state<ConnectError | null>(null);
  let linked = $state<Linked | null>(null);
  let choice = $state<Record<string, string>>({});
  let saving = $state(false);
  let saveError = $state(false);
  let feedStarts = $state<Record<string, string>>({});
  let tried = $state(false);

  const provider = $derived(providers.find((p) => p.id === picked) ?? null);
  const showSearch = $derived(providers.length > 6);
  const shown = $derived(
    providers.filter((p) => {
      const q = query.trim().toLowerCase();
      return !q || p.name.toLowerCase().includes(q) || (p.description ?? '').toLowerCase().includes(q);
    }),
  );
  const groups = $derived.by(() => {
    const by = new Map<string, Provider[]>();
    for (const p of shown) by.set(p.group ?? '', [...(by.get(p.group ?? '') ?? []), p]);
    return [...by.entries()].sort((a, b) => groupOrder(a[0]) - groupOrder(b[0]));
  });
  const trackedCount = $derived(Object.values(choice).filter((v) => v !== '').length);

  async function go(checked: boolean) {
    if (!provider || step === 'discovering') return;
    step = 'discovering';
    error = null;
    const r = await linkConnection(entity, provider.id);
    if (needsStepUp(r) && !checked) {
      step = secondStep && !secondStep.on ? 'setup' : 'check';
      return;
    }
    if (r.status !== 201 || !r.body) {
      step = 'provider';
      error = linkErrorOf(r.status);
      return;
    }
    linked = r.body;
    onchanged();
    choice = Object.fromEntries(r.body.accounts.map((a) => [a.id, defaultTarget(a.numberMask, targets) ?? '']));
    step = r.body.accounts.length === 0 ? 'none' : 'map';
  }

  async function save() {
    if (saving || !linked) return;
    tried = true;
    saving = true;
    saveError = false;
    // Every account is sent: Not tracked is a decision too, and the link's own default is tracked and unmapped (ruling §6).
    const failed = !(await saveChoices(entity, linked.accounts.map((a) => a.id), choice, undefined, feedStarts));
    saving = false;
    onchanged();
    if (failed) {
      saveError = true;
      return;
    }
    finish(trackedCount);
  }
  const finish = (n: number) => {
    ondone(`${provider?.name ?? 'The connection'} connected: ${n} ${n === 1 ? 'account' : 'accounts'} tracked.`);
    onclose();
  };
  // Skip for now saves every account as Not tracked (DESIGN `#unmapped`): nothing imports until the user chooses a custodial account.
  async function skip() {
    if (saving || !linked) return;
    saving = true;
    saveError = false;
    const failed = !(await skipAll(entity, linked.accounts.map((a) => a.id)));
    saving = false;
    onchanged();
    if (failed) {
      saveError = true;
      return;
    }
    finish(0);
  }
  // Closed without Save or Skip: the link's defaults stay (tracked, no custodial account yet), and the list shows that.
  function closeUnsaved() {
    onchanged();
    onclose();
  }
  const first = (node: HTMLElement) => node.focus();
  const btnText = 'hover:bg-accent text-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none';
  const btnMain = 'bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:opacity-50';
  const field = 'border-input bg-card text-foreground focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none';
</script>

{#if step === 'check' && secondStep && provider}
  <ConfirmItsYou
    action={stepUpAction(provider.name, entityName)}
    hasPassword={secondStep.hasPassword}
    hasApp={secondStep.hasApp}
    hasPasskey={secondStep.hasPasskey}
    returnFocus={returnFocus}
    returnTo={{ key: 'connect', entity }}
    comeBack="You come back to Connections to start again"
    onconfirmed={() => void go(true)}
    onclose={() => {
      step = 'provider';
    }}
  />
{:else if step === 'setup' && secondStep}
  <SecondStepSetup
    resume={secondStep.resume as never}
    hasPassword={secondStep.hasPassword}
    onfinish={() => void go(true)}
    onclose={() => {
      step = 'provider';
    }}
  />
{:else if step === 'provider' || step === 'discovering' || ((step === 'map' || step === 'none') && linked)}
  <!-- One dialog for the four steps, so its escape layer and focus trap are never swapped between steps. -->
  <Frame
    title={step === 'provider' ? 'New connection' : 'Choose where each account goes'}
    step={step === 'provider' ? 'Step 1 of 2' : 'Step 2 of 2'}
    wide={step === 'map'}
    busy={step === 'discovering' || (step === 'map' && saving)}
    {returnFocus}
    onclose={step === 'map' ? closeUnsaved : onclose}
  >
    {#if step === 'provider'}
      <p class="text-muted-foreground mb-3 text-[13px]">{CONNECT_LEAD(entityName)}</p>
      {#if error}
        <div role="alert" tabindex="-1" use:first class="border-border mb-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px] outline-none">
          <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
          <div>
            <p class="m-0 font-semibold">{CONNECT_ERRORS[error].title(provider?.name ?? '')}</p>
            <p class="text-muted-foreground m-0">{CONNECT_ERRORS[error].body}</p>
          </div>
        </div>
      {/if}
      {#if showSearch}
        <input type="search" bind:value={query} aria-label="Search providers" placeholder="Search providers" class="{field} mb-3" />
      {/if}
      <div role="radiogroup" aria-label="Provider" class="flex max-h-[min(360px,50svh)] flex-col gap-3 overflow-y-auto">
        {#each groups as [group, list] (group)}
          <div class="flex flex-col gap-2">
            {#if group}<span class="text-muted-foreground font-mono text-[11px] font-medium tracking-[0.06em] uppercase">{groupLabel(group)}</span>{/if}
            {#each list as p (p.id)}
              <button
                type="button"
                role="radio"
                aria-checked={picked === p.id}
                onclick={() => (picked = p.id)}
                class="focus-visible:ring-ring flex items-start gap-3 rounded-md border px-3.5 py-2.5 text-left focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none {picked === p.id ? 'border-ring ring-ring ring-1' : 'border-border'}"
              >
                <span class="bg-secondary text-secondary-foreground inline-flex size-8 flex-none items-center justify-center rounded-md"><Icon name={markOf(p.group)} class="size-4" /></span>
                <span class="flex min-w-0 flex-col gap-0.5">
                  <span class="text-[15px] font-semibold">{p.name}</span>
                  {#if p.description}<span class="text-muted-foreground text-[13px]">{p.description}</span>{/if}
                </span>
              </button>
            {/each}
          </div>
        {/each}
      </div>
      <p class="text-muted-foreground mt-3 text-[13px]">{CONNECT_MFA}</p>
    {:else if step === 'discovering'}
      <div role="status" class="flex flex-col gap-1 py-2">
        <p class="m-0 font-semibold">{provider?.name} chosen</p>
        <p class="m-0 font-semibold"><Icon name="rotate-cw" class="mr-1 inline size-3.5 align-[-2px]" />Asking {provider?.name} which accounts it shares…</p>
        <p class="text-muted-foreground m-0 text-[13px]">Usually a few seconds.</p>
      </div>
    {:else if step === 'map' && linked}
      <p class="text-muted-foreground mb-3 text-[13px]">Connected to {provider?.name}. It shared {linked.accounts.length} {linked.accounts.length === 1 ? 'account' : 'accounts'}.</p>
      {#if targets.length === 0}
        <div role="note" class="border-border mb-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]">
          <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
          <div>
            <p class="m-0 font-semibold">{noCustodialTitle(entityName)}</p>
            <p class="text-muted-foreground m-0">{NO_CUSTODIAL_MAP_1}</p>
            <p class="text-muted-foreground m-0 mt-2">{NO_CUSTODIAL_MAP_2_LEAD}<a href="/custodial-accounts" class="text-foreground underline underline-offset-2">{NO_CUSTODIAL_LINK}</a>{NO_CUSTODIAL_MAP_2_TAIL}</p>
          </div>
        </div>
      {/if}
      <MapRows provider={provider?.name ?? ''} entity={entityName} accounts={linked.accounts} {targets} bind:choice bind:feedStarts {tried} disabled={saving} />
      {#if targets.length > 0}
        <p class="text-muted-foreground mt-3 text-[13px]">{MAP_HELP_LEAD}<strong class="text-foreground font-semibold">Not tracked</strong>{MAP_HELP_TAIL}</p>
      {/if}
      {#if saveError}
        <div role="alert" class="border-border mt-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]">
          <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
          <div><p class="m-0 font-semibold">{SAVE_FAILED.connect.title}</p><p class="text-muted-foreground m-0">{SAVE_FAILED.connect.body}</p></div>
        </div>
      {/if}
    {:else if step === 'none' && linked}
      <p class="text-muted-foreground mb-3 text-[13px]">Connected to {provider?.name}.</p>
      <div role="note" class="border-border flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]">
        <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
        <div>
          <p class="m-0 font-semibold">{provider?.name} shared no accounts</p>
          <p class="text-muted-foreground m-0">The connection was made, but {provider?.name} sent back no accounts, so there is nothing to import. With a real bank this usually means no account was ticked on the bank’s own page.</p>
          <p class="text-muted-foreground m-0 mt-2">Unlink it and connect again, choosing at least one account.</p>
        </div>
      </div>
    {/if}
    {#snippet footer()}
      {#if step === 'provider'}
        <button type="button" class={btnText} onclick={onclose}>Cancel</button>
        <button type="button" aria-disabled={picked ? undefined : 'true'} class={btnMain} onclick={() => picked && void go(false)}>Continue</button>
      {:else if step === 'discovering'}
        <button type="button" aria-disabled="true" class="{btnText} opacity-50">Skip for now</button>
        <button type="button" aria-disabled="true" class="{btnMain} opacity-50">Save</button>
      {:else if step === 'map'}
        <span class="text-muted-foreground mr-auto text-[13px]">{trackedCount} of {linked?.accounts.length} tracked</span>
        {#if targets.length === 0}
          <button type="button" class={btnMain} aria-disabled={saving ? 'true' : undefined} onclick={() => void skip()}>Done</button>
        {:else}
          <button type="button" class={btnText} aria-disabled={saving ? 'true' : undefined} onclick={() => void skip()}>Skip for now</button>
          <button type="button" class={btnMain} aria-disabled={saving ? 'true' : undefined} onclick={save}>Save</button>
        {/if}
      {:else if step === 'none'}
        <button type="button" class={btnText} onclick={onclose}>Close</button>
        <button
          type="button"
          class="{btnText} text-destructive"
          onclick={() => {
            const id = linked?.connectionId;
            onclose();
            if (id) onunlink(id);
          }}><Icon name="unlink" class="mr-1 inline size-4 align-[-3px]" />Unlink {provider?.name}</button
        >
      {/if}
    {/snippet}
  </Frame>
{/if}
