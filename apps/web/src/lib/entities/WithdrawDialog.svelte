<script lang="ts">
  // The confirm before an invitation or offer is withdrawn (#withdraw-confirm). No Confirm it's you: withdrawing gives nobody anything.
  import { invalidateAll } from '$app/navigation';
  import { outcomeOf, send } from './api';
  import Modal from './Modal.svelte';
  import { FAILED, type EntityMember } from './copy';
  import { withdrawCopy, withdrawnLine, type PendingInvitation } from './offers';

  let {
    row,
    member,
    returnFocus,
    onwithdrawn,
    onclose,
  }: { row: PendingInvitation; member: EntityMember | null; returnFocus: () => HTMLElement | null; onwithdrawn: (line: string) => void; onclose: () => void } = $props();

  // Fixed at opening: the row is gone once the list is read again.
  // svelte-ignore state_referenced_locally
  const fixed = { row, member };
  const copy = withdrawCopy(fixed.row, fixed.member);
  let busy = $state(false);
  let error = $state('');

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    const outcome = outcomeOf(await send('DELETE', `/api/v1/invitations/${encodeURIComponent(fixed.row.id)}`), true);
    if (outcome === 'sign-in') return location.assign('/sign-in');
    await invalidateAll();
    busy = false;
    if (outcome === 'applied') {
      onwithdrawn(withdrawnLine(fixed.row, fixed.member?.name ?? null));
      onclose();
    } else error = FAILED;
  }
</script>

<Modal title={copy.title} {returnFocus} {onclose}>
  <form onsubmit={submit}>
    <p>{copy.body}</p>
    {#if error}<p role="alert" class="text-destructive mt-3">{error}</p>{/if}
    <div class="mt-5 flex justify-end gap-2">
      <button type="button" class="hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none" onclick={onclose}>Cancel</button>
      <button type="submit" aria-disabled={busy ? 'true' : undefined} class="bg-destructive text-destructive-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:opacity-50">Withdraw</button>
    </div>
  </form>
</Modal>
