<script lang="ts">
  // Remove an account nothing has used (chart-of-accounts.html #remove, #remove-refused, #remove-children, #remove-not-editable). A refusal keeps the dialog with Close only, and the page reads the chart again.
  import { invalidateAll } from '$app/navigation';
  import Icon from '../shell/Icon.svelte';
  import Frame from '../connections/Frame.svelte';
  import { removeAccount } from './api';
  import { REMOVE_COPY as C } from './copy-manage';
  import type { CategoryAccount } from './types';

  let {
    entity,
    account,
    returnFocus,
    onremoved,
    onclose,
  }: {
    entity: { id: string; name: string };
    account: CategoryAccount;
    returnFocus: () => HTMLElement | null;
    onremoved: (text: string) => void;
    onclose: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const where = entity;
  // svelte-ignore state_referenced_locally
  const acct = account;
  const label = `${acct.number} ${acct.name}`;
  let busy = $state(false);
  let refused = $state<string | null>(null);
  let box = $state<HTMLElement | null>(null);

  async function remove() {
    if (busy) return;
    busy = true;
    const a = await removeAccount(where.id, acct.id);
    if (a.ok) {
      await invalidateAll();
      busy = false;
      onremoved(C.done(label));
      return onclose();
    }
    if (a.code === 'sign_in') return location.assign('/sign-in');
    refused =
      a.code === 'in_use' ? C.inUse(label) : a.code === 'has_children' ? C.hasChildren(label) : a.code === 'not_editable' ? C.notEditable : a.code === 'not_found' ? C.forbidden(where.name) : C.failed;
    // The chart is read again so the page shows what is true now; the dialog keeps its words.
    await invalidateAll();
    busy = false;
    queueMicrotask(() => box?.focus());
  }
  const btn = 'rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50';
</script>

<Frame title={C.title(label)} {busy} {returnFocus} {onclose}>
  {#if refused}
    <div bind:this={box} role="alert" tabindex="-1" class="border-destructive/40 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px] outline-none">
      <Icon name="alert" class="text-destructive mt-0.5 size-4 shrink-0" />
      <p class="m-0"><strong>{C.notRemoved}</strong> {refused}</p>
    </div>
  {:else}
    <p class="m-0">{C.body}</p>
  {/if}
  {#snippet footer()}
    {#if refused}
      <button type="button" class="{btn} hover:bg-accent" onclick={onclose}>Close</button>
    {:else}
      <button type="button" disabled={busy} class="{btn} hover:bg-accent" onclick={onclose}>Cancel</button>
      <button type="button" disabled={busy} aria-busy={busy ? 'true' : undefined} class="{btn} bg-destructive text-destructive-foreground focus-visible:ring-offset-2" onclick={remove}>{busy ? C.saving : C.submit}</button>
    {/if}
  {/snippet}
</Frame>
