<script lang="ts">
  // Change accounts… on an existing connection (DESIGN #change-accounts): the same rows as the connect dialog's second step, on what was saved.
  // The server refuses a viewer; the page does not draw the control for one (seceng N28: mapping stays open on an unlinked connection too).
  import { mapProviderAccount } from './api';
  import { CHANGE_LEAD, MAP_HELP_LEAD, MAP_HELP_TAIL, SAVE_FAILED } from './copy';
  import Icon from '../shell/Icon.svelte';
  import Frame from './Frame.svelte';
  import MapRows from './MapRows.svelte';
  import type { Connection, Target } from './types';

  let { c, entity, entityName, targets, returnFocus, onsaved, onclose }: { c: Connection; entity: string; entityName: string; targets: Target[]; returnFocus: () => HTMLElement | null; onsaved: () => void; onclose: () => void } = $props();

  // svelte-ignore state_referenced_locally
  const fixed = c;
  // svelte-ignore state_referenced_locally
  let choice = $state<Record<string, string>>(Object.fromEntries(fixed.accounts.map((a) => [a.id, a.tracked ? (a.custodialAccountId ?? '') : ''])));
  let busy = $state(false);
  let error = $state(false);
  const tracked = $derived(Object.values(choice).filter((v) => v !== '').length);

  async function save() {
    if (busy) return;
    busy = true;
    error = false;
    let failed = false;
    for (const a of fixed.accounts) {
      const next = choice[a.id] || null;
      if (next === a.custodialAccountId && a.tracked === (next !== null)) continue;
      const r = await mapProviderAccount(entity, a.id, next);
      if (r.status !== 200) failed = true;
    }
    busy = false;
    onsaved();
    if (failed) error = true;
    else onclose();
  }
</script>

<Frame title="Change where {fixed.providerName}’s accounts go" wide {busy} {returnFocus} {onclose}>
  <p class="text-muted-foreground mb-4 text-[13px]">{CHANGE_LEAD}</p>
  <MapRows provider={fixed.providerName} entity={entityName} accounts={fixed.accounts} {targets} bind:choice disabled={busy} />
  <p class="text-muted-foreground mt-3 text-[13px]">{MAP_HELP_LEAD}<strong class="text-foreground font-semibold">Not tracked</strong>{MAP_HELP_TAIL}</p>
  {#if error}
    <div role="alert" class="border-border mt-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]">
      <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
      <div><p class="m-0 font-semibold">{SAVE_FAILED.change.title}</p><p class="text-muted-foreground m-0">{SAVE_FAILED.change.body}</p></div>
    </div>
  {/if}
  {#snippet footer()}
    <span class="text-muted-foreground mr-auto text-[13px]">{tracked} of {fixed.accounts.length} tracked</span>
    <button type="button" class="hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none" onclick={onclose}>Cancel</button>
    <button type="button" aria-disabled={busy ? 'true' : undefined} class="bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:opacity-50" onclick={save}>Save</button>
  {/snippet}
</Frame>
