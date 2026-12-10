<script lang="ts">
  // New custodial account (custodial-accounts.html #create and its states). One POST to the existing API; the values go nowhere else:
  // never a URL, never a log line (SECURITY C-33). R-41 outcome B: a run of 7 or more digits in the name or institution asks "Save anyway" once.
  import { invalidateAll } from '$app/navigation';
  import { send } from '../entities/api';
  import Modal from '../entities/Modal.svelte';
  import Icon from '../shell/Icon.svelte';
  import { ACCOUNT_TYPE_OPTIONS, CREATE_COPY as C, bodyOf, check, numberWarnings, type Field, type Values } from './create';

  let {
    entity,
    returnFocus,
    onadded,
    onclose,
  }: {
    entity: { id: string; name: string };
    returnFocus: () => HTMLElement | null;
    /** The account was made and the page read again; the new account's name. */
    onadded: (name: string) => void;
    onclose: () => void;
  } = $props();

  // Fixed at opening.
  // svelte-ignore state_referenced_locally
  const where = entity;
  let v = $state<Values>({ name: '', institution: '', accountType: '', numberLast4: '' });
  let errors = $state<Partial<Record<Field, string>>>({});
  let warned = $state<Partial<Record<'name' | 'institution', string>>>({});
  let busy = $state(false);
  let refusal = $state<'refused' | 'failed' | null>(null);
  let box = $state<HTMLElement | null>(null);

  const ids: Record<Field, string> = { name: 'na-name', institution: 'na-inst', accountType: 'na-type', numberLast4: 'na-last4' };
  const order: Field[] = ['name', 'institution', 'accountType', 'numberLast4'];
  const shown = (f: Field) => errors[f] ?? (f === 'name' || f === 'institution' ? warned[f] : undefined);
  const edit = (f: Field) => {
    // A message clears once its field is changed; a warning asked about the old text, so it is asked again.
    delete errors[f];
    warned = {};
    refusal = null;
  };
  const focusFirst = (fields: Field[]) => document.getElementById(ids[fields[0]!])?.focus();

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    refusal = null;
    errors = check(v);
    const bad = order.filter((f) => errors[f]);
    if (bad.length) return focusFirst(bad);
    // Asked once per text: confirming sends, and nothing is sent twice.
    if (Object.keys(warned).length === 0) {
      const w = numberWarnings(v, where.name);
      if (Object.keys(w).length) {
        warned = w;
        return focusFirst(order.filter((f) => f === 'name' || f === 'institution').filter((f) => w[f as 'name' | 'institution']));
      }
    }
    busy = true;
    const answer = await send('POST', `/api/v1/entities/${encodeURIComponent(where.id)}/custodial-accounts`, bodyOf(v));
    if (answer.status === 401) return location.assign('/sign-in');
    if (answer.status === 201) {
      await invalidateAll();
      busy = false;
      onadded(v.name.trim());
      onclose();
      return;
    }
    busy = false;
    refusal = answer.status === 404 ? 'refused' : 'failed';
    queueMicrotask(() => box?.focus());
  }

  const field = 'border-input bg-card text-foreground focus-visible:ring-ring aria-invalid:border-destructive w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50';
  const help = 'text-muted-foreground text-xs';
</script>

{#snippet err(f: Field)}
  {#if shown(f)}<p id="{ids[f]}-err" class="text-destructive text-xs">{shown(f)}</p>{/if}
{/snippet}

<Modal title={C.title} subtitle={C.subtitle(where.name)} {returnFocus} {onclose}>
  <form method="post" novalidate onsubmit={submit} class="flex flex-col gap-4">
    {#if refusal}
      <div bind:this={box} role="alert" tabindex="-1" class="border-border flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px] outline-none">
        <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
        <div>
          <p class="m-0 font-semibold">{refusal === 'refused' ? C.refused.title(where.name) : C.failed.title}</p>
          <p class="text-muted-foreground m-0">{refusal === 'refused' ? C.refused.body : C.failed.body}</p>
        </div>
      </div>
    {/if}
    <div class="flex flex-col gap-1">
      <label for={ids.name} class="font-medium">{C.labels.name}</label>
      <input id={ids.name} class={field} type="text" autocomplete="off" bind:value={v.name} oninput={() => edit('name')} disabled={busy} aria-invalid={shown('name') ? 'true' : undefined} aria-describedby="{ids.name}-help{shown('name') ? ` ${ids.name}-err` : ''}" />
      {@render err('name')}
      <p id="{ids.name}-help" class={help}>{C.help.name(where.name)}</p>
    </div>
    <div class="flex flex-col gap-1">
      <label for={ids.institution} class="font-medium">{C.labels.institution}</label>
      <input id={ids.institution} class={field} type="text" autocomplete="off" bind:value={v.institution} oninput={() => edit('institution')} disabled={busy} aria-invalid={shown('institution') ? 'true' : undefined} aria-describedby="{ids.institution}-help{shown('institution') ? ` ${ids.institution}-err` : ''}" />
      {@render err('institution')}
      <p id="{ids.institution}-help" class={help}>{C.help.institution}</p>
    </div>
    <div class="flex flex-col gap-1">
      <label for={ids.accountType} class="font-medium">{C.labels.accountType}</label>
      <select id={ids.accountType} class={field} bind:value={v.accountType} onchange={() => edit('accountType')} disabled={busy} aria-invalid={shown('accountType') ? 'true' : undefined} aria-describedby="{ids.accountType}-help{shown('accountType') ? ` ${ids.accountType}-err` : ''}">
        <option value="">{C.typePlaceholder}</option>
        {#each ACCOUNT_TYPE_OPTIONS as [value, label] (value)}<option {value}>{label}</option>{/each}
      </select>
      {@render err('accountType')}
      <p id="{ids.accountType}-help" class={help}>{C.help.accountType}</p>
    </div>
    <div class="flex flex-col gap-1">
      <label for={ids.numberLast4} class="font-medium">{C.labels.numberLast4} <span class="text-muted-foreground font-normal">{C.optional}</span></label>
      <!-- No maxlength: a pasted long number is refused with its message, never cut to its first four (SECURITY condition 4). -->
      <input id={ids.numberLast4} class="{field} w-28 font-mono" type="text" spellcheck="false" autocomplete="off" bind:value={v.numberLast4} oninput={() => edit('numberLast4')} disabled={busy} aria-invalid={shown('numberLast4') ? 'true' : undefined} aria-describedby="{ids.numberLast4}-help{shown('numberLast4') ? ` ${ids.numberLast4}-err` : ''}" />
      {@render err('numberLast4')}
      <p id="{ids.numberLast4}-help" class={help}>{C.help.numberLast4}</p>
    </div>
    <div class="flex justify-end gap-2">
      <button type="button" disabled={busy} class="hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50" onclick={onclose}>{C.cancel}</button>
      <button type="submit" disabled={busy} aria-busy={busy ? 'true' : undefined} class="bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-50">{busy ? C.saving : Object.keys(warned).length ? C.confirmAnyway : C.submit}</button>
    </div>
  </form>
</Modal>
