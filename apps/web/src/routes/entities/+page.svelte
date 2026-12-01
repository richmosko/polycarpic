<script lang="ts">
  import ConfirmDialog from '../../lib/entities/ConfirmDialog.svelte';
  import EntityCard from '../../lib/entities/EntityCard.svelte';
  import NewEntityDialog from '../../lib/entities/NewEntityDialog.svelte';
  import type { Change, EntityMember, EntitySummary, RowAction } from '../../lib/entities/copy';
  import SecondStepSetup from '../../lib/second-step/SecondStepSetup.svelte';
  import Icon from '../../lib/shell/Icon.svelte';

  let { data } = $props();
  let settingUp = $state(false);
  let creating = $state(false);
  let confirming = $state<{ change: Change; triggerId: string } | null>(null);
  let newButton = $state<HTMLButtonElement | null>(null);
  /** The status line after a change applies; the next action clears it. */
  let applied = $state('');

  const membersOf = $derived(Map.groupBy(data.members, (m) => m.entityId));

  function ask(entity: EntitySummary, member: EntityMember, action: RowAction, triggerId: string) {
    const change: Change = action.kind === 'lower' ? { entity, member, kind: 'lower', to: action.to } : { entity, member, kind: 'remove' };
    applied = '';
    confirming = { change, triggerId };
  }
  /** The row's menu; the card's name when the row is gone. */
  const focusAfterConfirm = (triggerId: string, entityId: string) => () => document.getElementById(triggerId) ?? document.getElementById(`entity-${entityId}`) ?? newButton;
</script>

<svelte:head><title>Entities · polycarpic</title></svelte:head>

<!-- The set-up dialogs stay mounted while their own set-up turns this note off: their last step is still on screen. -->
{#if data.secondStepOff}
  <div role="note" class="bg-secondary text-secondary-foreground mb-4 flex flex-wrap items-center gap-2 rounded-md px-4 py-2.5 text-[13px]">
    <Icon name="shield" class="size-4 shrink-0" />
    <span class="min-w-0 flex-1 basis-60">Shared entities need multi-factor authentication. Set it up to create a Trust, Business, Household or Holding, or to invite someone to your Person.</span>
    <button type="button" aria-haspopup="dialog" onclick={() => (settingUp = true)} class="bg-primary text-primary-foreground focus-visible:ring-ring shrink-0 rounded-md px-3 py-1.5 font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none">Set up multi-factor authentication</button>
  </div>
{/if}

<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
  <h2 class="font-heading text-2xl font-bold">Entities</h2>
  <button bind:this={newButton} type="button" aria-haspopup="dialog" onclick={() => {
    applied = '';
    creating = true;
  }} class="bg-primary text-primary-foreground focus-visible:ring-ring inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"><Icon name="plus" class="size-4" />New entity</button>
</div>

<!-- The live region is on the page before its words are, so they are announced. -->
<div role="status">
  {#if applied}
    <div class="bg-card border-border mb-4 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]"><Icon name="check" class="text-primary mt-px size-3.5 shrink-0" /><span>{applied}</span></div>
  {/if}
</div>

<div class="grid grid-cols-1 gap-6 min-[1100px]:grid-cols-2">
  {#each data.entities as entity (entity.id)}
    <EntityCard {entity} members={membersOf.get(entity.id) ?? []} entityCount={data.entities.length} onchoose={(m, a, id) => ask(entity, m, a, id)} />
  {/each}
</div>

{#if creating}
  <NewEntityDialog types={data.creatable} secondStepOff={data.secondStepOff} resume={data.resume} hasPassword={data.hasPassword} resetCodeNeeded={data.resetCodeNeeded} returnFocus={() => newButton} onclose={() => (creating = false)} />
{/if}
{#if confirming}
  <ConfirmDialog change={confirming.change} hasApp={data.hasApp} hasPasskey={data.hasPasskey} hasPassword={data.hasPassword} onapplied={(line) => (applied = line)} returnFocus={focusAfterConfirm(confirming.triggerId, confirming.change.entity.id)} onclose={() => (confirming = null)} />
{/if}
{#if settingUp}
  <SecondStepSetup resume={data.resume} hasPassword={data.hasPassword} resetCodeNeeded={data.resetCodeNeeded} onclose={() => (settingUp = false)} />
{/if}
