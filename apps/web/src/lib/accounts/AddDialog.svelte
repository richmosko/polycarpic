<script lang="ts">
  // Add an account (chart-of-accounts.html, its add states). One control everywhere. Where the place can hold an
  // institution's account the first field asks whether it is held at one: Yes goes on to the custodial dialog (the page swaps it in), No is this form.
  import { invalidateAll } from '$app/navigation';
  import Icon from '../shell/Icon.svelte';
  import Frame from '../connections/Frame.svelte';
  import { createAccount, type AccountAnswer } from './api';
  import { ACCT_COPY as C, CONTRA_COPY as K, tagGloss, tagName } from './copy';
  import { chartParents, placeIn } from './picker';
  import ContraField from './ContraField.svelte';
  import { COUNTS_COPY, HELD_COPY, NATURE_NAMES } from './copy-manage';
  import CategoryPicker, { type PickerItem } from './CategoryPicker.svelte';
  import type { CategoryAccount, CategoryList, CustodialType } from './types';
  import { countsFor, heldTypes, nameFault, pathOf, startingTag, tagsFor, underCandidates } from './view';

  let {
    entity,
    list,
    parentId,
    returnFocus,
    onadded,
    oncustodial,
    onclose,
  }: {
    entity: { id: string; name: string };
    list: CategoryList;
    /** The row whose Add account was pressed; null when the page button opened it (Under starts empty). */
    parentId: string | null;
    returnFocus: () => HTMLElement | null;
    onadded: (text: string, id: string) => void;
    /** Yes then Continue: the page replaces this dialog with New custodial account, offering these types. */
    oncustodial: (types: CustodialType[], row: CategoryAccount | null) => void;
    onclose: () => void;
  } = $props();

  // Fixed at opening.
  // svelte-ignore state_referenced_locally
  const where = entity;
  // svelte-ignore state_referenced_locally
  const all = list;
  // svelte-ignore state_referenced_locally
  const start = parentId ? (all.accounts.find((a) => a.id === parentId) ?? null) : null;
  const types = heldTypes(all, start);
  const asked = types.length > 0;
  const parents = underCandidates(all);
  let held = $state<'yes' | 'no' | null>(asked ? (start?.add?.preselect === 'custodial' ? 'yes' : start?.add?.preselect === 'ledger' ? 'no' : null) : 'no');
  let under = $state<string | null>(start?.id ?? null);
  const parent = $derived(all.accounts.find((a) => a.id === under) ?? null);
  const items: PickerItem[] = parents.map((a) => ({ id: a.id, number: a.number, name: a.name, path: pathOf(all, a) || undefined, tag: a.taxTag, contra: a.contra ? { side: a.normalSide, cls: a.class } : null, parentId: a.parentId, ...placeIn(all.accounts, a) }));

  let name = $state('');
  let tag = $state<string | null>(null);
  let nameError = $state<string | null>(null);
  let notAdded = $state<string | null>(null);
  let closedOut = $state(false);
  let busy = $state(false);
  let box = $state<HTMLElement | null>(null);

  const needsTag = $derived(parent !== null && parent.group !== '');
  const offered = $derived(needsTag && parent ? tagsFor(all.tags, parent.group) : []);
  // Choosing a different parent restarts the treatment: its parent's, or the group's only one.
  $effect(() => {
    tag = needsTag && parent ? startingTag(parent, all.tags) : null;
  });
  // The contra switch (POLY-215): off to start; under a contra account it is on and locked, and leaving one releases it, off.
  let chosen = $state(false);
  $effect(() => {
    if (parent?.contra) chosen = false;
  });
  const contra = $derived(parent?.contra ? true : chosen);
  const contraLock = $derived(parent?.contra ? { lead: K.underContraLead(parent.number), rest: K.underContraRest } : null);
  // The group's stored name: a Corporation's 5000 reads Operating expenses (POLY-209).
  const groupLabel = $derived(((g) => (g ? `${g.number} ${g.name}` : ''))(parent ? all.accounts.find((a) => a.isGroup && a.group === parent.group) : undefined));
  const faults = { empty: C.nameEmpty, long: C.nameLong, chars: C.nameChars } as const;
  const counts = $derived(countsFor(parent));
  const ready = $derived(parent !== null && (!needsTag || tag !== null));
  const num = start?.number ?? '';
  const cardHelp = num === '2000' || num === '2100';

  function refuse(a: Extract<AccountAnswer, { ok: false }>) {
    if (a.code === 'sign_in') return location.assign('/sign-in');
    if (a.code === 'not_found') closedOut = true;
    else if (a.code === 'duplicate') {
      const want = name.trim().toLowerCase();
      const same = all.accounts.find((x) => x.parentId === parent?.id && x.name.toLowerCase() === want);
      nameError = C.nameTaken(same?.number ?? '', same?.name ?? name.trim(), parent?.number ?? '', parent?.name ?? '');
    } else if (a.code === 'bad_name') nameError = C.nameChars;
    else if (a.code === 'reserved_name') nameError = C.nameReserved(name);
    else if (a.code === 'too_deep') notAdded = C.tooDeep(`${parent?.number ?? ''} ${parent?.name ?? ''}`);
    else if (a.code === 'range_full') notAdded = C.rangeFull(`${parent?.number ?? ''} ${parent?.name ?? ''}`);
    else if (a.code === 'bad_tag') notAdded = C.badTag(groupLabel);
    else notAdded = C.badParent;
    queueMicrotask(() => box?.focus());
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (held === 'yes') return oncustodial(types, start);
    if (busy || !parent || !ready) return;
    nameError = notAdded = null;
    const f = nameFault(name);
    if (f) {
      nameError = faults[f];
      document.getElementById('cat-name')?.focus();
      return;
    }
    busy = true;
    const a = await createAccount(where.id, { parentId: parent.id, name: name.normalize('NFC').trim(), ...(needsTag && tag ? { taxTag: tag } : {}), contra });
    busy = false;
    if (!a.ok) return refuse(a);
    await invalidateAll();
    onadded(C.added(a.number, name.trim(), parent.name), a.id);
    onclose();
  }

  const field = 'border-input bg-card text-foreground focus-visible:ring-ring aria-invalid:border-destructive w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50';
  const btn = 'rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50';
  const card = 'border-border has-[:checked]:border-primary flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2';
