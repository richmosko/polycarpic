<script lang="ts">
  import Icon from '../shell/Icon.svelte';
  import { entityLabel } from '../shell/entity-switcher';
  import MembersList from './MembersList.svelte';
  import { cardNote, typeInfo, type EntityMember, type EntitySummary, type RowAction } from './copy';

  let {
    entity,
    members,
    entityCount,
    onchoose,
  }: {
    entity: EntitySummary;
    members: EntityMember[];
    entityCount: number;
    onchoose: (member: EntityMember, action: RowAction, triggerId: string) => void;
  } = $props();

  const type = $derived(typeInfo(entity.type));
  const note = $derived(cardNote(entity, members, entityCount));
</script>

<article data-testid="entity-card" aria-labelledby="entity-{entity.id}" class="bg-card text-card-foreground border-border min-w-0 rounded-lg border p-6 shadow-xs">
  <div class="mb-3 flex items-center justify-between gap-2">
    <!-- Focus lands here after a confirm whose row is gone. -->
    <h3 id="entity-{entity.id}" tabindex="-1" class="focus-visible:ring-ring min-w-0 rounded-sm text-base font-semibold break-words focus-visible:ring-2 focus-visible:outline-none">{entityLabel(entity)}</h3>
    {#if type}
      <span class="bg-secondary text-secondary-foreground inline-flex shrink-0 items-center gap-1 rounded-full px-[11px] py-[3px] text-xs font-medium"><Icon name={type.icon} class="size-3.5" />{type.label}</span>
    {/if}
  </div>
  <div class="border-border flex flex-col gap-1 border-t py-2.5">
    <h4 class="text-muted-foreground font-mono text-[11px] font-medium tracking-[0.06em] uppercase">Members</h4>
    <MembersList {entity} {members} {onchoose} />
    {#if note}<p class="text-muted-foreground mt-2 text-xs">{note}</p>{/if}
  </div>
</article>
