<script lang="ts">
  // The confirm before a role is lowered or a member removed (DESIGN 5.17). When the server asks for a fresh check (403
  // step_up_required, seceng S13), Confirm it's you takes its place and the same request is sent once more.
  import { Dialog } from 'bits-ui';
  import { invalidateAll } from '$app/navigation';
  import ConfirmItsYou from '../second-step/ConfirmItsYou.svelte';
  import { outcomeOf, sendChange } from './api';
  import Icon from '../shell/Icon.svelte';
  import { FAILED, appliedLine, confirmCopy, returnLine, returnedLine, stepUpCopy, type Change } from './copy';

  let {
    change,
    hasApp,
    hasPasskey,
    hasPassword,
    returnFocus,
    returned = false,
    onapplied,
    onclose,
  }: {
    /** Reopened after "Sign in again": it says nothing has changed, and applies nothing until pressed (seceng C5.3). */
    returned?: boolean;
    change: Change;
    /** What Confirm it's you can ask this user for. */
    hasApp: boolean;
    hasPasskey: boolean;
    hasPassword: boolean;
    /** Where focus goes when the flow ends: the row's menu, or the card if the row is gone. */
    returnFocus: () => HTMLElement | null;
    /** The change applied; the status line's words. */
    onapplied: (line: string) => void;
    onclose: () => void;
  } = $props();

  // The change is fixed at opening: the list is read again before the dialog closes, and the row may be gone by then.
  // svelte-ignore state_referenced_locally
  const fixed = change;
  // Read once for the same reason: it is called as the dialog goes, when the caller's state is already cleared.
  // svelte-ignore state_referenced_locally
  const focusBack = returnFocus;
  const copy = confirmCopy(fixed);
  const check = stepUpCopy(fixed);
  let step = $state<'confirm' | 'check'>('confirm');
  let busy = $state(false);
  let error = $state('');

  async function apply(checked: boolean) {
    if (busy) return;
    busy = true;
    error = '';
    const answer = await sendChange(fixed);
    const outcome = outcomeOf(answer, checked);
    if (outcome === 'sign-in') return location.assign('/sign-in');
    if (outcome === 'step-up') {
      step = 'check';
      busy = false;
      return;
    }
    // The list is read again whatever the answer: a refusal can mean the entity changed under this page.
    await invalidateAll();
    busy = false;
    if (outcome === 'applied') {
      onapplied(appliedLine(fixed, answer.withdrawnOffer));
      onclose();
    } else {
      step = 'confirm';
      error = FAILED;
    }
  }
  function submit(e: SubmitEvent) {
    e.preventDefault();
    void apply(false);
  }
</script>

{#if step === 'check'}
  <ConfirmItsYou
    action={check.action}
    confirmLabel={check.label}
    destructive={copy.destructive}
    comeBack={returnLine(fixed)}
    returnTo={fixed.kind === 'lower'
      ? { key: 'entities', action: 'lower', entity: fixed.entity.id, member: fixed.member.userId ?? '', role: fixed.to }
      : { key: 'entities', action: 'remove', entity: fixed.entity.id, member: fixed.member.userId ?? '' }}
    {hasApp}
    {hasPasskey}
    {hasPassword}
    returnFocus={focusBack}
    onconfirmed={() => void apply(true)}
    {onclose}
  />
{:else}
  <Dialog.Root open={true} onOpenChange={(o) => !o && onclose()}>
    <Dialog.Portal>
      <Dialog.Overlay class="fixed inset-0 z-40 bg-black/40 dark:bg-black/60" />
      <Dialog.Content
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          // Confirm it's you replaces this dialog; focus goes back to the page only when the whole flow ends.
          if (step === 'confirm') focusBack()?.focus();
        }}
        class="bg-card text-card-foreground dark:border-border fixed top-1/2 left-1/2 z-50 max-h-[calc(100svh-1.5rem)] w-[min(520px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg p-5 shadow-lg md:p-7 dark:border"
      >
        {#if returned}
          <div role="status" class="border-border bg-muted text-muted-foreground mb-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]"><Icon name="info" class="mt-0.5 size-3.5 shrink-0" /><span><strong class="text-foreground">You’re signed in again.</strong> Nothing has changed yet. {returnedLine(fixed)}</span></div>
        {/if}
        <Dialog.Title class="text-lg font-semibold break-words">{copy.title}</Dialog.Title>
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
{/if}
