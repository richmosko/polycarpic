<script lang="ts">
  // New entity (DESIGN 5.17, #new-entity). A user with no multi-factor authentication goes through Set up multi-factor authentication
  // first (#setup-first): what they entered stays in this component's state, nowhere else, and is posted once set-up finishes.
  import { Dialog } from 'bits-ui';
  import { tick } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import SecondStepSetup from '../second-step/SecondStepSetup.svelte';
  import Icon from '../shell/Icon.svelte';
  import { send } from './api';
  import { CHOOSE_TYPE, FAILED, TAX_INFO, TYPE_INFO, nameTaken, orderTax, type CreatableType, type TaxClassification } from './copy';
  import TemplateField from './TemplateField.svelte';
  import TemplatePreview, { type PreviewRow } from './TemplatePreview.svelte';
  import { TEMPLATE_NAMES, TPL_COPY, createdToast, ownTemplate, previewSubtitle, readRefusal, refusalText, type Choice, type CopySource, type Template } from './templates';

  let {
    types,
    secondStepOff,
    resume,
    hasPassword,
    resetCodeNeeded,
    returnFocus,
    onclose,
    templates,
    sources,
    preview,
    oncreated,
  }: {
    /** The creatable types and each one's tax classifications, from the server's own lists. */
    types: readonly { type: CreatableType; tax: readonly TaxClassification[] }[];
    secondStepOff: boolean;
    resume: 'password' | 'email_code' | 'factor';
    hasPassword: boolean;
    resetCodeNeeded: boolean;
    returnFocus: () => HTMLElement | null;
    onclose: () => void;
    /** POLY-209: the four built-in templates and the entities whose chart the person may copy. */
    templates: readonly Template[];
    sources: readonly CopySource[];
    /** The rows Preview shows for a choice; null when they can't be read. */
    preview: (c: Choice) => Promise<PreviewRow[] | null>;
    /** After 201: the created toast's words and the new entity's id, for Open its chart. */
    oncreated: (text: string, id: string | null) => void;
  } = $props();

  const taxOf = (t: CreatableType) => orderTax(types.find((x) => x.type === t)?.tax ?? []);

  let name = $state('');
  // No type is chosen at opening: a preselected one would steer people who came to make another (part1-wording.md).
  let type = $state<CreatableType | null>(null);
  let tax = $state<TaxClassification | null>(null);
  const options = $derived(type ? taxOf(type) : []);
  let step = $state<'form' | 'setup'>('form');
  let busy = $state(false);
  let nameError = $state('');
  let error = $state('');
  let nameEl = $state<HTMLInputElement | null>(null);
  let box = $state<HTMLElement | null>(null);

  // The chart template (POLY-209): the type's own is chosen to start; changing Type changes it only until the person picks one.
  let choice = $state<Choice | null>(null);
  let picked = $state(false);
  let refusal = $state('');
  let previewing = $state<{ choice: Choice; opener: HTMLElement } | null>(null);
  function choose(t: CreatableType) {
    if (t === type) return;
    type = t;
    tax = taxOf(t)[0]!;
    if (!picked) choice = { kind: 'template', key: ownTemplate(t, templates) };
  }
  function pickChoice(c: Choice) {
    choice = c;
    picked = true;
    refusal = '';
  }
  const sourceOf = (c: Choice | null) => (c?.kind === 'copy' ? (sources.find((s) => s.id === c.id) ?? null) : null);
  const templateOf = (c: Choice | null) => (c?.kind === 'template' ? (templates.find((t) => t.key === c.key) ?? null) : null);
  const countOf = (body: unknown, key: 'categories' | 'others', fallback: number) => (body && typeof body === 'object' && typeof (body as Record<string, unknown>)[key] === 'number' ? ((body as Record<string, number>)[key] as number) : fallback);
  /** Arrow keys move the choice, as a radio group does: only the checked card is in the tab order. */
  function chooseByKey(e: KeyboardEvent) {
    const move = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!move) return;
    e.preventDefault();
    const cards = Array.from((e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="radio"]'));
    // From the card that has the focus: with nothing chosen there is no checked card to move from.
    const next = (cards.indexOf(e.target as HTMLElement) + move + cards.length) % cards.length;
    choose(types[next]!.type);
    cards[next]?.focus();
  }

  async function create() {
    if (!type || !tax) return;
    busy = true;
    nameError = '';
    error = '';
    refusal = '';
    const sent = name.trim();
    const sentChoice = choice;
    const chart = sentChoice?.kind === 'copy' ? { copyFrom: sentChoice.id } : sentChoice ? { chartTemplate: sentChoice.key } : {};
    const r = await send('POST', '/api/v1/entities', { name: sent, type, taxClassification: tax, ...chart });
    if (r.status === 401) return location.assign('/sign-in');
    if (r.status === 201) {
      const body = r.body as { id?: unknown } | null;
      const src = sourceOf(sentChoice);
      const tpl = templateOf(sentChoice);
      const text = src
        ? createdToast(sent, { source: src, categories: countOf(r.body, 'categories', src.categories), others: countOf(r.body, 'others', src.others) })
        : tpl
          ? createdToast(sent, { template: tpl })
          : '';
      await invalidateAll(); // the card and the switcher entry
      oncreated(text, typeof body?.id === 'string' ? body.id : null);
      onclose();
      return;
    }
    busy = false;
    // A copy refusal: the drawn "Not created" box above the form, the choice kept, nothing created.
    const refused = readRefusal(r.status, r.body);
    if (refused) {
      refusal = refusalText(refused, sourceOf(sentChoice)?.name ?? '');
      await tick();
      box?.focus();
      return;
    }
    if (r.status === 403 && r.code === 'second_step_required') {
      step = 'setup';
      return;
    }
    if (r.status === 409 && r.code === 'name_taken') {
      nameError = nameTaken(sent);
      await tick();
      nameEl?.focus();
    } else error = FAILED;
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy || !type) return;
    if (!name.trim()) {
      const form = e.target as HTMLFormElement;
      name = '';
      await tick();
      form.reportValidity();
      return;
    }
    if (secondStepOff) step = 'setup';
    else await create();
  }

  /** Multi-factor authentication is on: the form comes back as it was, and what it holds is posted. */
  function finished() {
    step = 'form';
    void create();
  }

  const field = 'border-input bg-card text-foreground focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none';
