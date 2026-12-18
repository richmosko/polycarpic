<script lang="ts">
  // Change accounts… on an existing connection (DESIGN 5.19 #change-accounts, #change-create): the same cards as New connection's second step, on
  // what was saved. The server refuses a viewer; the page does not draw the control for one (seceng N28: mapping stays open on an unlinked connection too).
  // A choice that opens a feed needs a Feed start, and opening or ending one asks for Confirm it's you once for the whole save (POLY-220 §2); a card
  // that adds an account is created first and then linked. Only the changed cards are sent; a refused one says why on its card, the rest are saved.
  import ConfirmItsYou from '../second-step/ConfirmItsYou.svelte';
  import SecondStepSetup from '../second-step/SecondStepSetup.svelte';
  import { warnFields } from '../custodial/create';
  import { CHANGE_LEAD, maskOf, SAVE_FAILED } from './copy';
  import { FEED_FIELD } from './feed-start';
  import Icon from '../shell/Icon.svelte';
  import Frame from './Frame.svelte';
  import MapRows from './MapRows.svelte';
  import { blockOf, CREATE, footerCount, initCards, MAP_MFA, needOf, partialBox, saveCheckAction, saveNote, sentStart, type Refusal } from './map-cards';
  import { saveCards, type CardPlan } from './map-requests';
  import type { Connection, MappedAccount, Target } from './types';

  type SecondStep = { on: boolean; hasPassword: boolean; hasApp: boolean; hasPasskey: boolean; resume: unknown };
  let {
    c,
    entity,
    entityName,
    targets,
    secondStep = null,
    returnFocus,
    onsaved,
    onclose,
  }: { c: Connection; entity: string; entityName: string; targets: Target[]; secondStep?: SecondStep | null; returnFocus: () => HTMLElement | null; onsaved: () => void; onclose: () => void } = $props();

  // svelte-ignore state_referenced_locally
  const fixed = c;
  // svelte-ignore state_referenced_locally
  const opening = targets;
  const today = new Date().toISOString().slice(0, 10);
  const historyDays = fixed.historyDays ?? null;
  /** A card starts on what was saved; one tracked with no custodial account yet starts by the preselection. */
  const initial = (a: MappedAccount): string | null => (a.tracked ? a.custodialAccountId : '');
  let cards = $state(initCards(fixed.accounts, opening, historyDays, today, fixed.providerName, initial));
  let saved = $state<Record<string, { name: string; mask: string | null; added: boolean; feedStart: string | null }>>({});
  let refusals = $state<Record<string, Refusal>>({});
  let refusedDays = $state<Record<string, string>>({});
  let busy = $state(false);
  let error = $state(false);
  let tried = $state(false);
  let step = $state<'edit' | 'check' | 'setup'>('edit');
  let asking = $state('');
  let warnedAt = 0;

  const target = (id: string) => targets.find((t) => t.id === id);
  /** The custodial account a card now points at: a created account's id once added, null for Not tracked or Create not yet added. */
  const chosen = (a: MappedAccount) => {
    const k = cards[a.id]!;
    return k.choice === CREATE ? (k.createdId ?? CREATE) : k.choice || null;
  };
  const changed = (a: MappedAccount) => chosen(a) !== (a.tracked ? a.custodialAccountId : null) || (a.tracked && a.custodialAccountId === null && chosen(a) === null);
  const ending = (a: MappedAccount) => {
    const t = a.tracked && a.custodialAccountId ? target(a.custodialAccountId) : undefined;
    const others = fixed.accounts.some((o) => o.id !== a.id && o.tracked && o.custodialAccountId === a.custodialAccountId && chosen(o) === a.custodialAccountId);
    return t?.feed?.openStart && !others && chosen(a) !== a.custodialAccountId ? t : null;
  };
  const pending = $derived(fixed.accounts.filter((a) => !saved[a.id] && changed(a)));
  const needs = $derived(pending.map((a) => needOf(a.id, cards[a.id]!, targets, false, a.name)));
  const adds = $derived(needs.filter((n) => n.adds).length);
  const feeds = $derived(needs.filter((n) => n.opens).length);
  const endsFeed = $derived(pending.some((a) => ending(a)));
  const tracked = $derived(Object.values(cards).filter((k) => k.choice !== '').length);
  const hint = $derived(tried ? blockOf(needs, cards, { historyDays, today, refusedDays }) : '');
  const partial = $derived((Object.keys(saved).length > 0 || Object.keys(refusals).length > 0) && pending.length > 0);
  const stepUpLine = $derived(feeds > 0 ? MAP_MFA : endsFeed ? FEED_FIELD.endStepUpLine : '');

  async function save(checked = false, e?: MouseEvent) {
    if (busy || (e && e.detail >= 2 && Date.now() - warnedAt < 600)) return;
    tried = true;
    if (blockOf(needs, cards, { historyDays, today, refusedDays })) return;
    const warn = needs.filter((n) => n.adds && warnFields(cards[n.id]!.create).length > 0 && !cards[n.id]!.warned?.length);
    if (warn.length) {
      for (const n of warn) Object.assign(cards[n.id]!, { warned: warnFields(cards[n.id]!.create), open: true });
      warnedAt = Date.now();
      return;
    }
    if (Date.now() - warnedAt < 600) return;
    if (pending.length === 0) return onclose();
    if (!checked) {
      const end = pending.map(ending).find((t) => t);
      asking = feeds > 0 || adds > 0 ? saveCheckAction(adds, feeds) : end ? FEED_FIELD.endStepUpAction(end.name) : 'Saving these changes';
    }
    const plans: CardPlan[] = needs.map((n) => {
      const k = cards[n.id]!;
      return { id: n.id, choice: k.choice, create: k.create, ...(k.createdId ? { createdId: k.createdId } : {}), ...(n.opens ? { feedStart: sentStart(k, historyDays, today) } : {}), name: n.name };
    });
    busy = true;
    error = false;
    for (const n of needs) delete refusals[n.id];
    const run = await saveCards(entity, entityName, plans);
    busy = false;
    for (const [id, cid] of Object.entries(run.created)) cards[id]!.createdId = cid;
    for (const [id, o] of Object.entries(run.outcomes)) {
      const k = cards[id]!;
      if (o.status === 'saved') {
        const t = target(k.choice);
        saved[id] = o.custodialId === null ? { name: '', mask: null, added: false, feedStart: null } : { name: t?.name ?? k.create.name.trim(), mask: t ? t.mask : k.create.numberLast4 ? maskOf(k.create.numberLast4) : null, added: o.added, feedStart: o.feedStart };
      } else {
        refusals[id] = o.refusal;
        if (o.refusal.kind === 'hand_entry_after') refusedDays[id] = o.refusal.date;
      }
    }
    onsaved();
    if (run.stepUp) {
      if (checked || !secondStep) error = true;
      else step = secondStep.on ? 'check' : 'setup';
      return;
    }
    if (pending.length === 0) onclose();
  }
  const note = $derived(saveNote(adds, feeds));
  const btnText = 'hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none';
  const btnMain = 'bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:opacity-50';
  const first = (node: HTMLElement) => node.focus();
