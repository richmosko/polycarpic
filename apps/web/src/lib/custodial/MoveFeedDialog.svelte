<script lang="ts">
  // Move feed start (DESIGN § Custodial accounts and their feeds): the open feed's start, either direction, with a reason, after Confirm it's you when the server asks.
  // The date, the reason and the preview are read live; saving disables itself before any await.
  import Frame from '../connections/Frame.svelte';
  import ConfirmItsYou from '../second-step/ConfirmItsYou.svelte';
  import SecondStepSetup from '../second-step/SecondStepSetup.svelte';
  import Icon from '../shell/Icon.svelte';
  import { longDate } from '../transactions/format';
  import { reasonProblem } from '../journal/adjust';
  import { dayBefore, openRange, providerLabel, type FeedFacts } from './feed';
  import { MOVE_COPY as C, type Side, moveProblem, moveRange, moveRefusal, readPreview, sendMove } from './move';

  type SecondStep = { on: boolean; hasPassword: boolean; hasApp: boolean; hasPasskey: boolean; resume: unknown };
  let {
    entityId,
    custodialId,
    name,
    accountLine,
    feed,
    secondStep = null,
    returnFocus,
    onclose,
    ondone,
  }: {
    entityId: string;
    custodialId: string;
    name: string;
    /** The ledger account, "1100-001 Bank Y checking", under the title. */
    accountLine: string;
    feed: FeedFacts;
    secondStep?: SecondStep | null;
    returnFocus: () => HTMLElement | null;
    onclose: () => void;
    ondone: (r: { feedStart: string; waiting: number } | { unknown: true }) => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const facts = feed;
  const open = $derived(openRange(facts));
  const source = $derived(providerLabel(open?.provider ?? null));
  const today = new Date().toISOString().slice(0, 10);
  const range = $derived(moveRange(facts, today));
  let date = $state('');
  let reason = $state('');
  let tried = $state(false);
  let busy = $state(false);
  let step = $state<'edit' | 'check' | 'setup'>('edit');
  let note = $state<{ text: string; closeOnly: boolean } | null>(null);
  let preview = $state<{ for: string; offered: Side; stopped: Side } | null>(null);
  let working = false;

  const problem = $derived(moveProblem(name, facts, date, today));
  const same = $derived(open !== null && date === open.start);
  const reasonText = $derived(reasonProblem(reason));
  const reasonShown = $derived(reasonText !== null && (reason.trim() !== '' || tried) ? reasonText : null);
  const ready = $derived(date !== '' && problem.kind === 'none' && !same && reasonText === null && !busy && !note?.closeOnly);
  const hint = $derived(date === '' ? C.hints.date : problem.kind !== 'none' ? C.hints.badDate : same ? C.hints.badDate : reasonText !== null ? C.hints.reason : '');

  // One preview request per committed date (spec: the date appears in no log line).
  async function commit() {
    if (date === '' || problem.kind !== 'none' || same) return;
    const asked = date;
    const p = await readPreview(entityId, custodialId, asked);
    if (p && asked === date) preview = { for: asked, ...p };
  }
  const shown = $derived(preview && preview.for === date && problem.kind === 'none' && !same ? preview : null);
  const earlier = $derived(open !== null && date !== '' && date < open.start);

  async function send(checked: boolean) {
    if (working) return;
    tried = true;
    if (!ready && !checked) return;
    working = true;
    busy = true;
    note = null;
    const a = await sendMove(entityId, custodialId, date, reason);
    if (a.status === 401) return location.assign('/sign-in');
    if (a.status === 200) {
      ondone({ feedStart: a.feedStart ?? date, waiting: shown?.offered.count ?? 0 });
      return;
    }
    if (a.status === 403 && a.code === 'step_up_required' && !checked) {
      busy = false;
      working = false;
      step = secondStep && !secondStep.on ? 'setup' : 'check';
      return;
    }
    note = moveRefusal(a.status, a.code, name, a.date);
    busy = false;
    working = false;
  }
</script>

{#if step === 'check' && secondStep}
  <ConfirmItsYou
    action={C.stepUpAction(name, date)}
    confirmLabel="Move feed start"
    hasPassword={secondStep.hasPassword}
    hasApp={secondStep.hasApp}
    hasPasskey={secondStep.hasPasskey}
    {returnFocus}
    returnTo={{ key: 'custodial', entity: entityId }}
    comeBack="You come back to Custodial Accounts to move the feed start"
    onconfirmed={() => {
      step = 'edit';
      void send(true);
    }}
    onclose={() => (step = 'edit')}
  />
{:else if step === 'setup' && secondStep}
  <SecondStepSetup
    resume={secondStep.resume as never}
    hasPassword={secondStep.hasPassword}
    onfinish={() => {
      step = 'edit';
      void send(true);
    }}
    onclose={() => (step = 'edit')}
  />
{:else if open}
  <Frame title={C.title} {busy} {returnFocus} {onclose}>
    <p class="text-muted-foreground mb-4 text-[13px]">{accountLine} · {name}</p>
    {#if note}
      <div role="alert" class="border-border mb-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]">
        <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
        <p class="m-0"><strong>Not moved.</strong> {note.text}</p>
      </div>
    {/if}
    <div class="grid gap-4">
      <div>
        <div class="text-[13px] font-medium">Feed start now</div>
        <div class="font-mono">{longDate(open.start)}</div>
        <div class="text-muted-foreground text-xs">{C.nowHelp(name, facts)}</div>
      </div>
      <div>
        <label for="mv-date" class="text-[13px] font-medium">New feed start</label>
        <input id="mv-date" type="date" class="border-input bg-card focus-visible:ring-ring aria-invalid:border-destructive mt-1 w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none" bind:value={date} min={range.min ?? undefined} max={range.max} disabled={busy || note?.closeOnly} aria-invalid={problem.text ? 'true' : undefined} aria-describedby="mv-date-help{problem.text ? ' mv-date-err' : ''}" onchange={() => void commit()} />
        {#if problem.text}<div class="text-destructive mt-1 text-[13px]" id="mv-date-err">{problem.text}</div>{/if}
        <div class="text-muted-foreground mt-1 text-xs" id="mv-date-help">{C.newHelp(facts)}</div>
      </div>
      <div>
        <label for="mv-reason" class="text-[13px] font-medium">Reason</label>
        <textarea id="mv-reason" rows="2" class="border-input bg-card focus-visible:ring-ring aria-invalid:border-destructive mt-1 w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none" bind:value={reason} disabled={busy || note?.closeOnly} aria-invalid={reasonShown ? 'true' : undefined} aria-describedby="mv-reason-help{reasonShown ? ' mv-reason-err' : ''}"></textarea>
        {#if reasonShown}<div class="text-destructive mt-1 text-[13px]" id="mv-reason-err">{reasonShown}</div>{/if}
        <div class="text-muted-foreground mt-1 text-xs" id="mv-reason-help">{C.reasonHelp}</div>
      </div>
      {#if date !== '' && problem.kind === 'none' && !same}
        <div>
          <div class="text-[13px] font-medium">What changes</div>
          <ul class="m-0 mt-1.5 flex list-none flex-col gap-2 p-0">
            {#if shown && earlier}
              {@const t = shown.offered.count > 0 ? C.offered(shown.offered, source) : C.nothingOffered(source, date, dayBefore(open.start))}
              <li class="grid grid-cols-[20px_1fr] gap-2.5"><Icon name="inbox" class="mt-0.5 size-5" /><span><strong>{t.lead}</strong>{t.rest}</span></li>
            {:else if shown && !earlier && shown.stopped.count > 0}
              {@const t = C.stopped(shown.stopped)}
              <li class="grid grid-cols-[20px_1fr] gap-2.5"><Icon name="eye-off" class="mt-0.5 size-5" /><span><strong>{t.lead}</strong>{t.rest}</span></li>
            {/if}
            <li class="grid grid-cols-[20px_1fr] gap-2.5"><Icon name="pen-line" class="mt-0.5 size-5" /><span>{C.lastHand(dayBefore(date))}</span></li>
            <li class="grid grid-cols-[20px_1fr] gap-2.5"><Icon name="clock" class="mt-0.5 size-5" /><span><strong>{C.kept.lead}</strong>{C.kept.rest}</span></li>
          </ul>
        </div>
      {/if}
    </div>
    <p class="text-muted-foreground mt-3 text-[13px]">{C.stepUpLine}</p>
    {#snippet footer()}
      <span class="text-muted-foreground mr-auto text-[13px]" id="mv-hint">{hint}</span>
      <button type="button" class="hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none" onclick={onclose}>{note?.closeOnly ? 'Close' : 'Cancel'}</button>
      {#if !note?.closeOnly}
        <button type="button" aria-disabled={!ready ? 'true' : undefined} aria-describedby={hint ? 'mv-hint' : undefined} aria-busy={busy ? 'true' : undefined} class="bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:opacity-50" onclick={() => void send(false)}>{busy ? C.moving : C.title}</button>
      {/if}
    {/snippet}
  </Frame>
{/if}
