<script lang="ts">
  // Every name is plain text (seceng S4, S5): Svelte escapes it, and nothing here renders HTML.
  import { initialOf } from '../shell/entity-switcher';
  import RowMenu from './RowMenu.svelte';
  import { ROLE_LABEL, rowActions, showsFounder, type EntityMember, type EntitySummary, type Role, type RowAction } from './copy';

  let {
    entity,
    members,
    onchoose,
  }: { entity: EntitySummary; members: EntityMember[]; onchoose: (member: EntityMember, action: RowAction, triggerId: string) => void } = $props();

  const badge = 'inline-flex items-center rounded-full border font-medium whitespace-nowrap';
  const roleClass: Record<Role, string> = {
    owner: 'bg-primary text-primary-foreground border-transparent',
    manager: 'bg-secondary text-secondary-foreground border-transparent',
    viewer: 'border-border text-foreground',
  };
</script>

<ul aria-label="Members of {entity.name}" class="mt-2">
  {#each members as m (m.userId)}
    {@const actions = rowActions(entity, m)}
    {@const triggerId = `member-${entity.id}-${m.userId}`}
    <li data-testid="member-row" class="border-border grid grid-cols-[28px_minmax(0,1fr)_auto_28px] items-center gap-x-2.5 border-t py-2.5 text-sm">
      <span aria-hidden="true" class="bg-secondary text-secondary-foreground flex size-7 items-center justify-center rounded-full text-xs font-semibold">{initialOf(m.name)}</span>
      <span class="min-w-0 break-words">{m.me ? 'You' : m.name}</span>
      <span class="flex flex-wrap items-center justify-end gap-1">
        <span class="{badge} px-[11px] py-[3px] text-xs {roleClass[m.role]}">{ROLE_LABEL[m.role]}</span>
        {#if showsFounder(entity, m)}<span class="{badge} border-border text-foreground px-2 py-px text-[11px]">Founder</span>{/if}
      </span>
      <span class="flex min-h-7 items-center">
        {#if actions.length}
          <RowMenu id={triggerId} name={m.name} {actions} onchoose={(a) => onchoose(m, a, triggerId)} />
        {/if}
      </span>
    </li>
  {/each}
</ul>
