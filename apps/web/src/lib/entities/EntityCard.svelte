<script lang="ts">
  import Icon from '../shell/Icon.svelte';
  import { entityLabel } from '../shell/entity-switcher';
  import InvitationList from './InvitationList.svelte';
  import MembersList from './MembersList.svelte';
  import { INVITES_BLOCKED, invitationRows, type PendingInvitation, type RowButton } from './offers';
  import type { MyOffer } from '../notifications/offer';
  import { cardNote, typeInfo, type EntityMember, type EntitySummary, type RowAction } from './copy';

  let {
    entity,
    members,
    entityCount,
    pending = [],
    myOffer = null,
    onchoose,
    onoffer,
    onrow,
    oninvite,
  }: {
    entity: EntitySummary;
    members: EntityMember[];
    entityCount: number;
    /** The open and recently closed invitations of this entity: the server gives rows to its owners only. */
    pending?: PendingInvitation[];
    /** An offer of a higher role here, to the viewer of the page. */
    myOffer?: MyOffer | null;
    onchoose: (member: EntityMember, action: RowAction, triggerId: string) => void;
    onoffer: (member: EntityMember, triggerId: string) => void;
    /** A button on a pending row or an offer line. */
    onrow: (kind: RowButton['kind'], row: PendingInvitation, member: EntityMember | null, triggerId: string) => void;
    oninvite: (triggerId: string) => void;
  } = $props();

  const type = $derived(typeInfo(entity.type));
  const note = $derived(cardNote(entity, members, entityCount));
  const invitations = $derived(invitationRows(pending));
  const owned = $derived(entity.role === 'owner');
  /** With two owners a new send needs co-owner approval: shown unavailable with its reason, never a control that fails on press. */
  const blocked = $derived(entity.ownerCount >= 2);
  const reasonId = $derived(`invite-why-${entity.id}`);
</script>

<article data-testid="entity-card" aria-labelledby="entity-{entity.id}" class="@container bg-card text-card-foreground border-border min-w-0 rounded-lg border p-6 shadow-xs">
  <div class="mb-3 flex items-center justify-between gap-2">
    <!-- Focus lands here after a confirm whose row is gone. -->
    <h3 id="entity-{entity.id}" tabindex="-1" class="focus-visible:ring-ring min-w-0 rounded-sm text-base font-semibold break-words focus-visible:ring-2 focus-visible:outline-none">{entityLabel(entity)}</h3>
    {#if type}
      <span class="bg-secondary text-secondary-foreground inline-flex shrink-0 items-center gap-1 rounded-full px-[11px] py-[3px] text-xs font-medium"><Icon name={type.icon} class="size-3.5" />{type.label}</span>
    {/if}
  </div>
  <div class="border-border flex flex-col gap-1 border-t py-2.5">
    <h4 class="text-muted-foreground font-mono text-[11px] font-medium tracking-[0.06em] uppercase">Members</h4>
    <MembersList {entity} {members} {pending} {myOffer} {onchoose} {onoffer} {onrow} blockedBy={blocked ? reasonId : null} />
    {#if note}<p class="text-muted-foreground mt-2 text-xs">{note}</p>{/if}
    {#if owned && invitations.length}
      <InvitationList {entity} rows={invitations} {onrow} blockedBy={blocked ? reasonId : null} />
    {/if}
    {#if owned}
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <button
          id="invite-{entity.id}"
          type="button"
          aria-haspopup="dialog"
          aria-disabled={blocked ? 'true' : undefined}
          aria-describedby={blocked ? reasonId : undefined}
          onclick={() => !blocked && oninvite(`invite-${entity.id}`)}
          class="border-border hover:bg-accent focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent"><Icon name="user-plus" class="size-3.5" />Invite member</button>
        {#if blocked}<p id={reasonId} class="text-muted-foreground flex-1 basis-56 text-xs">{INVITES_BLOCKED}</p>{/if}
      </div>
    {/if}
  </div>
</article>
