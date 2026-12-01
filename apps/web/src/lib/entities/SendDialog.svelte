<script lang="ts">
  // Invite member, and Offer a role (entities-access.html #invite, #offer-role, #offer-owner). When the server asks for a fresh check (403
  // step_up_required), Confirm it's you takes the dialog's place and the same request is sent once more.
  import { invalidateAll } from '$app/navigation';
  import ConfirmItsYou from '../second-step/ConfirmItsYou.svelte';
  import Icon from '../shell/Icon.svelte';
  import { outcomeOf, send } from './api';
  import Modal from './Modal.svelte';
  import { ROLE_LABEL, type EntityMember, type EntitySummary, type Role } from './copy';
  import { ROLES, ROLE_LINE, dialogRefusal, offerDialogCopy, rolesAbove } from './offers';
  import { entitiesReturn } from './send-return';

  let {
    entity,
    member = null,
    hasApp,
    hasPasskey,
    hasPassword,
    returnFocus,
    onsent,
    onclose,
  }: {
    entity: EntitySummary;
    /** The seated member being offered a role; null invites an address. */
    member?: EntityMember | null;
    hasApp: boolean;
    hasPasskey: boolean;
    hasPassword: boolean;
    returnFocus: () => HTMLElement | null;
    /** Sent; the status line's words, or '' where the row itself says it. */
    onsent: (line: string) => void;
    onclose: () => void;
  } = $props();

  // Fixed at opening: the list is read again before the dialog closes.
  // svelte-ignore state_referenced_locally
  const who = member;
  // svelte-ignore state_referenced_locally
  const where = entity;
  const choices: readonly Role[] = who ? rolesAbove(who.role) : ROLES;
  const copy = who ? offerDialogCopy(where, who) : { title: `Invite a member to ${where.name}`, subtitle: undefined };
  let role = $state<Role>(choices[0]!);
  let email = $state('');
  let step = $state<'form' | 'check'>('form');
  let busy = $state(false);
  let refusal = $state<ReturnType<typeof dialogRefusal> | null>(null);

  const address = () => email.trim().toLowerCase();

  async function post(checked: boolean) {
    if (busy) return;
    busy = true;
    refusal = null;
    const base = `/api/v1/entities/${encodeURIComponent(where.id)}`;
    const answer = who ? await send('POST', `${base}/offers`, { userId: who.userId, role }) : await send('POST', `${base}/invitations`, { email: address(), role });
    const outcome = outcomeOf(answer, checked);
    if (outcome === 'sign-in') return location.assign('/sign-in');
    if (outcome === 'step-up') {
      busy = false;
      step = 'check';
      return;
    }
    // Read again whatever the answer: a refusal can mean the entity changed under this page.
    await invalidateAll();
    busy = false;
    if (outcome === 'applied') {
      onsent(who ? '' : `Invitation sent to ${address()}. It expires after 7 days.`);
      onclose();
    } else {
      step = 'form';
      refusal = dialogRefusal(answer, who ? 'offer' : 'invite');
    }
  }
  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (refusal?.at !== 'limit') void post(false);
  }

  const field = 'border-input bg-card text-foreground focus-visible:ring-ring aria-invalid:border-destructive w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none';
</script>

{#if step === 'check'}
  <ConfirmItsYou
    action={who ? `Offering ${who.name} the ${role} role on ${where.name}` : `Inviting a member to ${where.name}`}
    confirmLabel="Confirm and send"
    {...entitiesReturn}
    {hasApp}
    {hasPasskey}
    {hasPassword}
    {returnFocus}
    onconfirmed={() => void post(true)}
    {onclose}
  />
{:else}
  <Modal title={copy.title} subtitle={copy.subtitle} {returnFocus} {onclose}>
    <form onsubmit={submit} class="flex flex-col gap-4">
      {#if !who}
        <div class="flex flex-col gap-1">
          <label for="send-email" class="font-medium">Email</label>
          <input id="send-email" class={field} type="email" maxlength="254" autocomplete="off" required aria-invalid={refusal?.at === 'email' ? 'true' : undefined} aria-describedby={refusal?.at === 'email' ? 'send-error' : undefined} bind:value={email} oninput={() => (refusal = null)} />
          {#if refusal?.at === 'email'}<p id="send-error" role="alert" class="text-destructive text-xs">{refusal.text}</p>{/if}
        </div>
      {/if}
      <fieldset>
        <legend class="{who ? 'sr-only' : 'mb-1.5'} font-medium">Role</legend>
        <div class="flex flex-col gap-2">
          {#each choices as r (r)}
            <label class="border-border has-checked:border-ring has-checked:ring-ring has-focus-visible:ring-ring flex cursor-pointer flex-col gap-0.5 rounded-md border px-3.5 py-2.5 has-checked:ring-1 has-focus-visible:ring-2">
              <input type="radio" name="send-role" class="sr-only" value={r} bind:group={role} />
              <span class="font-heading text-[15px] font-semibold">{ROLE_LABEL[r]}</span>
              <span class="text-muted-foreground text-[13px]">{ROLE_LINE[r]}</span>
            </label>
          {/each}
        </div>
      </fieldset>
      {#if refusal && refusal.at !== 'email'}
        <p role="alert" class="text-warning-foreground dark:text-warning flex items-start gap-2 rounded-md bg-[color-mix(in_srgb,var(--warning)_14%,var(--card))] px-3 py-2.5 text-[13px]"><Icon name="alert" class="mt-0.5 size-3.5 shrink-0" /><span>{refusal.text}</span></p>
      {/if}
      <p class="text-muted-foreground text-[13px]">
        {#if who}They’ll be asked to accept, by email and in Polycarpic. Until then they stay a {who.role}. The offer expires after 7 days.
        {:else}They’ll see who invited them and to what, and choose whether to accept. Before they can open it, they set up multi-factor authentication if they haven’t. The invitation expires after 7 days.{/if}
      </p>
      {#if who && role === 'owner'}
        <p role="note" class="text-warning-foreground dark:text-warning flex items-start gap-2 rounded-md bg-[color-mix(in_srgb,var(--warning)_14%,var(--card))] px-3 py-2.5 text-[13px]"><Icon name="alert" class="mt-0.5 size-3.5 shrink-0" /><span><strong>If they accept, you’ll share ownership.</strong> Changes to owners will need both of you, and your other pending invitations will be cancelled.</span></p>
      {/if}
      <div class="flex justify-end gap-2">
        <button type="button" class="hover:bg-accent focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none" onclick={onclose}>Cancel</button>
        <button type="submit" aria-disabled={busy || refusal?.at === 'limit' ? 'true' : undefined} class="bg-primary text-primary-foreground focus-visible:ring-ring rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:cursor-not-allowed aria-disabled:opacity-50">{who ? 'Send offer' : 'Send invite'}</button>
      </div>
    </form>
  </Modal>
{/if}
