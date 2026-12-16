<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { claimReturn } from '../../lib/auth/reauth-return';
  import ConfirmDialog from '../../lib/entities/ConfirmDialog.svelte';
  import EntityCard from '../../lib/entities/EntityCard.svelte';
  import LockedCard from '../../lib/entities/LockedCard.svelte';
  import { openSetUp } from '../../lib/second-step/locked.svelte';
  import { bannerBody, bannerLead } from '../../lib/shell/locked-copy';
  import NewEntityDialog from '../../lib/entities/NewEntityDialog.svelte';
  import SendAgain from '../../lib/entities/SendAgain.svelte';
  import SendDialog from '../../lib/entities/SendDialog.svelte';
  import WithdrawDialog from '../../lib/entities/WithdrawDialog.svelte';
  import { CHANGED_UNNAMED, changedMeanwhile, rowActions, type Change, type EntityMember, type EntitySummary, type RowAction } from '../../lib/entities/copy';
  import type { PendingInvitation, RowButton } from '../../lib/entities/offers';
  import SecondStepSetup from '../../lib/second-step/SecondStepSetup.svelte';
  import Icon from '../../lib/shell/Icon.svelte';
  import Toast from '../../lib/shell/Toast.svelte';
  import '../../lib/transactions/transactions.css';
  import { TPL_COPY } from '../../lib/entities/templates';

  let { data } = $props();
  const locked = $derived(data.locked ?? 0);
  let settingUp = $state(false);
  let creating = $state(false);
  /** POLY-209: the created toast, with Open its chart. */
  let made = $state<{ text: string; id: string | null } | null>(null);
  let confirming = $state<{ change: Change; triggerId: string; returned?: boolean } | null>(null);
  /** Invite member (member null) or Offer a role. */
  let sending = $state<{ entity: EntitySummary; member: EntityMember | null; triggerId: string } | null>(null);
  let sendingAgain = $state<{ entity: EntitySummary; row: PendingInvitation; member: EntityMember | null; triggerId: string } | null>(null);
  let withdrawing = $state<{ entity: EntitySummary; row: PendingInvitation; member: EntityMember | null; triggerId: string } | null>(null);
  let newButton = $state<HTMLButtonElement | null>(null);
  /** The status line after a change applies, or a refusal with no dialog to say it in; the next action clears both. */
  let applied = $state('');
  /** The line says nothing was applied: an information icon, never the check of a change that happened. */
  let nothingApplied = $state(false);
  let refused = $state('');

  const membersOf = $derived(Map.groupBy(data.members, (m) => m.entityId));
  const pendingOf = $derived(Map.groupBy(data.pending, (r) => r.entityId));

  const clearLines = () => {
    applied = '';
    nothingApplied = false;
    refused = '';
  };
  function ask(entity: EntitySummary, member: EntityMember, action: RowAction, triggerId: string) {
    const change: Change = action.kind === 'lower' ? { entity, member, kind: 'lower', to: action.to } : { entity, member, kind: 'remove' };
    clearLines();
    confirming = { change, triggerId };
  }
  /** The send dialog that set-up opened in place of: it reopens, with nothing sent, once set-up finishes. */
  let afterSetUp: typeof sending = null;
  /** A send needs multi-factor authentication first: the set-up dialog opens in its place. */
  function send(entity: EntitySummary, member: EntityMember | null, triggerId: string) {
    clearLines();
    if (data.secondStepOff) {
      afterSetUp = { entity, member, triggerId };
      settingUp = true;
    } else sending = { entity, member, triggerId };
  }
  function endSetUp(finished: boolean) {
    settingUp = false;
    if (finished && afterSetUp) sending = afterSetUp;
    afterSetUp = null;
  }
  function pressRow(entity: EntitySummary, kind: RowButton['kind'], row: PendingInvitation, member: EntityMember | null, triggerId: string) {
    clearLines();
    if (kind === 'withdraw') withdrawing = { entity, row, member, triggerId };
    else if (data.secondStepOff) settingUp = true;
    else sendingAgain = { entity, row, member, triggerId };
  }
  /** The control that opened the flow; the card's name when it is gone. */
  const focusAfter = (triggerId: string, entityId: string) => () => document.getElementById(triggerId) ?? document.getElementById(`entity-${entityId}`) ?? newButton;

  // After "Sign in again" (seceng C5): the target is read again from this session's own list. The same confirmation reopens and applies
  // nothing; a target that changed meanwhile opens nothing and says so. A send comes back to the page alone, with one line (ruling A2).
  onMount(async () => {
    const back = claimReturn('entities');
    if (!back) return;
    await tick();
    if (!back.action) {
      applied = 'You’re signed in again. Nothing has been sent yet.';
      nothingApplied = true;
      return;
    }
    const entity = data.entities.find((e) => e.id === back.entity);
    const member = data.members.find((m) => m.entityId === back.entity && m.userId === back.member);
    const action = entity && member ? rowActions(entity, member).find((a) => a.kind === back.action && !a.unavailable && (a.kind !== 'lower' || (back.action === 'lower' && a.to === back.role))) : undefined;
    if (entity && member && action) {
      const change: Change = action.kind === 'lower' ? { entity, member, kind: 'lower', to: action.to } : { entity, member, kind: 'remove' };
      confirming = { change, triggerId: `member-${entity.id}-${member.userId}`, returned: true };
    } else {
      applied = entity && member ? changedMeanwhile(member.name, entity.name) : CHANGED_UNNAMED;
      nothingApplied = true;
    }
  });
</script>

<svelte:head><title>Entities · Polycarpic</title></svelte:head>

