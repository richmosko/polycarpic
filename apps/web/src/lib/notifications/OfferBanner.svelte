<script lang="ts">
  // The dashboard's banners (dashboard.html). Accept and Decline open the invitation page with that press carried there; an owner offer's
  // Accept goes to read it first.
  import { day } from '../entities/offers';
  import Icon from '../shell/Icon.svelte';
  import { a, joinedCopy, type Banner } from './banner';
  import { holdOnClick, inviter, wasRaised } from './offer';

  let { banner, onsetup, ondismiss }: { banner: Banner; onsetup: () => void; ondismiss: () => void } = $props();

  const quiet = 'hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring shrink-0 rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none';
  const solid = 'bg-primary text-primary-foreground focus-visible:ring-ring shrink-0 rounded-md px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';
</script>

<div role="status" data-banner={banner.kind} class="bg-secondary text-secondary-foreground mb-4 flex flex-wrap items-center gap-2 rounded-md px-4 py-2.5 text-[13px]">
  <Icon name={banner.kind === 'joined' ? 'check' : 'mail'} class="size-4 shrink-0" />
  {#if banner.kind === 'joined'}
    {@const words = joinedCopy(banner.entity, wasRaised(banner.entity.id))}
    <span class="min-w-0 flex-1 basis-60 break-words"><strong>{words.title}</strong> {words.line}</span>
    <button type="button" class={quiet} onclick={ondismiss}>Dismiss</button>
  {:else}
    {@const o = banner.offer}
    <span class="min-w-0 flex-1 basis-60 break-words">
      {#if banner.kind === 'invitation-open'}
        <strong>{inviter(o)} invited you to {o.entityName} as {a(o.role)}.</strong> Expires {day(o.expiresAt)}.
      {:else if banner.kind === 'offer-open'}
        <strong>{inviter(o)} offered you the {o.role} role here.</strong> You’re {a(o.currentRole!)} now. Expires {day(o.expiresAt)}.
      {:else if banner.kind === 'invitation-waiting'}
        <strong>You accepted {inviter(o)}’s invitation to {o.entityName} ({o.role}).</strong> Set up multi-factor authentication to open it: a quick check that it’s really you, usually Face ID or your fingerprint.
      {:else}
        <strong>You accepted the {o.role} role on {o.entityName}.</strong> Set up multi-factor authentication to start; until then you stay {a(o.currentRole!)}. It’s a quick check that it’s really you, usually Face ID or your fingerprint.
      {/if}
    </span>
    {#if o.waiting}
      <button type="button" aria-haspopup="dialog" class={solid} onclick={onsetup}>Set up multi-factor authentication</button>
      <a class={quiet} href="/invitation/{o.id}" onclick={(e) => holdOnClick(e, o.id, 'decline')}>Decline</a>
    {:else}
      <a class={quiet} href="/invitation/{o.id}">{banner.kind === 'offer-open' ? 'View offer' : 'View'}</a>
      <a class={solid} href="/invitation/{o.id}" onclick={(e) => o.role !== 'owner' && holdOnClick(e, o.id, 'accept')}>Accept</a>
      <a class={quiet} href="/invitation/{o.id}" onclick={(e) => holdOnClick(e, o.id, 'decline')}>Decline</a>
    {/if}
  {/if}
</div>
