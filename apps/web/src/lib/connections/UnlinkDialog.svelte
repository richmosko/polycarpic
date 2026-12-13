<script lang="ts">
  // Unlink (DESIGN #unlink-confirm): the three consequences, then Confirm it's you when the server asks for a fresh check (it does for everyone,
  // managers and owners alike), then the request. The worker revokes at the provider; the page shows Unlinking until it is done.
  import ConfirmItsYou from '../second-step/ConfirmItsYou.svelte';
  import SecondStepSetup from '../second-step/SecondStepSetup.svelte';
  import Icon from '../shell/Icon.svelte';
  import { needsStepUp, unlinkConnection } from './api';
  import { metaLine, unlinkConsequences, unlinkError, unlinkStepUpAction } from './copy';
  import { unlinkEndNote, unlinkToast } from './feed-start';
  import Frame from './Frame.svelte';
  import type { Connection, Target } from './types';

  type SecondStep = { on: boolean; hasPassword: boolean; hasApp: boolean; hasPasskey: boolean; resume: unknown };
  let {
    c,
    entity,
    entityName,
    secondStep,
    targets = [],
    returnFocus,
    onrequested,
    onstale,
    onclose,
  }: {
    c: Connection;
    entity: string;
    entityName: string;
    secondStep: SecondStep | null;
    /** The custodial accounts, for the feeds this unlink ends. */
    targets?: Target[];
    returnFocus: () => HTMLElement | null;
    /** The request was accepted (202): the list is read again and the re-read is armed. */
    onrequested: (toast: string) => void;
    /** The server said the connection is gone or no longer yours to unlink: the list is read again, nothing is re-armed. */
    onstale: () => void;
    onclose: () => void;
  } = $props();

  // The connection is fixed at opening: the list is read again while the dialog is open.
  // svelte-ignore state_referenced_locally
  const fixed = c;
  let step = $state<'confirm' | 'check' | 'setup'>('confirm');
  let busy = $state(false);
  let error = $state(0);
  const tracked = fixed.accounts.filter((a) => a.tracked).length;
  const icons = ['unlink', 'list-checks', 'calendar-clock'] as const;
  const consequences = $derived(unlinkConsequences(tracked, fixed.linkHealth === 'key_unavailable', fixed.providerName));
  // A tracked account whose open feed has no other provider account on a linked connection ends with this unlink: its own sentence replaces "Future imports stop".
  const endings = $derived(
    fixed.accounts.flatMap((a) => {
      const t = a.tracked && a.custodialAccountId ? targets.find((x) => x.id === a.custodialAccountId) : undefined;
      return t?.feed?.openStart ? [unlinkEndNote(t.name, t.feed.openStart, a.lastRow)] : [];
    }),
  );
  const lead = (i: number, lead: string) => (i === 0 ? lead.replace('the provider', fixed.providerName) : lead);

  async function send(checked: boolean) {
    if (busy) return;
    busy = true;
    error = 0;
    const r = await unlinkConnection(entity, fixed.id);
    busy = false;
    if (r.status === 202) {
      onrequested(unlinkToast(fixed.providerName, fixed.accounts.flatMap((a) => {
        const t = a.tracked && a.custodialAccountId ? targets.find((x) => x.id === a.custodialAccountId) : undefined;
        return t?.feed?.openStart ? [{ name: t.name, start: t.feed.openStart, lastRow: a.lastRow }] : [];
      })));
      onclose();
    } else if (needsStepUp(r) && !checked) {
      step = secondStep && !secondStep.on ? 'setup' : 'check';
    } else {
      if (r.status === 404) onstale();
      step = 'confirm';
      error = r.status === 429 || r.status === 404 ? r.status : 500;
    }
  }
</script>

{#if step === 'check' && secondStep}
  <ConfirmItsYou
    action={unlinkStepUpAction(fixed.providerName)}
    confirmLabel="Unlink"
    destructive
    hasPassword={secondStep.hasPassword}
    hasApp={secondStep.hasApp}
    hasPasskey={secondStep.hasPasskey}
    {returnFocus}
    returnTo={{ key: 'unlink', entity }}
    comeBack="You come back to Connections to unlink"
    onconfirmed={() => void send(true)}
    onclose={() => {
      step = 'confirm';
    }}
  />
{:else if step === 'setup' && secondStep}
  <SecondStepSetup
    resume={secondStep.resume as never}
    hasPassword={secondStep.hasPassword}
    onfinish={() => void send(true)}
    onclose={() => {
      step = 'confirm';
    }}
  />
{:else}
  <Frame title="Unlink {fixed.providerName}?" {busy} {returnFocus} {onclose}>
    <p class="text-muted-foreground mb-4 text-[13px]">{metaLine(fixed, new Date())} · {fixed.accounts.length} {fixed.accounts.length === 1 ? 'account' : 'accounts'}, {tracked} tracked</p>
    <ul class="m-0 flex list-none flex-col gap-3 p-0">
      {#each consequences as k, i (i)}
        {#if i < 2 || endings.length === 0}<li class="text-muted-foreground grid grid-cols-[20px_1fr] gap-2.5 text-sm">
          <Icon name={icons[i]!} class="text-foreground mt-0.5 size-5" />
          <span><strong class="text-foreground">{lead(i, k.lead)}</strong>{k.rest}</span>
        </li>{/if}
      {/each}
      {#each endings as n (n.lead)}
        <li class="text-muted-foreground grid grid-cols-[20px_1fr] gap-2.5 text-sm">
          <Icon name="calendar-clock" class="text-foreground mt-0.5 size-5" />
          <span><strong class="text-foreground">{n.lead}</strong>{n.rest}</span>
        </li>
      {/each}
    </ul>
    <p class="text-muted-foreground mt-3 text-[13px]">Unlinking asks for multi-factor authentication (MFA) first.</p>
    {#if error}
      <div role="alert" class="border-border mt-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]">
        <Icon name="alert" class="mt-0.5 size-4 shrink-0" />
        <div><p class="m-0 font-semibold">{unlinkError(error, fixed.providerName, entityName).title}</p><p class="text-muted-foreground m-0">{unlinkError(error, fixed.providerName, entityName).body}</p></div>
      </div>
    {/if}
    {#snippet footer()}
      <button type="button" class="hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none" onclick={onclose}>Cancel</button>
      <button type="button" aria-disabled={busy ? 'true' : undefined} class="bg-destructive text-destructive-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:opacity-50" onclick={() => void send(false)}>
        <Icon name="unlink" class="mr-1 inline size-4 align-[-3px]" />Unlink
      </button>
    {/snippet}
  </Frame>
{/if}