</script>

<Frame title={C.addTitle} wide busy={busy} {returnFocus} {onclose}>
  <p class="text-muted-foreground mb-3 text-sm">{C.addSub(where.name)}</p>
  {#if closedOut}
    <div bind:this={box} role="alert" tabindex="-1" class="border-border flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px] outline-none">
      <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
      <p class="m-0"><strong>{C.notAdded}</strong> {C.forbidden(where.name)}</p>
    </div>
  {:else}
    <form id="cat-add-form" method="post" novalidate onsubmit={submit} class="flex flex-col gap-4">
      {#if asked}
        <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" disabled={busy}>
          <legend class="font-medium">{HELD_COPY.question}</legend>
          {#if cardHelp}<p class="text-muted-foreground m-0 text-xs">{HELD_COPY.cardHelp}</p>{/if}
          {#if num === '1400'}<p class="text-muted-foreground m-0 text-xs">{HELD_COPY.walletHelp}</p>{/if}
          <label class={card}>
            <input type="radio" name="held" value="yes" bind:group={held} class="mt-1" />
            <span><span class="block text-sm font-medium">{HELD_COPY.yes}</span><span class="text-muted-foreground block text-xs">{HELD_COPY.yesBody}</span></span>
          </label>
          <label class={card}>
            <input type="radio" name="held" value="no" bind:group={held} class="mt-1" />
            <span><span class="block text-sm font-medium">{HELD_COPY.no}</span><span class="text-muted-foreground block text-xs">{HELD_COPY.noBody}</span></span>
          </label>
          <p class="border-border m-0 flex items-start gap-2 rounded-md border px-3 py-2 text-[13px]"><Icon name="info" class="mt-0.5 size-4 shrink-0" /><span><strong>{HELD_COPY.loanLead}</strong>{HELD_COPY.loanRest}</span></p>
          {#if held === 'yes'}<p class="text-muted-foreground m-0 text-xs">{HELD_COPY.next}</p>{/if}
        </fieldset>
      {/if}
      {#if held === 'no'}
        {#if notAdded}
          <div bind:this={box} role="alert" tabindex="-1" class="border-border flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px] outline-none">
            <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
            <p class="m-0"><strong>{C.notAdded}</strong> {notAdded}</p>
          </div>
        {/if}
        <div class="flex flex-col gap-1">
          <label for="cat-name" class="font-medium">{C.nameLabel}</label>
          <!-- No maxlength: the limit comes back as the field error, never as a silent cut. -->
          <input id="cat-name" class={field} type="text" autocomplete="off" bind:value={name} oninput={() => (nameError = null)} disabled={busy} aria-invalid={nameError ? 'true' : undefined} aria-describedby={nameError ? 'cat-name-err' : undefined} />
          {#if nameError}<p id="cat-name-err" role="alert" class="text-destructive text-xs">{nameError}</p>{/if}
        </div>
        <div class="flex flex-col gap-1">
          <span id="cat-under-label" class="font-medium">{C.underLabel}</span>
          <CategoryPicker id="cat-under" label={C.underLabel} listLabel={C.pickerLabel} {items} parents={chartParents(all.accounts)} value={under} onchoose={(v) => (under = v)} disabled={busy} placeholder={C.underPlaceholder} inline />
          <p class="text-muted-foreground text-xs">{C.underHelp}</p>
          {#if counts}
            <p class="text-muted-foreground m-0 flex items-start gap-1.5 text-xs" data-testid="counts-line">
              <Icon name="info" class="mt-0.5 size-3.5 shrink-0" />
              {#if counts.kind === 'allocation'}{COUNTS_COPY.allocation(NATURE_NAMES[counts.nature] ?? counts.nature)}{:else if counts.kind === 'outside'}{COUNTS_COPY.outside}{:else if counts.kind === 'liability'}{COUNTS_COPY.liability}{:else}{COUNTS_COPY.equity}{/if}
            </p>
          {/if}
        </div>
        <ContraField cls={parent?.class ?? null} on={contra} lock={contraLock} disabled={busy} onchange={(v) => (chosen = v)} />
        {#if needsTag}
          <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" disabled={busy}>
            <legend class="font-medium">{C.taxLabel}</legend>
            <p class="text-muted-foreground m-0 text-xs">{C.taxWords}</p>
            <p class="bg-muted text-muted-foreground flex items-start gap-1.5 rounded-md px-3 py-2 text-xs"><Icon name="lock" class="mt-0.5 size-3.5 shrink-0" /><span><strong>{C.taxLocked}</strong>{C.taxLockedRest}</span></p>
            {#if offered.length === 1}
              <div class="border-border rounded-md border px-3 py-2">
                <p class="m-0 text-sm font-semibold">{tagName(offered[0]!.code)}</p>
                <p class="text-muted-foreground m-0 text-xs">{tagGloss(offered[0]!.code)}</p>
                <p class="text-muted-foreground m-0 mt-1 text-xs">{C.taxOnly(groupLabel)}</p>
              </div>
            {:else}
              <p class="text-muted-foreground text-xs">{C.taxFits(groupLabel)}{#if parent?.taxTag && !parent.isGroup}{' '}{C.taxStart}{/if}</p>
              {#each offered as t (t.code)}
                <label class={card}>
                  <input type="radio" name="cat-tag" value={t.code} bind:group={tag} class="mt-1" />
                  <span><span class="block text-sm font-medium">{tagName(t.code)}</span><span class="text-muted-foreground block text-xs">{tagGloss(t.code)}</span></span>
                </label>
              {/each}
            {/if}
          </fieldset>
        {/if}
        {#if parent}<div class="flex flex-col gap-1"><span class="font-medium">{C.numberLabel}</span><p class="text-muted-foreground m-0 text-xs">{C.numberLine(parent.number)}{needsTag ? '' : C.numberZero}</p></div>{/if}
      {/if}
    </form>
  {/if}
  {#snippet footer()}
    {#if closedOut}
      <button type="button" class="{btn} hover:bg-accent" onclick={onclose}>{C.close}</button>
    {:else}
      {#if held === null}<span class="text-muted-foreground mr-auto text-xs">{HELD_COPY.choose}</span>
      {:else if held === 'no' && !parent}<span class="text-muted-foreground mr-auto text-xs">{C.underChoose}</span>
      {:else if held === 'no' && needsTag && !tag}<span class="text-muted-foreground mr-auto text-xs">{C.taxChoose}</span>{/if}
      <button type="button" disabled={busy} class="{btn} hover:bg-accent" onclick={onclose}>{C.cancel}</button>
      <button type="submit" form="cat-add-form" disabled={busy || held === null || (held === 'no' && !ready)} aria-busy={busy ? 'true' : undefined} class="{btn} bg-primary text-primary-foreground focus-visible:ring-offset-2">{asked && held !== 'no' ? HELD_COPY.continue : busy ? C.saving : C.submit}</button>
    {/if}
  {/snippet}
</Frame>
