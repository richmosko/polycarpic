<script lang="ts">
  import { DropdownMenu } from 'bits-ui';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import { openSetUp } from '../second-step/locked.svelte';
  import { initialOf } from './entity-switcher';
  import { lockedTitle, rowLine, rowName } from './locked-copy';
  import { withEntity, type Cluster, type SwitcherEntry } from './shell-data';

  let {
    entities,
    current,
    cluster = null,
    heldLabel,
    locked = 0,
  }: { entities: readonly SwitcherEntry[]; current: string | null; cluster?: Cluster | null; heldLabel?: string; locked?: number } = $props();

  let trigger = $state<HTMLElement | null>(null);

  const label = $derived(entities.find((e) => e.id === current)?.name ?? 'Entity');
  /** "trust" reads "Trust"; an entity of the user's own type has none to name. */
  const word = (key: string): string => key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ');
  /** "Trust · Owner": the entity's type, then the caller's own role on it. */
  const line = (e: SwitcherEntry): string => [e.type, e.role].filter((k): k is string => !!k).map(word).join(' · ');
  const item = 'data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-sm outline-none';
</script>

{#if heldLabel}
  <!-- A held user (POLY-150 R1.3): the one label, from the session row. Shared entities are POLY-91's. -->
  <button
    type="button"
    disabled
    class="border-border bg-card text-card-foreground rounded-md border px-3 py-1.5 text-sm"
  >
    {heldLabel}
  </button>
{:else if entities.length === 0}
  <button
    type="button"
    disabled
    aria-label="No entity"
    class="border-input text-muted-foreground rounded-md border border-dashed px-3 py-1.5 text-sm max-md:min-h-11"
  >
    No entity
  </button>
{:else}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger
      bind:ref={trigger}
      class="hover:bg-accent data-[state=open]:bg-accent focus-visible:ring-ring group flex min-w-0 shrink items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium [--surface:var(--background)] hover:[--surface:var(--accent)] focus-visible:ring-2 focus-visible:outline-none data-[state=open]:[--surface:var(--accent)] max-md:min-h-11 max-md:gap-2 max-md:py-1.5 max-md:pr-2 max-md:pl-2.5"
    >
      <!-- The name is one sr-only sentence, "Entity: <name>. Switch entity", beside the visible aria-hidden name: separate absolutely positioned spans
           would each add a break to the computed name. The visible name is inside it (WCAG 2.5.3). -->
      <span class="sr-only">Entity: {label}. Switch entity</span>
      <span aria-hidden="true" class="truncate max-md:max-w-[136px]">{label}</span>
      {#if cluster}
        <span aria-hidden="true" data-testid="entity-cluster" class="flex shrink-0 items-center">
          {#each cluster.initials as initial, i (i)}
            <span data-testid="cluster-avatar" class="bg-secondary text-secondary-foreground flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-(--surface) text-[10px] font-semibold {i > 0 ? '-ml-2' : ''}">{initial}</span>
          {/each}
          {#if cluster.count > 3}
            <span data-testid="cluster-more" class="bg-card text-muted-foreground -ml-2 flex size-6 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold tracking-tighter shadow-[inset_0_0_0_1px_var(--input)]">+{cluster.count - 3}</span>
          {/if}
        </span>
      {/if}
      <Icon name="chevronDown" class="text-muted-foreground hidden size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180 max-md:block" />
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align="end"
        sideOffset={6}
        collisionPadding={12}
        aria-label="Entities"
        class="bg-popover text-popover-foreground border-popover-border z-30 max-h-[70svh] {locked > 0 ? 'w-[300px]' : 'w-[260px]'} overflow-y-auto rounded-md border p-1.5 shadow-lg max-md:w-[calc(100vw-24px)] max-md:max-h-[calc(100svh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-80px)] max-md:rounded-lg"
      >
        <DropdownMenu.RadioGroup value={current ?? ''}>
          {#each entities as entity (entity.id)}
            <DropdownMenu.RadioItem
              value={entity.id}
              onSelect={() => goto(withEntity(page.url.pathname, entity.id))}
              class="{item} min-h-[52px] px-2.5 py-1.5 data-[state=checked]:bg-accent"
            >
              {#snippet children({ checked })}
                <span aria-hidden="true" class="bg-secondary text-secondary-foreground flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold">{initialOf(entity.name)}</span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate text-sm {checked ? 'font-semibold' : 'font-medium'}">{entity.name}</span>
                  <span class="text-muted-foreground text-xs">{line(entity)}</span>
                </span>
                {#if checked}<Icon name="check" class="text-primary size-[18px] shrink-0" stroke={2.25} />{/if}
              {/snippet}
            </DropdownMenu.RadioItem>
          {/each}
        </DropdownMenu.RadioGroup>
        {#if locked > 0}
          <!-- POLY-166: one row for every locked entity, a count and no more. It is reached by the arrow keys and does nothing; the dashed
               disc, the lock and the word carry the state, and its ink is never dimmed. -->
          <DropdownMenu.Separator class="bg-border my-1 h-px" />
          <DropdownMenu.Item closeOnSelect={false} aria-label={rowName(locked)}>
            {#snippet child({ props })}
              <div {...props} aria-disabled="true" data-testid="locked-row" class="{item} text-muted-foreground min-h-[52px] cursor-not-allowed px-2.5 py-1.5">
                <span aria-hidden="true" class="border-border flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed"><Icon name="lock" class="size-3.5" /></span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate text-sm font-medium">{lockedTitle(locked)}</span>
                  <span class="text-xs">{rowLine(locked)}</span>
                </span>
                <span aria-hidden="true" class="shrink-0 text-xs whitespace-nowrap">Locked</span>
              </div>
            {/snippet}
          </DropdownMenu.Item>
        {/if}
        <DropdownMenu.Separator class="bg-border my-1 h-px" />
        {#if locked > 0}
          <!-- The list closes first and hands focus back to its trigger; the dialog opens after. -->
          <DropdownMenu.Item aria-haspopup="dialog" onSelect={() => setTimeout(() => openSetUp(trigger))} class="{item} px-2.5 py-2 text-[13px] max-md:min-h-11"><Icon name="shield" class="text-muted-foreground size-4 shrink-0" />Set up multi-factor authentication</DropdownMenu.Item>
        {/if}
        <DropdownMenu.Item onSelect={() => goto(withEntity('/entities', current))} class="{item} px-2.5 py-2 text-[13px] max-md:min-h-11"><Icon name="entities" class="text-muted-foreground size-4 shrink-0" />Manage entities</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
{/if}
