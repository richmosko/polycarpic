<script lang="ts">
  // Add a category (the Add states of categories.html). One POST; the server picks the number. The tax treatment is fixed at INSERT, so the dialog says so.
  import { invalidateAll } from '$app/navigation';
  import Icon from '../shell/Icon.svelte';
  import Frame from '../connections/Frame.svelte';
  import { addCategory, type CategoryAnswer } from './api';
  import { CAT_COPY as C, GROUP_NAMES, tagGloss, tagName } from './copy';
  import CategoryPicker, { type PickerItem } from './CategoryPicker.svelte';
  import type { CategoryAccount, CategoryList } from './types';
  import { nameFault, startingTag, tagsFor } from './view';

  let {
    entity,
    list,
    parentId,
    returnFocus,
    onadded,
    onclose,
  }: {
    entity: { id: string; name: string };
    list: CategoryList;
    /** The group or category whose Add category was pressed; null when the page button opened it (starts on 7000). */
    parentId: string | null;
    returnFocus: () => HTMLElement | null;
    onadded: (text: string, id: string) => void;
    onclose: () => void;
  } = $props();

  // Fixed at opening.
  // svelte-ignore state_referenced_locally
  const where = entity;
  // svelte-ignore state_referenced_locally
  const all = list;
  const parents = all.accounts.filter((a) => a.canParent || a.isGroup);
  const living = parents.find((a) => a.isGroup && a.group === 'living_expense');
  // svelte-ignore state_referenced_locally
  let under = $state<string | null>(parentId ?? living?.id ?? null);
  const parent = $derived(all.accounts.find((a) => a.id === under) ?? null);
  const pathOf = (a: CategoryAccount) => GROUP_NAMES[a.group] ?? '';
  const items: PickerItem[] = parents.map((a) => ({ id: a.id, number: a.number, name: a.name, path: a.isGroup ? undefined : pathOf(a), tag: a.taxTag }));

  let name = $state('');
  let tag = $state<string | null>(null);
  let nameError = $state<string | null>(null);
  let notAdded = $state<string | null>(null);
  let closedOut = $state(false);
  let busy = $state(false);
  let box = $state<HTMLElement | null>(null);

  const offered = $derived(parent ? tagsFor(all.tags, parent.group) : []);
  // Choosing a different parent restarts the treatment: its parent's, or the group's only one.
  $effect(() => {
    tag = parent ? startingTag(parent, all.tags) : null;
  });
  const groupLabel = $derived(parent ? (GROUP_NAMES[parent.group] ?? '') : '');
  const faults = { empty: C.nameEmpty, long: C.nameLong, chars: C.nameChars } as const;

  function refuse(a: Extract<CategoryAnswer, { ok: false }>) {
    if (a.code === 'sign_in') return location.assign('/sign-in');
    if (a.code === 'not_found') closedOut = true;
    else if (a.code === 'duplicate') {
      const want = name.trim().toLowerCase();
      const same = all.accounts.find((x) => x.group === parent?.group && x.name.toLowerCase() === want);
      const up = same ? all.accounts.find((x) => x.id === same.parentId) : parent;
      nameError = C.nameTaken(same?.number ?? '', same?.name ?? name.trim(), up?.number ?? '', up?.name ?? '');
    }
    else if (a.code === 'bad_name') nameError = C.nameChars;
    else if (a.code === 'range_full') notAdded = C.rangeFull(`${parent?.number ?? ''} ${parent?.name ?? ''}`);
    else if (a.code === 'bad_parent') notAdded = C.badParent;
    else if (a.code === 'bad_tag') notAdded = C.badTag(groupLabel);
    else notAdded = C.badParent;
    queueMicrotask(() => box?.focus());
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy || !parent || !tag) return;
    nameError = notAdded = null;
    const f = nameFault(name);
    if (f) {
      nameError = faults[f];
      document.getElementById('cat-name')?.focus();
      return;
    }
    busy = true;
    const a = await addCategory(where.id, { parentId: parent.id, name: name.normalize('NFC').trim(), taxTag: tag });
    busy = false;
    if (!a.ok) return refuse(a);
    await invalidateAll();
    onadded(C.added(a.number, name.trim(), parent.name), a.id);
    onclose();
  }

  const field = 'border-input bg-card text-foreground focus-visible:ring-ring aria-invalid:border-destructive w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50';
  const btn = 'rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50';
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
        <CategoryPicker id="cat-under" label={C.underLabel} {items} value={under} onchoose={(v) => (under = v)} disabled={busy} />
        <p class="text-muted-foreground text-xs">{C.underHelp}</p>
      </div>
      <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" disabled={busy}>
        <legend class="font-medium">Tax treatment</legend>
        <p class="bg-muted text-muted-foreground flex items-start gap-1.5 rounded-md px-3 py-2 text-xs"><Icon name="lock" class="mt-0.5 size-3.5 shrink-0" /><span><strong>{C.taxLocked}</strong>{C.taxLockedRest}</span></p>
        {#if parent}
          {#if offered.length === 1}
            <div class="border-border rounded-md border px-3 py-2">
              <p class="m-0 text-sm font-semibold">{tagName(offered[0]!.code)}</p>
              <p class="text-muted-foreground m-0 text-xs">{tagGloss(offered[0]!.code)}</p>
              <p class="text-muted-foreground m-0 mt-1 text-xs">{C.taxOnly(groupLabel)}</p>
            </div>
          {:else}
            <p class="text-muted-foreground text-xs">{C.taxFits(groupLabel)}{#if parent.taxTag && !parent.isGroup} {C.taxStart}{/if}</p>
            {#each offered as t (t.code)}
              <label class="border-border has-[:checked]:border-primary flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2">
                <input type="radio" name="cat-tag" value={t.code} bind:group={tag} class="mt-1" />
                <span><span class="block text-sm font-medium">{tagName(t.code)}</span><span class="text-muted-foreground block text-xs">{tagGloss(t.code)}</span></span>
              </label>
            {/each}
          {/if}
        {/if}
      </fieldset>
      {#if parent}<div class="flex flex-col gap-1"><span class="font-medium">Number</span><p class="text-muted-foreground m-0 text-xs">{C.numberLine(`${parent.number} ${parent.name}`)}</p></div>{/if}
    </form>
  {/if}
  {#snippet footer()}
    {#if closedOut}
      <button type="button" class="{btn} hover:bg-accent" onclick={onclose}>{C.close}</button>
    {:else}
      {#if !tag}<span class="text-muted-foreground mr-auto text-xs">{C.taxChoose}</span>{/if}
      <button type="button" disabled={busy} class="{btn} hover:bg-accent" onclick={onclose}>{C.cancel}</button>
      <button type="submit" form="cat-add-form" disabled={busy || !tag || !parent} aria-busy={busy ? 'true' : undefined} class="{btn} bg-primary text-primary-foreground focus-visible:ring-offset-2">{busy ? C.saving : C.submit}</button>
    {/if}
  {/snippet}
</Frame>
