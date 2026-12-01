<script lang="ts">
  import { DropdownMenu } from 'bits-ui';
  import { goto } from '$app/navigation';
  import Icon from './Icon.svelte';
  import { entityHref, initialOf } from './entity-switcher';

  let {
    entities,
    current,
    heldLabel,
  }: { entities: readonly { id: string; name: string }[]; current: string | null; heldLabel?: string } = $props();

  const label = $derived(entities.find((e) => e.id === current)?.name ?? 'Entity');
  const avatar = 'bg-secondary text-secondary-foreground flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold';
  const item = 'data-highlighted:bg-accent flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-2 text-[13px] outline-none';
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
    class="border-border bg-card text-muted-foreground rounded-md border px-3 py-1.5 text-sm opacity-70"
  >
    No entity
  </button>
{:else}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger class="hover:bg-accent focus-visible:ring-ring flex max-w-[50vw] min-w-0 shrink items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none">
      <span class="truncate">{label}</span>
      <span aria-hidden="true" class={avatar}>{initialOf(label)}</span>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content align="end" sideOffset={6} aria-label="Entities" class="bg-popover text-popover-foreground border-border z-40 max-h-[70svh] w-[260px] overflow-y-auto rounded-md border p-1.5 shadow-lg">
        <DropdownMenu.RadioGroup value={current ?? ''}>
          {#each entities as entity (entity.id)}
            <DropdownMenu.RadioItem value={entity.id} onSelect={() => goto(entityHref(entity.id))} class={item}>
              {#snippet children({ checked })}
                <span aria-hidden="true" class={avatar}>{initialOf(entity.name)}</span>
                <span class="min-w-0 flex-1 truncate">{entity.name}</span>
                {#if checked}<Icon name="check" class="text-muted-foreground size-4 shrink-0" />{/if}
              {/snippet}
            </DropdownMenu.RadioItem>
          {/each}
        </DropdownMenu.RadioGroup>
        <DropdownMenu.Separator class="bg-border my-1 h-px" />
        <DropdownMenu.Item onSelect={() => goto('/entities')} class={item}><Icon name="entities" class="text-muted-foreground size-4 shrink-0" />Manage entities</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
{/if}
