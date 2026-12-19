<script lang="ts">
  // New connection (DESIGN 5.19): choose a provider (read from the server, never typed here), Confirm it's you when the link is refused for a stale
  // check, ask the provider for its accounts, then map each one to a custodial account or Not tracked. The connection exists from the moment the
  // link answers; Skip for now leaves every account untracked.
  import ConfirmItsYou from '../second-step/ConfirmItsYou.svelte';
  import SecondStepSetup from '../second-step/SecondStepSetup.svelte';
  import Icon from '../shell/Icon.svelte';
  import { linkConnection, needsStepUp, type Linked } from './api';
  import { warnFields } from '../custodial/create';
  import { saveCards, skipAll, type CardPlan } from './map-requests';
  import { CONNECT_ERRORS, CONNECT_LEAD, SAVE_FAILED, CONNECT_MFA, groupLabel, groupOrder, linkErrorOf, markOf, maskOf, stepUpAction, type ConnectError } from './copy';
  import { allSavedBox, allSavedCount, blockOf, connectedToast, footerCount, initCards, MAP_MFA, needOf, NO_CUSTODIAL_NOTE, partialBox, saveCheckAction, saveNote, sentStart, type CardState, type Refusal } from './map-cards';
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

  type Step = 'provider' | 'discovering' | 'map' | 'none' | 'check' | 'setup' | 'save-check' | 'save-setup';
  let step = $state<Step>('provider');
  let picked = $state<string | null>(null);
  let query = $state('');
  let error = $state<ConnectError | null>(null);
  let linked = $state<Linked | null>(null);
  let cards = $state<Record<string, CardState>>({});
  let saving = $state(false);
  let saveError = $state(false);
  let tried = $state(false);
  /** After a Save: each card saved, or refused with its reason (DESIGN 5.19 A refused row). */
  let saved = $state<Record<string, { name: string; mask: string | null; added: boolean; feedStart: string | null; already?: boolean }>>({});
  let refusals = $state<Record<string, Refusal>>({});
  let refusedDays = $state<Record<string, string>>({});
  let checkAction = $state('');
  let warnedAt = 0;
  let addedTotal = 0;
  const today = new Date().toISOString().slice(0, 10);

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
  const historyDays = $derived(linked?.historyDays ?? null);
  const trackedCount = $derived(Object.values(cards).filter((c) => c.choice !== '').length);
  const pending = $derived(linked ? linked.accounts.filter((a) => !saved[a.id]) : []);
  const needs = $derived(pending.filter((a) => cards[a.id]).map((a) => needOf(a.id, cards[a.id]!, targets, false, a.name)));
  const adds = $derived(needs.filter((n) => n.adds).length);
  const feeds = $derived(needs.filter((n) => n.opens).length);
  const hint = $derived(tried ? blockOf(needs, cards, { historyDays, today, refusedDays }) : '');
  // POLY-221 C1: every row saved and one or more already saved by an earlier, lost answer: the window stays open on the calm box, Close only.
  const alreadyCount = $derived(Object.values(saved).filter((v) => v.already).length);
  const allSaved = $derived(!!linked && pending.length === 0 && alreadyCount > 0);
  const partial = $derived((Object.keys(saved).length > 0 || Object.keys(refusals).length > 0) && pending.length > 0);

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
    cards = initCards(r.body.accounts, targets, r.body.historyDays, today, provider.name);
    step = r.body.accounts.length === 0 ? 'none' : 'map';
  }

  // Save writes card by card, each card's create first and then its link; one Confirm it's you covers the whole save, and a card added before
  // the check is linked after it, never added again (DESIGN 5.19).
  async function save(checked = false, e?: MouseEvent) {
    if (saving || !linked || (e && e.detail >= 2 && Date.now() - warnedAt < 600)) return;
    tried = true;
    if (blockOf(needs, cards, { historyDays, today, refusedDays })) return;
    // R-41 (warn): a created account's name or institution holding a long run of digits is shown once; Save again sends it.
    const warn = needs.filter((n) => n.adds && warnFields(cards[n.id]!.create).length > 0 && !cards[n.id]!.warned?.length);
    if (warn.length) {
      for (const n of warn) Object.assign(cards[n.id]!, { warned: warnFields(cards[n.id]!.create), open: true });
      warnedAt = Date.now();
      return;
    }
    if (Date.now() - warnedAt < 600) return;
    if (!checked) checkAction = saveCheckAction(adds, feeds);
    const plans: CardPlan[] = needs.map((n) => {
      const c = cards[n.id]!;
      return { id: n.id, choice: c.choice, create: c.create, ...(c.createdId ? { createdId: c.createdId } : {}), ...(n.opens ? { feedStart: sentStart(c, historyDays, today) } : {}), name: n.name };
    });
    saving = true;
    saveError = false;
    for (const n of needs) delete refusals[n.id];
    const run = await saveCards(entity, entityName, plans);
    saving = false;
    for (const [id, cid] of Object.entries(run.created)) {
      cards[id]!.createdId = cid;
      addedTotal += 1;
    }
    for (const [id, o] of Object.entries(run.outcomes)) {
      const c = cards[id]!;
      if (o.status === 'saved') {
        const t = targets.find((x) => x.id === c.choice);
        const already = 'already' in o && o.already === true;
        saved[id] = o.custodialId === null ? { name: '', mask: null, added: false, feedStart: null } : { name: t?.name ?? c.create.name.trim(), mask: t ? t.mask : c.create.numberLast4 ? maskOf(c.create.numberLast4) : null, added: o.added, feedStart: o.feedStart, ...(already ? { already } : {}) };
      } else {
        refusals[id] = o.refusal;
        if (o.refusal.kind === 'hand_entry_after') refusedDays[id] = o.refusal.date;
      }
    }
    onchanged();
    if (run.stepUp) {
      if (checked || !secondStep) saveError = true;
      else step = !secondStep.on ? 'save-setup' : 'save-check';
      return;
    }
    if (pending.length === 0 && alreadyCount === 0) {
      ondone(connectedToast(provider?.name ?? 'The connection', trackedCount, addedTotal));
      onclose();
    }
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
{:else if step === 'save-check' && secondStep}
  <ConfirmItsYou
    action={checkAction}
    confirmLabel="Save"
    hasPassword={secondStep.hasPassword}
    hasApp={secondStep.hasApp}
    hasPasskey={secondStep.hasPasskey}
    {returnFocus}
    returnTo={{ key: 'connect', entity }}
    comeBack="You come back to Connections; finish with Change accounts… on its card"
    onconfirmed={() => {
      step = 'map';
      void save(true);
    }}
    onclose={() => (step = 'map')}
  />
{:else if step === 'save-setup' && secondStep}
  <SecondStepSetup
    resume={secondStep.resume as never}
    hasPassword={secondStep.hasPassword}
    onfinish={() => {
      step = 'map';
      void save(true);
    }}
    onclose={() => (step = 'map')}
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
      {#if allSaved}
        {@const box = allSavedBox(Object.keys(saved).length, alreadyCount)}
        <div role="status" tabindex="-1" use:first class="mb-4 grid grid-cols-[24px_1fr] gap-x-2.5 gap-y-1 rounded-lg border px-4 py-3.5 outline-none [border-color:color-mix(in_srgb,var(--positive)_35%,var(--card))] [background:color-mix(in_srgb,var(--positive)_8%,var(--card))]" data-testid="all-saved">
          <Icon name="circle-check" class="text-positive mt-0.5 size-5" />
          <p class="m-0 text-[15px] font-semibold">{box.title}</p>
          <p class="col-start-2 m-0">{box.body}</p>
        </div>
      {:else if partial}
        {@const done = Object.values(saved).filter((v) => v.name).length}
        {@const box = partialBox(done, done + pending.length)}
        <div role="alert" tabindex="-1" use:first class="mb-4 grid grid-cols-[24px_1fr] gap-x-2.5 gap-y-1 rounded-lg border px-4 py-3.5 outline-none [border-color:color-mix(in_srgb,var(--destructive)_40%,var(--card))] [background:color-mix(in_srgb,var(--destructive)_6%,var(--card))]">
          <Icon name="circle-x" class="text-destructive mt-0.5 size-5" />
          <p class="m-0 text-[15px] font-semibold">{box.title}</p>
          <p class="col-start-2 m-0">{box.body}</p>
        </div>
      {:else if targets.length === 0}
        <div role="note" class="border-border mb-4 flex items-start gap-2.5 rounded-lg border px-4 py-3.5">
          <Icon name="info" class="mt-0.5 size-5 flex-none" />
          <p class="m-0"><strong class="font-semibold">{NO_CUSTODIAL_NOTE.title(entityName)}.</strong> {NO_CUSTODIAL_NOTE.body}</p>
        </div>
      {/if}
      <MapRows provider={provider?.name ?? ''} entity={entityName} accounts={linked.accounts} {targets} bind:cards {historyDays} {today} {refusals} {refusedDays} {saved} arriving={Object.fromEntries(Object.entries(saved).flatMap(([id, v]) => (v.feedStart ? [[id, v.feedStart]] : [])))} {tried} disabled={saving} />
      {#if !partial && !allSaved}
        {@const note = saveNote(adds, feeds)}
        <p class="text-muted-foreground mt-1 mb-0 flex items-start gap-1.5 text-[13px]"><Icon name="info" class="mt-0.5 size-3.5 flex-none" /><span><strong class="text-foreground font-semibold">{note.strong}</strong>{note.rest}</span></p>
      {/if}
      {#if feeds > 0}<p class="text-muted-foreground mt-1.5 mb-0 flex items-center gap-1.5 text-[13px]"><Icon name="shield" class="size-3.5 flex-none" />{MAP_MFA}</p>{/if}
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
      {:else if step === 'map' && allSaved}
        <span class="text-muted-foreground mr-auto text-[13px]">{allSavedCount(trackedCount, linked?.accounts.length ?? 0)}</span>
        <button type="button" class="{btnMain} max-[760px]:flex-1" onclick={() => { ondone(connectedToast(provider?.name ?? 'The connection', trackedCount, addedTotal)); onchanged(); onclose(); }}>Close</button>
      {:else if step === 'map'}
        <span class="text-muted-foreground mr-auto text-[13px]">{footerCount(trackedCount, linked?.accounts.length ?? 0, adds, partial ? pending.length : null)}</span>
        {#if hint}<span class="text-muted-foreground min-w-0 flex-[1_1_16rem] text-[13px]" id="map-hint">{hint}</span>{/if}
        <span class="ml-auto flex flex-none justify-end gap-2">
        {#if partial}
          <button type="button" class={btnText} aria-disabled={saving ? 'true' : undefined} onclick={() => !saving && closeUnsaved()}>Close</button>
        {:else}
          <button type="button" class={btnText} aria-disabled={saving ? 'true' : undefined} onclick={() => void skip()}>Skip for now</button>
        {/if}
        <button type="button" class={btnMain} aria-disabled={saving || hint ? 'true' : undefined} aria-describedby={hint ? 'map-hint' : undefined} onclick={(e) => void save(false, e)}>Save</button>
        </span>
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
