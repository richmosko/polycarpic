<script lang="ts">
  // Change accounts… on an existing connection (DESIGN #change-accounts): the same rows as the connect dialog's second step, on what was saved.
  // The server refuses a viewer; the page does not draw the control for one (seceng N28: mapping stays open on an unlinked connection too).
  // A choice that opens a feed needs a Feed start, and opening or ending one asks for Confirm it's you (POLY-220 §2): one PATCH per account, the rest saved.
  import ConfirmItsYou from '../second-step/ConfirmItsYou.svelte';
  import SecondStepSetup from '../second-step/SecondStepSetup.svelte';
  import { mapProviderAccount, needsStepUp } from './api';
  import { CHANGE_LEAD, MAP_HELP_LEAD, MAP_HELP_TAIL, SAVE_FAILED } from './copy';
  import { FEED_FIELD, feedStartHint, feedStartHintEmpty, feedStartProblem, NO_FEED_TARGET } from './feed-start';
  import Icon from '../shell/Icon.svelte';
  import { longDate } from '../transactions/format';
  import Frame from './Frame.svelte';
  import MapRows from './MapRows.svelte';
  import type { Connection, Target } from './types';

  type SecondStep = { on: boolean; hasPassword: boolean; hasApp: boolean; hasPasskey: boolean; resume: unknown };
  let {
    c,
    entity,
    entityName,
    targets,
    secondStep = null,
    returnFocus,
    onsaved,
    onclose,
  }: { c: Connection; entity: string; entityName: string; targets: Target[]; secondStep?: SecondStep | null; returnFocus: () => HTMLElement | null; onsaved: () => void; onclose: () => void } = $props();

  // svelte-ignore state_referenced_locally
  const fixed = c;
  // svelte-ignore state_referenced_locally
  let choice = $state<Record<string, string>>(Object.fromEntries(fixed.accounts.map((a) => [a.id, a.tracked ? (a.custodialAccountId ?? '') : ''])));
  let feedStarts = $state<Record<string, string>>({});
  /** `hand_entry_after`: provider account → the day an entry by hand was posted meanwhile. */
  let refused = $state<Record<string, string>>({});
  let refusedNames = $state<{ name: string; date: string }[]>([]);
  let busy = $state(false);
  let error = $state(false);
  let tried = $state(false);
  let step = $state<'edit' | 'check' | 'setup'>('edit');
  /** What the check is for: the first change that needs it, named in Confirm it's you. */
  let asking = $state('');
  const today = new Date().toISOString().slice(0, 10);
  const tracked = $derived(Object.values(choice).filter((v) => v !== '').length);
  const target = (id: string) => targets.find((t) => t.id === id);

  const changes = $derived(fixed.accounts.filter((a) => (choice[a.id] || null) !== a.custodialAccountId || a.tracked !== ((choice[a.id] || null) !== null)));
  /** The account of a change that opens a feed (a custodial account with no open feed). */
  const opening = (id: string) => {
    const t = target(choice[id] ?? '');
    return t && !t.feed?.openStart ? t : null;
  };
  const ending = (a: (typeof fixed.accounts)[number]) => {
    const t = a.tracked && a.custodialAccountId ? target(a.custodialAccountId) : undefined;
    const others = fixed.accounts.some((o) => o.id !== a.id && o.tracked && o.custodialAccountId === a.custodialAccountId && (choice[o.id] || null) === a.custodialAccountId);
    return t?.feed?.openStart && !others && (choice[a.id] || null) !== a.custodialAccountId ? { name: t.name, start: t.feed.openStart } : null;
  };
  const badStart = $derived(changes.find((a) => { const t = opening(a.id); return t && feedStartProblem(t.name, t.feed ?? NO_FEED_TARGET, feedStarts[a.id] ?? '', today) !== null; }) ?? null);
  const startsFeed = $derived(changes.some((a) => opening(a.id)));
  const endsFeed = $derived(changes.some((a) => ending(a)));
  const hint = $derived.by(() => {
    if (!badStart) return '';
    const t = opening(badStart.id)!;
    return (feedStarts[badStart.id] ?? '') === '' ? feedStartHintEmpty(t.name) : feedStartHint(t.name);
  });
  const stepUpLine = $derived(startsFeed ? FEED_FIELD.stepUpLine : endsFeed ? FEED_FIELD.endStepUpLine : '');

  async function save(checked = false) {
    if (busy) return;
    tried = true;
    if (badStart) return;
    busy = true;
    error = false;
    refusedNames = [];
    let failed = false;
    for (const a of changes) {
      const next = choice[a.id] || null;
      const t = opening(a.id);
      const r = await mapProviderAccount(entity, a.id, next, t ? feedStarts[a.id] : undefined);
      if (r.status === 200) continue;
      if (needsStepUp(r) && !checked) {
        // Nothing is lost: the accounts before this one were saved, and the check retries from this one on.
        const e = ending(a);
        asking = t ? FEED_FIELD.stepUpAction(t.name, feedStarts[a.id]!) : e ? FEED_FIELD.endStepUpAction(e.name) : 'Saving this change';
        busy = false;
        step = secondStep && !secondStep.on ? 'setup' : 'check';
        return;
      }
      if (r.status === 409 && r.code === 'hand_entry_after' && r.body?.date && t) {
        refused[a.id] = r.body.date;
        refusedNames = [...refusedNames, { name: t.name, date: r.body.date }];
        continue;
      }
      failed = true;
    }
    busy = false;
    onsaved();
    if (failed) error = true;
    else if (refusedNames.length === 0) onclose();
  }
