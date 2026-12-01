<script lang="ts">
  // Resend, Re-invite and Offer again: the same POST again, which replaces the row (ruling R3). No dialog of its own; Confirm it's you when
  // the server asks for it.
  import { invalidateAll } from '$app/navigation';
  import { onMount } from 'svelte';
  import ConfirmItsYou from '../second-step/ConfirmItsYou.svelte';
  import { outcomeOf, send } from './api';
  import type { EntityMember, EntitySummary } from './copy';
  import { dialogRefusal, sentAgainLine, type PendingInvitation } from './offers';
  import { entitiesReturn } from './send-return';

  let {
    entity,
    row,
    member,
    hasApp,
    hasPasskey,
    hasPassword,
    returnFocus,
    onsent,
    onrefused,
    onclose,
  }: {
    entity: EntitySummary;
    row: PendingInvitation;
    /** The seated member, when the row is an offer to one. */
    member: EntityMember | null;
    hasApp: boolean;
    hasPasskey: boolean;
    hasPassword: boolean;
    returnFocus: () => HTMLElement | null;
    onsent: (line: string) => void;
    onrefused: (line: string) => void;
    onclose: () => void;
  } = $props();

  // Fixed at opening: the row is replaced by the send.
  // svelte-ignore state_referenced_locally
  const fixed = { row, member, entity };
  let checking = $state(false);

  async function post(checked: boolean) {
    checking = false;
    const base = `/api/v1/entities/${encodeURIComponent(fixed.entity.id)}`;
    const answer = fixed.row.offerUserId
      ? await send('POST', `${base}/offers`, { userId: fixed.row.offerUserId, role: fixed.row.role })
      : await send('POST', `${base}/invitations`, { email: fixed.row.email, role: fixed.row.role });
    const outcome = outcomeOf(answer, checked);
    if (outcome === 'sign-in') return location.assign('/sign-in');
    if (outcome === 'step-up') {
      checking = true;
      return;
    }
    await invalidateAll();
    if (outcome === 'applied') onsent(sentAgainLine(fixed.row, fixed.member?.name ?? null));
    else onrefused(dialogRefusal(answer, fixed.row.offerUserId ? 'offer' : 'invite').text);
    onclose();
  }
  onMount(() => void post(false));
</script>

{#if checking}
  <ConfirmItsYou
    action={fixed.row.offerUserId ? `Offering ${fixed.member?.name ?? fixed.row.email} the ${fixed.row.role} role on ${fixed.entity.name}` : `Inviting a member to ${fixed.entity.name}`}
    confirmLabel="Confirm and send"
    {...entitiesReturn}
    {hasApp}
    {hasPasskey}
    {hasPassword}
    {returnFocus}
    onconfirmed={() => void post(true)}
    {onclose}
  />
{/if}