</script>

{#if step === 'setup'}
  <SecondStepSetup
    title="Set up multi-factor authentication first"
    subtitle={`Creating ${name.trim()} makes you its owner. Owners confirm sign-ins with multi-factor authentication, so a stolen password alone can't reach the books.`}
    passwordNote={`Next we email you a code, then you choose an authenticator app or a passkey. When it is on, ${name.trim()} is created with what you entered.`}
    {resume}
    {hasPassword}
    {resetCodeNeeded}
    onfinish={finished}
    {onclose}
  />
{:else}
  <Dialog.Root open={true} onOpenChange={(o) => !o && onclose()}>
    <Dialog.Portal>
      <Dialog.Overlay class="fixed inset-0 z-40 bg-black/40 dark:bg-black/60" />
      <Dialog.Content
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          nameEl?.focus();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          // Set-up replaces this dialog; focus goes back to the page only when the whole flow ends.
          if (step === 'form') returnFocus()?.focus();
        }}
        class="bg-card text-card-foreground dark:border-border fixed top-1/2 left-1/2 z-50 max-h-[calc(100svh-1.5rem)] w-[min(520px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg p-5 shadow-lg md:p-7 dark:border"
      >
        <Dialog.Title class="text-lg font-semibold">New entity</Dialog.Title>
        <Dialog.Description class="text-muted-foreground mb-5 text-[13px]">Each entity keeps its own books. You can share it with others once it exists.</Dialog.Description>
        {#if refusal}
          <div bind:this={box} role="alert" tabindex="-1" class="border-destructive/50 mb-4 rounded-md border bg-[color-mix(in_srgb,var(--destructive)_8%,var(--card))] px-3 py-2.5 text-[13px] outline-none">
            <p class="text-destructive m-0 font-semibold">{TPL_COPY.notCreated}</p>
            <p class="m-0 mt-1">{refusal}</p>
          </div>
        {/if}
        <form onsubmit={submit} class="flex flex-col gap-4">
          <div class="flex flex-col gap-1">
            <label for="ne-name" class="text-[13px] font-medium">Name</label>
            <input id="ne-name" bind:this={nameEl} bind:value={name} oninput={() => (nameError = '')} class="{field} aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive" type="text" maxlength="80" autocomplete="off" required aria-invalid={nameError ? 'true' : undefined} aria-describedby={nameError ? 'ne-err' : undefined} />
            {#if nameError}<p id="ne-err" role="alert" class="text-destructive text-xs">{nameError}</p>{/if}
          </div>
          <div>
            <span class="mb-1.5 block text-[13px] font-medium" aria-hidden="true">Type</span>
            <div role="radiogroup" aria-label="Type" tabindex="-1" onkeydown={chooseByKey} class="grid grid-cols-1 gap-2 md:grid-cols-2">
              {#each types as t, i (t.type)}
                {@const info = TYPE_INFO[t.type]}
                <button
                  type="button"
                  role="radio"
                  aria-checked={type === t.type}
                  tabindex={type === t.type || (type === null && i === 0) ? 0 : -1}
                  onclick={() => choose(t.type)}
                  class="focus-visible:ring-ring flex flex-col gap-0.5 rounded-md border px-3.5 py-2.5 text-left focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none md:last:odd:col-span-2 {type === t.type ? 'border-ring ring-ring ring-1' : 'border-border'}"
                >
                  <span class="flex items-center gap-1.5 text-[15px] font-semibold"><Icon name={info.icon} class="size-3.5 shrink-0" />{info.label}</span>
                  <span class="text-muted-foreground text-[13px]">{info.line}</span>
                </button>
              {/each}
            </div>
          </div>
          {#if type}
            <div class="flex flex-col gap-1">
              <label for="ne-tax" class="text-[13px] font-medium">Tax classification</label>
              <!-- A select has no read-only state of its own: with one classification there is nothing to change. -->
              <select id="ne-tax" bind:value={tax} class="{field} aria-readonly:bg-muted aria-readonly:appearance-none" aria-readonly={options.length === 1 ? 'true' : undefined} aria-describedby="ne-tax-help">
                {#each options as t (t)}<option value={t}>{TAX_INFO[t].label}</option>{/each}
              </select>
              <p id="ne-tax-help" class="text-muted-foreground mt-0.5 text-[13px]">{tax ? TAX_INFO[tax]?.help : ''}</p>
            </div>
            {#if choice}
              <TemplateField {type} {name} {templates} {sources} {choice} onchoose={pickChoice} disabled={busy} onpreview={(opener) => (previewing = { choice: choice!, opener })} />
            {/if}
          {/if}
          <p class="text-muted-foreground text-[13px]">You’ll be its owner and its founder.</p>
          {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}
          {#if !type}<p id="ne-why" class="text-muted-foreground -mb-2 text-right text-xs">{CHOOSE_TYPE}</p>{/if}
          <div class="mt-1 flex justify-end gap-2">
            <button type="button" class="hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none" onclick={onclose}>Cancel</button>
            <button type="submit" aria-disabled={busy || !type ? 'true' : undefined} aria-describedby={type ? undefined : 'ne-why'} class="bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:opacity-50">{busy ? TPL_COPY.creating : 'Create entity'}</button>
          </div>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
  {#if previewing}
    {@const pv = previewing}
    {@const src = sourceOf(pv.choice)}
    {@const tpl = templateOf(pv.choice)}
    <TemplatePreview
      title={src ? TPL_COPY.copyOf(src.name) : pv.choice.kind === 'template' ? `${TEMPLATE_NAMES[pv.choice.key]} template` : ''}
      subtitle={src ? previewSubtitle(name, { source: src }) : tpl ? previewSubtitle(name, { template: tpl }) : ''}
      foot={src ? TPL_COPY.previewFootCopy : TPL_COPY.previewFoot}
      load={() => preview(pv.choice)}
      onback={() => ((previewing = null), pv.opener.focus())}
      onuse={() => (pickChoice(pv.choice), (previewing = null), pv.opener.focus())}
    />
  {/if}
{/if}