</script>

{#if step === 'check' && secondStep}
  <ConfirmItsYou
    action={asking}
    confirmLabel="Save"
    hasPassword={secondStep.hasPassword}
    hasApp={secondStep.hasApp}
    hasPasskey={secondStep.hasPasskey}
    {returnFocus}
    returnTo={{ key: 'connect', entity }}
    comeBack="You come back to Connections to save"
    onconfirmed={() => {
      step = 'edit';
      void save(true);
    }}
    onclose={() => (step = 'edit')}
  />
{:else if step === 'setup' && secondStep}
  <SecondStepSetup
    resume={secondStep.resume as never}
    hasPassword={secondStep.hasPassword}
    onfinish={() => {
      step = 'edit';
      void save(true);
    }}
    onclose={() => (step = 'edit')}
  />
{:else}
  <Frame title="Change where {fixed.providerName}’s accounts go" wide {busy} {returnFocus} {onclose}>
    <p class="text-muted-foreground mb-4 text-[13px]">{CHANGE_LEAD}</p>
    {#each refusedNames as n (n.name)}
      <div role="alert" class="border-border mb-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]">
        <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
        <p class="m-0"><strong>{n.name} was not linked.</strong> An entry by hand dated {longDate(n.date)} was posted on it after this opened, so its feed must start after that. Choose a later feed start, then save again. The other choices were saved.</p>
      </div>
    {/each}
    <MapRows provider={fixed.providerName} entity={entityName} accounts={fixed.accounts} {targets} bind:choice bind:feedStarts {refused} {today} {tried} disabled={busy} />
    <p class="text-muted-foreground mt-3 text-[13px]">A tracked account’s transactions import into the custodial account you choose, from its <strong class="text-foreground font-semibold">feed start</strong> (the bank feed’s start date) on. Before that day its entries are kept by hand. <strong class="text-foreground font-semibold">Not tracked</strong>{MAP_HELP_TAIL}</p>
    {#if stepUpLine}<p class="text-muted-foreground mt-2 text-[13px]">{stepUpLine}</p>{/if}
    {#if error}
      <div role="alert" class="border-border mt-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]">
        <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
        <div><p class="m-0 font-semibold">{SAVE_FAILED.change.title}</p><p class="text-muted-foreground m-0">{SAVE_FAILED.change.body}</p></div>
      </div>
    {/if}
    {#snippet footer()}
      <span class="text-muted-foreground mr-auto text-[13px]">{hint || `${tracked} of ${fixed.accounts.length} tracked`}</span>
      <button type="button" class="hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none" onclick={onclose}>Cancel</button>
      <button type="button" aria-disabled={busy || badStart ? 'true' : undefined} class="bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:opacity-50" onclick={() => void save()}>Save</button>
    {/snippet}
  </Frame>
{/if}
