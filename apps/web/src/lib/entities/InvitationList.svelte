<script lang="ts">
  // The owner's open and recently closed invitations (#pending). Addresses are plain text.
  import { initialOf } from '../shell/entity-switcher';
  import Address from './Address.svelte';
  import LineButtons from './LineButtons.svelte';
  import { ROLE_LABEL, type EntityMember, type EntitySummary } from './copy';
  import { invitationLine, type PendingInvitation, type RowButton } from './offers';
  import { AVATAR, BADGE, ROLE_BADGE, ROW, ROW_BUTTONS } from './row-style';

  let {
    entity,
    rows,
    blockedBy,
    onrow,
  }: {
    entity: EntitySummary;
    rows: PendingInvitation[];
    blockedBy: string | null;
    onrow: (kind: RowButton['kind'], row: PendingInvitation, member: EntityMember | null, triggerId: string) => void;
  } = $props();
</script>

<div class="mt-4 flex flex-wrap items-baseline gap-x-2">
  <h4 class="text-muted-foreground font-mono text-[11px] font-medium tracking-[0.06em] uppercase">Invitations</h4>
  <span class="text-muted-foreground text-xs">Only owners see these</span>
</div>
<ul aria-label="Invitations to {entity.name}" class="mt-1">
  {#each rows as r (r.id)}
    {@const line = invitationLine(r)}
    <li data-testid="invitation-row" class={ROW}>
      <span aria-hidden="true" class={AVATAR}>{initialOf(r.email)}</span>
      <span class="flex min-w-0 flex-col gap-0.5"><Address email={r.email} /><span class="text-muted-foreground text-xs">{line.text}</span></span>
      <span class="flex justify-end"><span class="{BADGE} px-[11px] py-[3px] text-xs {ROLE_BADGE[r.role]}">{ROLE_LABEL[r.role]}</span></span>
      <span class={ROW_BUTTONS}><LineButtons id="pending-{r.id}" {line} about={r.email} {blockedBy} onpress={(kind, id) => onrow(kind, r, null, id)} /></span>
      <span></span>
    </li>
  {/each}
</ul>
