<script lang="ts">
  // Every name is plain text (seceng S4, S5): Svelte escapes it, and nothing here renders HTML.
  import { holdOnClick, inviter, type MyOffer } from '../notifications/offer';
  import { initialOf } from '../shell/entity-switcher';
  import LineButtons from './LineButtons.svelte';
  import RowMenu from './RowMenu.svelte';
  import { ROLE_LABEL, rowActions, showsFounder, type EntityMember, type EntitySummary, type RowAction } from './copy';
  import { day, memberLine, memberOffer, offerAction, type PendingInvitation, type RowButton } from './offers';
  import { AVATAR, BADGE, ROLE_BADGE, ROW, ROW_BUTTONS } from './row-style';

  let {
    entity,
    members,
    pending,
    myOffer,
    blockedBy,
    onchoose,
    onoffer,
    onrow,
  }: {
    entity: EntitySummary;
    members: EntityMember[];
    pending: PendingInvitation[];
    myOffer: MyOffer | null;
    /** The id of the card's reason, when a new send is unavailable on this entity. */
    blockedBy: string | null;
    onchoose: (member: EntityMember, action: RowAction, triggerId: string) => void;
    onoffer: (member: EntityMember, triggerId: string) => void;
    onrow: (kind: RowButton['kind'], row: PendingInvitation, member: EntityMember | null, triggerId: string) => void;
  } = $props();

  const quiet = 'hover:bg-accent focus-visible:ring-ring rounded-md px-2 py-1 text-[13px] font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none';
  const solid = 'bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-2.5 py-1 text-[13px] font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';
</script>

<ul aria-label="Members of {entity.name}" class="mt-2">
  {#each members as m, i (m.userId ?? `row-${i}`)}
    {@const actions = rowActions(entity, m)}
    {@const offer = offerAction(entity, m)}
    {@const theirs = memberOffer(pending, m)}
    {@const line = theirs ? memberLine(theirs) : null}
    {@const mine = m.me ? myOffer : null}
    {@const triggerId = `member-${entity.id}-${m.userId ?? i}`}
    <li data-testid="member-row" class={ROW}>
      <span aria-hidden="true" class={AVATAR}>{initialOf(m.name)}</span>
      <span class="flex min-w-0 flex-col gap-0.5 break-words">
        <span>{m.me ? 'You' : m.name}</span>
        {#if line}
          <span class="text-muted-foreground text-xs">{line.text}</span>
        {/if}
      </span>
      <span class="flex flex-wrap items-center justify-end gap-1">
        <span class="{BADGE} px-[11px] py-[3px] text-xs {ROLE_BADGE[m.role]}">{ROLE_LABEL[m.role]}</span>
        {#if showsFounder(entity, m)}<span class="{BADGE} border-border text-foreground px-2 py-px text-[11px]">Founder</span>{/if}
      </span>
      {#if mine && !line}
        <!-- Under the whole row, not the name column: the line is long and a phone gives that column little. -->
        <span class="text-muted-foreground order-last col-start-2 col-end-[-1] text-xs break-words"><strong class="text-foreground font-medium">Offered {mine.role}</strong> by {inviter(mine)} · expires {day(mine.expiresAt)}</span>
      {/if}
      <span class={ROW_BUTTONS}>
        {#if theirs && line}<LineButtons id={triggerId} {line} about={m.name} {blockedBy} onpress={(kind, id) => onrow(kind, theirs, m, id)} />{/if}
        {#if mine && !mine.waiting}
          <!-- An owner offer is read before it is accepted: its Accept goes to View offer (wording.md §2). -->
          <a class={quiet} href="/invitation/{mine.id}">View offer</a>
          <a class={solid} href="/invitation/{mine.id}" onclick={(e) => mine.role !== 'owner' && holdOnClick(e, mine.id, 'accept')}>Accept</a>
          <a class={quiet} href="/invitation/{mine.id}" onclick={(e) => holdOnClick(e, mine.id, 'decline')}>Decline</a>
        {/if}
      </span>
      <span class="flex min-h-7 items-center">
        {#if actions.length || offer}
          <RowMenu id={triggerId} name={m.name} {actions} {offer} onoffer={() => onoffer(m, triggerId)} onchoose={(a) => onchoose(m, a, triggerId)} />
        {/if}
      </span>
    </li>
  {/each}
</ul>
