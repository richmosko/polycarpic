<script lang="ts">
  // Notifications (entities-access.html #notices-owner, #notices-member), opened from the avatar menu: the viewer's open offers, then what
  // happened to what they sent. Anchored over the sidebar's foot; the screen's width less a margin on a phone.
  import type { Notice } from '@poly/auth/web';
  import { Dialog } from 'bits-ui';
  import { goto } from '$app/navigation';
  import { onMount } from 'svelte';
  import { FAILED } from '../entities/copy';
  import Icon from '../shell/Icon.svelte';
  import { NO_NOTIFICATIONS, loadNotifications, markRead, noticeCopy, offerNotice, reinvite } from './notices';
  import { holdIntent, type MyOffer } from './offer';

  let { onclose }: { onclose: () => void } = $props();

  let list = $state<{ offers: MyOffer[]; notices: Notice[] } | null>(null);
  let failed = $state(false);

  onMount(async () => {
    list = await loadNotifications();
    failed = list === null;
    if (list) void markRead(list.notices);
  });

  /** A press that leaves for the invitation page, carried there in memory. */
  function go(o: MyOffer, intent?: 'accept' | 'decline') {
    if (intent) holdIntent(o.id, intent);
    onclose();
    void goto(`/invitation/${o.id}`);
  }
  function toEntities(n: Notice, send: boolean) {
    if (send) reinvite.set({ entityId: n.entityId, email: n.subject!, role: n.role });
    onclose();
    void goto('/entities');
  }

  const btn = 'focus-visible:ring-ring rounded-md px-2.5 py-1 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none';
  const outline = `${btn} border-border hover:bg-accent border`;
  const ghost = `${btn} hover:bg-accent`;
  const solid = `${btn} bg-primary text-primary-foreground focus-visible:ring-offset-2`;
  const item = 'border-border grid grid-cols-[20px_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 border-t py-3 text-sm first:border-t-0';
</script>

<Dialog.Root open={true} onOpenChange={(o) => !o && onclose()}>
  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-40 max-md:bg-black/40" />
    <Dialog.Content class="bg-popover text-popover-foreground border-border fixed bottom-[72px] left-4 z-50 max-h-[calc(100svh-96px)] w-[400px] overflow-y-auto rounded-md border px-4 py-3 break-words shadow-lg max-md:right-3 max-md:bottom-3 max-md:left-3 max-md:w-auto">
      <Dialog.Title class="text-base font-semibold">Notifications</Dialog.Title>
      {#if failed}
        <p role="alert" class="text-destructive mt-2 text-sm">{FAILED}</p>
      {:else if list && !list.offers.length && !list.notices.some((n) => noticeCopy(n))}
        <p class="text-muted-foreground mt-2 text-sm">{NO_NOTIFICATIONS}</p>
      {:else if list}
        <ul class="mt-2">
          {#each list.offers as o (o.id)}
            {@const words = offerNotice(o)}
            <li class={item}>
              <Icon name="mail" class="text-muted-foreground mt-0.5 size-4" />
              <div><p>{words.text}</p><span class="text-muted-foreground text-xs">{words.meta}</span></div>
              <div class="col-start-2 flex flex-wrap gap-2">
                <button type="button" class={outline} onclick={() => go(o)}>{words.view}</button>
                <!-- An owner offer is read before it is accepted: its Accept goes to View offer (wording.md §2). -->
                {#if !o.waiting}<button type="button" class={solid} onclick={() => go(o, o.role === 'owner' ? undefined : 'accept')}>Accept</button>{/if}
                <button type="button" class={ghost} onclick={() => go(o, 'decline')}>Decline</button>
              </div>
            </li>
          {/each}
          {#each list.notices as n (n.id)}
            {@const words = noticeCopy(n)}
            {#if words}
              <li class={item}>
                <Icon name={n.kind === 'joined' ? 'check' : 'info'} class="text-muted-foreground mt-0.5 size-4" />
                <div><p>{words.text}</p><span class="text-muted-foreground text-xs">{words.meta}</span></div>
                {#if words.button}
                  <div class="col-start-2"><button type="button" class={outline} onclick={() => toEntities(n, words.button === 'Re-invite')}>{words.button}</button></div>
                {/if}
              </li>
            {/if}
          {/each}
        </ul>
      {/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
