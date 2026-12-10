<script lang="ts">
  // Make an account inactive (chart-of-accounts.html #inactive, #inactive-refused, #inactive-children). A refusal keeps the dialog with Close only, and the page reads the chart again.
  import { invalidateAll } from '$app/navigation';
  import Icon from '../shell/Icon.svelte';
  import Frame from '../connections/Frame.svelte';
  import { setInactive } from './api';
  import { INACTIVE_COPY as C } from './copy-manage';
  import type { CategoryAccount } from './types';

  let {
    entity,
    account,
    returnFocus,
    onchanged,
    onclose,
  }: {
    entity: { id: string; name: string };
    account: CategoryAccount;
    returnFocus: () => HTMLElement | null;
    onchanged: (text: string, id: string) => void;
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

  async function save() {
    if (busy) return;
    busy = true;
    const a = await setInactive(where.id, acct.id, true);
    if (a.ok) {
      await invalidateAll();
      busy = false;
      onchanged(C.done(label), acct.id);
      return onclose();
    }
    if (a.code === 'sign_in') return location.assign('/sign-in');
    refused =
      a.code === 'has_balance' ? C.hasBalance(label) : a.code === 'has_children' ? C.hasChildren(label) : a.code === 'not_editable' ? C.notEditable : a.code === 'not_found' ? C.forbidden(where.name) : C.failed;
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
      <p class="m-0"><strong>{C.notMade}</strong> {refused}</p>
    </div>
  {:else}
    <p class="m-0">{C.body}</p>
    <p class="text-muted-foreground m-0 mt-3">{C.rules}</p>
  {/if}
  {#snippet footer()}
    {#if refused}
      <button type="button" class="{btn} hover:bg-accent" onclick={onclose}>Close</button>
    {:else}
      <button type="button" disabled={busy} class="{btn} hover:bg-accent" onclick={onclose}>Cancel</button>
      <button type="button" disabled={busy} aria-busy={busy ? 'true' : undefined} class="{btn} bg-primary text-primary-foreground focus-visible:ring-offset-2" onclick={save}>{busy ? C.saving : C.submit}</button>
    {/if}
  {/snippet}
</Frame>
