<script lang="ts">
  // Edit account (contra-accounts.html #edit-unused, #edit-locked, #edit-refused; chart-of-accounts.html #rename-duplicate, #rename-account): the name and
  // the contra switch, saved together; number, parent and tax treatment are read-only. The switch is locked with its reason when the chart row says so.
  import { invalidateAll } from '$app/navigation';
  import Icon from '../shell/Icon.svelte';
  import Frame from '../connections/Frame.svelte';
  import { editAccount } from './api';
  import { ACCT_COPY as C, CONTRA_COPY as K, tagName } from './copy';
  import ContraField from './ContraField.svelte';
  import type { CategoryAccount } from './types';
  import { nameFault } from './view';

  let {
    entity,
    account,
    parent,
    returnFocus,
    onsaved,
    onclose,
  }: {
    entity: { id: string; name: string };
    account: CategoryAccount;
    parent: CategoryAccount | null;
    returnFocus: () => HTMLElement | null;
    onsaved: (text: string, id: string) => void;
    onclose: () => void;
  } = $props();

  // Fixed at opening.
  // svelte-ignore state_referenced_locally
  const where = entity;
  // svelte-ignore state_referenced_locally
  const acct = account;
  // svelte-ignore state_referenced_locally
  const up = parent;
  let name = $state(acct.name);
  let on = $state(acct.contra);
  let nameError = $state<string | null>(null);
  let notSaved = $state<{ lead: string; text: string } | null>(null);
  /** A first entry or sub-account arrived after this opened: nothing was saved, and the dialog offers Close only. */
  let refused = $state(false);
  let busy = $state(false);
  let box = $state<HTMLElement | null>(null);
  const faults = { empty: C.nameEmpty, long: C.nameLong, chars: C.nameChars } as const;
  const parentLock = { lead: K.underContraLead(up?.number ?? ''), rest: K.underContraRest };
  let lock = $state(
    acct.contraLock === 'entries'
      ? { lead: K.lockedEntriesLead, rest: K.lockedEntriesRest }
      : acct.contraLock === 'children'
        ? { lead: K.lockedChildrenLead, rest: K.lockedChildrenRest }
        : acct.contraLock === 'parent'
          ? parentLock
          : null,
  );

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy || refused) return;
    nameError = notSaved = null;
    const f = nameFault(name);
    if (f) {
      nameError = faults[f];
      return document.getElementById('rn-name')?.focus();
    }
    const clean = name.normalize('NFC').trim();
    const renamed = clean !== acct.name;
    const flipped = on !== acct.contra;
    if (!renamed && !flipped) return onclose();
    busy = true;
    const a = await editAccount(where.id, acct.id, { name: clean, contra: on });
    busy = false;
    if (a.ok) {
      await invalidateAll();
      onsaved(K.saved(acct.number, clean, renamed, flipped ? on : null), acct.id);
      return onclose();
    }
    if (a.code === 'sign_in') return location.assign('/sign-in');
    if (a.code === 'contra_has_entries' || a.code === 'contra_has_children') {
      refused = true;
      notSaved = { lead: K.refusedLead, text: a.code === 'contra_has_entries' ? K.refusedEntries(acct.number, acct.name) : K.refusedChildren(acct.number, acct.name) };
    } else if (a.code === 'contra_parent') {
      // Only a raw call can meet this (Addendum 2 §3); the switch shows what the server holds, on and locked, and Save stays offered for the name.
      notSaved = { lead: K.refusedLead, text: K.refusedParent(acct.number, acct.name, up?.number ?? '', up?.name ?? '') };
      on = true;
      lock = parentLock;
    }
    else if (a.code === 'duplicate') nameError = C.nameTaken(acct.number, clean, up?.number ?? '', up?.name ?? '');
    else if (a.code === 'bad_name') nameError = C.nameChars;
    else if (a.code === 'reserved_name') nameError = C.nameReserved(clean);
    else if (a.code === 'not_editable') notSaved = { lead: C.notRenamed, text: C.notEditableRename };
    else notSaved = { lead: K.refusedLead, text: a.code === 'not_found' ? C.forbidden(where.name) : C.badParent };
    if (notSaved) queueMicrotask(() => box?.focus());
  }
  const field = 'border-input bg-card text-foreground focus-visible:ring-ring aria-invalid:border-destructive w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50';
  const btn = 'rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50';
</script>

<Frame title={K.editTitle} {busy} {returnFocus} {onclose}>
  <form id="cat-edit-form" method="post" novalidate onsubmit={submit} class="flex flex-col gap-4">
    {#if notSaved}
      <div bind:this={box} role="alert" tabindex="-1" class="border-border flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px] outline-none">
        <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
        <p class="m-0"><strong>{notSaved.lead}</strong> {notSaved.text}</p>
      </div>
    {/if}
    <div class="flex flex-col gap-1">
      <label for="rn-name" class="font-medium">{C.nameLabel}</label>
      <!-- No maxlength: the limit comes back as the field error, never as a silent cut. -->
      <input id="rn-name" class={field} type="text" autocomplete="off" bind:value={name} oninput={() => (nameError = null)} disabled={busy || refused} aria-invalid={nameError ? 'true' : undefined} aria-describedby="rn-help{nameError ? ' rn-err' : ''}" />
      {#if nameError}<p id="rn-err" role="alert" class="text-destructive text-xs">{nameError}</p>{/if}
      <p id="rn-help" class="text-muted-foreground text-xs">{C.renameHelp}</p>
    </div>
    <ContraField cls={acct.class} {on} {lock} disabled={busy || refused} onchange={(v) => (on = v)} />
    <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt class="text-muted-foreground">Number</dt><dd class="m-0 font-mono">{acct.number}</dd>
      {#if up}<dt class="text-muted-foreground">Under</dt><dd class="m-0">{up.number} {up.name}</dd>{/if}
    </dl>
    {#if acct.taxTag}<p class="text-muted-foreground flex items-center gap-1.5 text-xs"><Icon name="lock" class="size-3.5" />{C.taxReadOnly(tagName(acct.taxTag) ?? '')}</p>{/if}
  </form>
  {#snippet footer()}
    {#if refused}
      <button type="button" class="{btn} bg-primary text-primary-foreground focus-visible:ring-offset-2" onclick={onclose}>{C.close}</button>
    {:else}
      <button type="button" disabled={busy} class="{btn} hover:bg-accent" onclick={onclose}>{C.cancel}</button>
      <button type="submit" form="cat-edit-form" disabled={busy} aria-busy={busy ? 'true' : undefined} class="{btn} bg-primary text-primary-foreground focus-visible:ring-offset-2">{busy ? K.saving : K.save}</button>
    {/if}
  {/snippet}
</Frame>