</script>

{#if step === 'check' && secondStep}
  <ConfirmItsYou
    action={asking}
    confirmLabel="Save"
    hasPassword={secondStep.hasPassword}
    hasApp={secondStep.hasApp}
    hasPasskey={secondStep.hasPasskey}
    {returnFocus}
    returnTo={{ key: 'connect', entity }}
    comeBack="You come back to Connections to save"
    onconfirmed={() => {
      step = 'edit';
      void save(true);
    }}
    onclose={() => (step = 'edit')}
  />
{:else if step === 'setup' && secondStep}
  <SecondStepSetup
    resume={secondStep.resume as never}
    hasPassword={secondStep.hasPassword}
    onfinish={() => {
      step = 'edit';
      void save(true);
    }}
    onclose={() => (step = 'edit')}
  />
{:else}
  <Frame title="Change where {fixed.providerName}’s accounts go" wide {busy} {returnFocus} {onclose}>
    <p class="text-muted-foreground mb-4 text-[13px]">{CHANGE_LEAD}</p>
    {#if partial}
      {@const done = Object.values(saved).filter((v) => v.name).length}
      {@const box = partialBox(done, done + pending.length)}
      <div role="alert" tabindex="-1" use:first class="mb-4 grid grid-cols-[24px_1fr] gap-x-2.5 gap-y-1 rounded-lg border px-4 py-3.5 outline-none [border-color:color-mix(in_srgb,var(--destructive)_40%,var(--card))] [background:color-mix(in_srgb,var(--destructive)_6%,var(--card))]">
        <Icon name="circle-x" class="text-destructive mt-0.5 size-5" />
        <p class="m-0 text-[15px] font-semibold">{box.title}</p>
        <p class="col-start-2 m-0">{box.body}</p>
      </div>
    {/if}
    <MapRows provider={fixed.providerName} entity={entityName} accounts={fixed.accounts} {targets} bind:cards {historyDays} {today} {refusals} {refusedDays} {saved} arriving={Object.fromEntries(Object.entries(saved).flatMap(([id, v]) => (v.feedStart ? [[id, v.feedStart]] : [])))} {tried} disabled={busy} />
    {#if !partial && (adds > 0 || feeds > 0)}
      <p class="text-muted-foreground mt-1 mb-0 flex items-start gap-1.5 text-[13px]"><Icon name="info" class="mt-0.5 size-3.5 flex-none" /><span><strong class="text-foreground font-semibold">{note.strong}</strong>{note.rest}</span></p>
    {/if}
    {#if stepUpLine}<p class="text-muted-foreground mt-1.5 mb-0 flex items-center gap-1.5 text-[13px]"><Icon name="shield" class="size-3.5 flex-none" />{stepUpLine}</p>{/if}
    {#if error}
      <div role="alert" class="border-border mt-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]">
        <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
        <div><p class="m-0 font-semibold">{SAVE_FAILED.change.title}</p><p class="text-muted-foreground m-0">{SAVE_FAILED.change.body}</p></div>
      </div>
    {/if}
    {#snippet footer()}
      <span class="text-muted-foreground mr-auto text-[13px]">{footerCount(tracked, fixed.accounts.length, adds, partial ? pending.length : null)}</span>
      {#if hint}<span class="text-muted-foreground min-w-0 flex-[1_1_16rem] text-[13px]" id="change-hint">{hint}</span>{/if}
      <span class="ml-auto flex flex-none justify-end gap-2">
      <button type="button" class={btnText} onclick={onclose}>{partial ? 'Close' : 'Cancel'}</button>
      <button type="button" aria-disabled={busy || hint ? 'true' : undefined} aria-describedby={hint ? 'change-hint' : undefined} class={btnMain} onclick={(e) => void save(false, e)}>Save</button>
      </span>
    {/snippet}
  </Frame>
{/if}
