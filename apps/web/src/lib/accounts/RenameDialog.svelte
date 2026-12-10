<script lang="ts">
  // Rename account (chart-of-accounts.html #rename, #rename-duplicate, #rename-account): the name only; number, parent and tax treatment are read-only.
  import { invalidateAll } from '$app/navigation';
  import Icon from '../shell/Icon.svelte';
  import Frame from '../connections/Frame.svelte';
  import { renameAccount } from './api';
  import { ACCT_COPY as C, tagName } from './copy';
  import type { CategoryAccount } from './types';
  import { nameFault } from './view';

  let {
    entity,
    account,
    parent,
    returnFocus,
    onrenamed,
    onclose,
  }: {
    entity: { id: string; name: string };
    account: CategoryAccount;
    parent: CategoryAccount | null;
    returnFocus: () => HTMLElement | null;
    onrenamed: (text: string, id: string) => void;
    onclose: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const where = entity;
  // svelte-ignore state_referenced_locally
  const acct = account;
  let name = $state(acct.name);
  let nameError = $state<string | null>(null);
  let notSaved = $state<string | null>(null);
  let busy = $state(false);
  const notSavedLead = $derived(notSaved === C.notEditableRename ? C.notRenamed : 'Not saved.');
  let box = $state<HTMLElement | null>(null);
  const faults = { empty: C.nameEmpty, long: C.nameLong, chars: C.nameChars } as const;

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    nameError = notSaved = null;
    const f = nameFault(name);
    if (f) {
      nameError = faults[f];
      return document.getElementById('rn-name')?.focus();
    }
    busy = true;
    const a = await renameAccount(where.id, acct.id, name.normalize('NFC').trim());
    busy = false;
    if (a.ok) {
      await invalidateAll();
      onrenamed(`Renamed ${acct.number} to ${name.trim()}`, acct.id);
      return onclose();
    }
    if (a.code === 'sign_in') return location.assign('/sign-in');
    if (a.code === 'duplicate') nameError = C.nameTaken(acct.number, name.trim(), parent?.number ?? '', parent?.name ?? '');
    else if (a.code === 'bad_name') nameError = C.nameChars;
    else if (a.code === 'not_editable') notSaved = C.notEditableRename;
    else notSaved = a.code === 'not_found' ? C.forbidden(where.name) : C.badParent;
    if (notSaved) queueMicrotask(() => box?.focus());
  }
  const field = 'border-input bg-card text-foreground focus-visible:ring-ring aria-invalid:border-destructive w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50';
  const btn = 'rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50';
</script>

<Frame title={C.renameTitle} busy={busy} {returnFocus} {onclose}>
  <form id="cat-rename-form" method="post" novalidate onsubmit={submit} class="flex flex-col gap-4">
    {#if notSaved}
      <div bind:this={box} role="alert" tabindex="-1" class="border-border flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px] outline-none">
        <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
        <p class="m-0"><strong>{notSavedLead}</strong> {notSaved}</p>
      </div>
    {/if}
    <div class="flex flex-col gap-1">
      <label for="rn-name" class="font-medium">{C.nameLabel}</label>
      <input id="rn-name" class={field} type="text" autocomplete="off" bind:value={name} oninput={() => (nameError = null)} disabled={busy} aria-invalid={nameError ? 'true' : undefined} aria-describedby="rn-help{nameError ? ' rn-err' : ''}" />
      {#if nameError}<p id="rn-err" role="alert" class="text-destructive text-xs">{nameError}</p>{/if}
      <p id="rn-help" class="text-muted-foreground text-xs">{C.renameHelp}</p>
    </div>
    <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt class="text-muted-foreground">Number</dt><dd class="m-0 font-mono">{acct.number}</dd>
      {#if parent}<dt class="text-muted-foreground">Under</dt><dd class="m-0">{parent.number} {parent.name}</dd>{/if}
    </dl>
    {#if acct.taxTag}<p class="text-muted-foreground flex items-center gap-1.5 text-xs"><Icon name="lock" class="size-3.5" />{C.taxReadOnly(tagName(acct.taxTag) ?? '')}</p>{/if}
  </form>
  {#snippet footer()}
    <button type="button" disabled={busy} class="{btn} hover:bg-accent" onclick={onclose}>{C.cancel}</button>
    <button type="submit" form="cat-rename-form" disabled={busy} aria-busy={busy ? 'true' : undefined} class="{btn} bg-primary text-primary-foreground focus-visible:ring-offset-2">{busy ? 'Saving…' : C.renameSubmit}</button>
  {/snippet}
</Frame>
