<script lang="ts">
  // Notifications (entities-access.html #notices-owner, #notices-member), opened from the avatar menu: the viewer's open offers, then what
  // happened to what they sent. Anchored over the sidebar's foot; the screen's width less a margin on a phone.
  import type { Notice } from '@poly/auth/web';
  import { Dialog } from 'bits-ui';
  import { goto } from '$app/navigation';
  import { onMount } from 'svelte';
  import { FAILED } from '../entities/copy';
  import Icon from '../shell/Icon.svelte';
  import { NO_NOTIFICATIONS, loadNotifications, markRead, noticeCopy, noticeIcon, offerNotice } from './notices';
  import { holdIntent, type MyOffer } from './offer';

  // `sidebar`: over the sidebar's foot, where the avatar is. `center`: the waiting page has no avatar, so at desktop it is a modal over a scrim
  // in the viewport's centre; a phone gets the same bottom sheet either way.
  // `onread`: the list was loaded and its unread lines sent to be marked, so the count on the avatar is spent (POLY-193).
  let { onclose, placement = 'sidebar', onread }: { onclose: () => void; placement?: 'sidebar' | 'center'; onread?: () => void } = $props();
  const centered = $derived(placement === 'center');

  let list = $state<{ offers: MyOffer[]; notices: Notice[] } | null>(null);
  let failed = $state(false);

  onMount(async () => {
    list = await loadNotifications();
    failed = list === null;
    if (list) {
      void markRead(list.notices);
      if (list.notices.some((n) => !n.read)) onread?.();
    }
  });

  /** A press that leaves for the invitation page, carried there in memory. */
  function go(o: MyOffer, intent?: 'accept' | 'decline') {
    if (intent) holdIntent(o.id, intent);
    onclose();
    void goto(`/invitation/${o.id}`);
  }
  function toEntities() {
    onclose();
    void goto('/entities');
  }
  /** POLY-193: a link or import line opens Connections on the entity it is about. */
  function toConnections(entity: string) {
    onclose();
    void goto(`/custodial-accounts/connections?entity=${entity}`);
  }

  const btn = 'focus-visible:ring-ring rounded-md px-2.5 py-1 text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none';
  const outline = `${btn} border-border hover:bg-accent border`;
  const ghost = `${btn} hover:bg-accent`;
  const solid = `${btn} bg-primary text-primary-foreground focus-visible:ring-offset-2`;
  const item = 'border-border grid grid-cols-[20px_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 border-t py-3 text-sm first:border-t-0';
</script>

<Dialog.Root open={true} onOpenChange={(o) => !o && onclose()}>
  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-40 max-md:bg-black/40 {centered ? 'md:bg-black/40' : ''}" />
    <Dialog.Content
      class="bg-popover text-popover-foreground border-popover-border fixed z-50 w-[400px] overflow-y-auto rounded-md border px-4 py-3 break-words shadow-lg max-md:top-auto max-md:right-3 max-md:bottom-3 max-md:left-3 max-md:w-auto {centered
        ? 'top-1/2 left-1/2 max-h-[calc(100svh-48px)] md:-translate-x-1/2 md:-translate-y-1/2'
        : 'bottom-[72px] left-4 max-h-[calc(100svh-96px)]'}"
    >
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
                <Icon name={noticeIcon(n.kind)} class="text-muted-foreground mt-0.5 size-4" />
                <div><p>{#if words.lead}<strong class="font-semibold">{words.lead}</strong>{' '}{/if}{words.text}</p><span class="text-muted-foreground text-xs">{words.meta}</span></div>
                {#if words.button}
                  <div class="col-start-2"><button type="button" class={outline} onclick={() => (words.button === 'Open Connections' ? toConnections(n.entityId) : toEntities())}>{words.button}</button></div>
                {/if}
              </li>
            {/if}
          {/each}
        </ul>
      {/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