<!-- The set-up dialogs stay mounted while their own set-up turns this note off: their last step is still on screen. -->
<!-- POLY-166: with entities locked, their banner takes this place: one ask for the same set-up. -->
{#if locked > 0}
  <div role="note" class="bg-secondary text-secondary-foreground mb-4 flex flex-wrap items-center gap-2 rounded-md px-4 py-2.5 text-[13px]">
    <Icon name="shield" class="size-4 shrink-0" />
    <span class="min-w-0 flex-1 basis-60"><strong>{bannerLead(locked)}</strong> {bannerBody(locked)}</span>
    <button type="button" aria-haspopup="dialog" onclick={(e) => openSetUp(e.currentTarget)} class="bg-primary text-primary-foreground focus-visible:ring-ring shrink-0 rounded-md px-3 py-1.5 font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none max-md:ml-6 max-md:min-h-11">Set up multi-factor authentication</button>
  </div>
{:else if data.secondStepOff}
  <div role="note" class="bg-secondary text-secondary-foreground mb-4 flex flex-wrap items-center gap-2 rounded-md px-4 py-2.5 text-[13px]">
    <Icon name="shield" class="size-4 shrink-0" />
    <span class="min-w-0 flex-1 basis-60">Shared entities need multi-factor authentication. Set it up to create a Person, Trust, Business, Household or Holding.</span>
    <button type="button" aria-haspopup="dialog" onclick={() => (settingUp = true)} class="bg-primary text-primary-foreground focus-visible:ring-ring shrink-0 rounded-md px-3 py-1.5 font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none">Set up multi-factor authentication</button>
  </div>
{/if}

<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
  <h2 class="font-heading text-2xl font-bold">Entities</h2>
  <button bind:this={newButton} type="button" aria-haspopup="dialog" onclick={() => {
    clearLines();
    creating = true;
  }} class="bg-primary text-primary-foreground focus-visible:ring-ring inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"><Icon name="plus" class="size-4" />New entity</button>
</div>

<!-- The live region is on the page before its words are, so they are announced. -->
<div role="status">
  {#if applied}
    <div class="bg-card border-border mb-4 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px] break-words"><Icon name={nothingApplied ? 'info' : 'check'} class="{nothingApplied ? 'text-muted-foreground' : 'text-primary'} mt-px size-3.5 shrink-0" /><span class="min-w-0">{applied}</span></div>
  {/if}
</div>
{#if refused}
  <p role="alert" class="text-destructive mb-4 text-sm">{refused}</p>
{/if}

<div class="grid grid-cols-1 gap-6 min-[1100px]:grid-cols-2">
  {#each data.entities as entity (entity.id)}
    <EntityCard
      {entity}
      members={membersOf.get(entity.id) ?? []}
      entityCount={data.entities.length}
      pending={pendingOf.get(entity.id) ?? []}
      myOffer={data.offers.find((o) => o.entityId === entity.id) ?? null}
      onchoose={(m, a, id) => ask(entity, m, a, id)}
      onoffer={(m, id) => send(entity, m, id)}
      oninvite={(id) => send(entity, null, id)}
      onrow={(kind, row, m, id) => pressRow(entity, kind, row, m, id)}
    />
  {/each}
  {#if locked > 0}<LockedCard count={locked} />{/if}
</div>

{#if creating}
  <NewEntityDialog types={data.creatable} secondStepOff={data.secondStepOff} resume={data.resume} hasPassword={data.hasPassword} resetCodeNeeded={data.resetCodeNeeded} returnFocus={() => newButton} onclose={() => (creating = false)} oncreated={(text, id) => (made = text ? { text, id } : null)} />
{/if}
{#if confirming}
  <ConfirmDialog change={confirming.change} returned={confirming.returned} hasApp={data.hasApp} hasPasskey={data.hasPasskey} hasPassword={data.hasPassword} onapplied={(line) => (applied = line)} returnFocus={focusAfter(confirming.triggerId, confirming.change.entity.id)} onclose={() => (confirming = null)} />
{/if}
{#if sending}
  <SendDialog entity={sending.entity} member={sending.member} hasApp={data.hasApp} hasPasskey={data.hasPasskey} hasPassword={data.hasPassword} returnFocus={focusAfter(sending.triggerId, sending.entity.id)} onsent={(line) => (applied = line)} onclose={() => (sending = null)} />
{/if}
{#if sendingAgain}
  <SendAgain entity={sendingAgain.entity} row={sendingAgain.row} member={sendingAgain.member} hasApp={data.hasApp} hasPasskey={data.hasPasskey} hasPassword={data.hasPassword} returnFocus={focusAfter(sendingAgain.triggerId, sendingAgain.entity.id)} onsent={(line) => (applied = line)} onrefused={(line) => (refused = line)} onclose={() => (sendingAgain = null)} />
{/if}
{#if withdrawing}
  <WithdrawDialog row={withdrawing.row} member={withdrawing.member} returnFocus={focusAfter(withdrawing.triggerId, withdrawing.entity.id)} onwithdrawn={(line) => (applied = line)} onclose={() => (withdrawing = null)} />
{/if}
{#if settingUp}
  <SecondStepSetup resume={data.resume} hasPassword={data.hasPassword} resetCodeNeeded={data.resetCodeNeeded} onfinish={() => endSetUp(true)} onclose={() => endSetUp(false)} />
{/if}
{#if made}
  <!-- The toast's rules live under .txn (transactions.css), as JournalToast mounts them. -->
  <div class="txn">
    {#key made}<Toast bind:value={made} ondismiss={() => (made = null)}>
      <span class="icon toast-icon"><Icon name="circle-check" class="" /></span>
      <span>{made?.text}</span>
      {#if made?.id}<a class="toast-action" href="/general-ledger?entity={encodeURIComponent(made.id)}">{TPL_COPY.openChart}</a>{/if}
    </Toast>{/key}
  </div>
{/if}
