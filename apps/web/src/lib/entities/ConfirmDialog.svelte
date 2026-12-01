<script lang="ts">
  // The one confirm before a role is lowered or a member removed (DESIGN 5.17): it applies at once.
  import { Dialog } from 'bits-ui';
  import { invalidateAll } from '$app/navigation';
  import { send } from './api';
  import { FAILED, confirmCopy, type Change } from './copy';

  let {
    change,
    returnFocus,
    onclose,
  }: {
    change: Change;
    /** Where focus goes when the dialog closes: the row's menu, or the card if the row is gone. */
    returnFocus: () => HTMLElement | null;
    onclose: () => void;
  } = $props();

  // The words are fixed at opening: the list is read again before the dialog closes, and the row may be gone by then.
  // svelte-ignore state_referenced_locally
  const copy = confirmCopy(change);
  let busy = $state(false);
  let error = $state('');

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    const path = `/api/v1/entities/${encodeURIComponent(change.entity.id)}/members/${encodeURIComponent(change.member.userId)}`;
    const r = change.kind === 'remove' ? await send('DELETE', path) : await send('PATCH', path, { role: change.to });
    if (r.status === 401) return location.assign('/sign-in');
    // The list is read again whatever the answer: a refusal can mean the entity changed under this page.
    await invalidateAll();
    busy = false;
    if (r.status === 200 || r.status === 204) onclose();
    else error = FAILED;
  }
</script>

<Dialog.Root open={true} onOpenChange={(o) => !o && onclose()}>
  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-40 bg-black/40 dark:bg-black/60" />
    <Dialog.Content
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        returnFocus()?.focus();
      }}
      class="bg-card text-card-foreground dark:border-border fixed top-1/2 left-1/2 z-50 max-h-[calc(100svh-1.5rem)] w-[min(520px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg p-5 shadow-lg md:p-7 dark:border"
    >
      <Dialog.Title class="text-lg font-semibold">{copy.title}</Dialog.Title>
      <form onsubmit={submit} class="mt-3 text-sm">
        <Dialog.Description class="text-sm">{copy.body}</Dialog.Description>
        {#if copy.note}<p class="text-muted-foreground mt-3 text-[13px]">{copy.note}</p>{/if}
        {#if error}<p role="alert" class="text-destructive mt-3 text-sm">{error}</p>{/if}
        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none" onclick={onclose}>Cancel</button>
          <button type="submit" aria-disabled={busy ? 'true' : undefined} class="focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:opacity-50 {copy.destructive ? 'bg-destructive text-destructive-foreground' : 'bg-primary text-primary-foreground'}">{copy.action}</button>
        </div>
      </form>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
