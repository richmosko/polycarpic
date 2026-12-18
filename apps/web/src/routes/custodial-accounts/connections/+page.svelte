<script lang="ts">
  // POLY-194: Custodial Accounts › Connections (DESIGN flow 5.19). The list is the GET's; a viewer sees it with no control drawn. Link and unlink
  // ask for a fresh multi-factor check inside their own dialogs. Sync now and the import schedule are POLY-204's and are not on this page.
  import { invalidateAll } from '$app/navigation';
  import { onDestroy, onMount } from 'svelte';
  import { claimReturn } from '../../../lib/auth/reauth-return';
  import { readConnections } from '../../../lib/connections/api';
  import ChangeDialog from '../../../lib/connections/ChangeDialog.svelte';
  import ConnectDialog from '../../../lib/connections/ConnectDialog.svelte';
  import ConnectionCard from '../../../lib/connections/ConnectionCard.svelte';
  import { EMPTY_BODY, EMPTY_TITLE, EMPTY_VIEWER, LINK_OFF_EXISTING, LINK_OFF_TITLE, linkOffBody, NO_PROVIDERS, PAGE_INTRO, unlinkedBanner } from '../../../lib/connections/copy';
  import { createReread } from '../../../lib/connections/unlink-reread';
  import { unlinkRead } from '../../../lib/connections/unlink-read';
  import SectionNav from '../../../lib/connections/SectionNav.svelte';
  import type { Connection, ConnectionsView } from '../../../lib/connections/types';
  import UnlinkDialog from '../../../lib/connections/UnlinkDialog.svelte';
  import Icon from '../../../lib/shell/Icon.svelte';
  import Toast from '../../../lib/shell/Toast.svelte';
  import '../../../lib/transactions/transactions.css';
  import { btnPrimary, result, resultBody, resultTitle, tone, wide } from '../../../lib/export/styles';

  let { data } = $props();

  // The load chose the first render; a re-read after an action or while a revoke runs replaces it, and a new load (another entity) resets it.
  let fresh = $state<ConnectionsView | null>(null);
  const view = $derived(fresh ?? data.view);
  let shown = $state('');
  $effect(() => {
    const id = data.entity?.id ?? '';
    if (shown !== id) {
      fresh = null;
      status = '';
      dialog = null;
      shown = id;
    }
  });

  let dialog = $state<null | { kind: 'connect' } | { kind: 'change' | 'unlink'; id: string }>(null);
  let status = $state('');
  // The Unlinked group is collapsed on every load; it opens by itself only when a connection was unlinked on this page.
  let openUnlinked = $state(false);
  let opener: HTMLElement | null = null;
  const focusBack = () => opener;
  const open = (e: MouseEvent) => (opener = e.currentTarget as HTMLElement);

  async function refresh(): Promise<ConnectionsView | null> {
    if (!data.entity) return null;
    const next = await readConnections(data.entity.id);
    if (next && data.entity) fresh = next;
    return next;
  }

  // After a save the custodial accounts are read again too: an account the window added is named on the card and offered in the next window.
  async function reload(): Promise<void> {
    await invalidateAll();
    await refresh();
  }

  // A return from "Sign in again" lands here holding the page-only item; nothing to reopen, so it is just cleared.
  onMount(() => {
    claimReturn('connect');
    claimReturn('unlink');
  });

  // Unlinking is the worker's: a short re-read tail behind the user's action (N34), armed on arrival and on an accepted unlink, and nowhere else.
  let slow = $state(false);
  const unlinking = (v: ConnectionsView | null) => v?.connections.some((c) => c.state === 'unlinking') ?? false;
  const reread = createReread(
    // N34: this closure is the only thing the re-read calls, and it reads the list and nothing else (unlink-read.ts).
    unlinkRead({
      entity: () => data.entity?.id ?? null,
      current: () => view,
      apply: (v) => (fresh = v),
      onunlinked: (c) => {
        status = unlinkedBanner(c.providerName, c.accounts.filter((x) => x.tracked).length);
        openUnlinked = true;
      },
    }),
    () => (slow = true),
  );
  onMount(() => {
    if (unlinking(view)) reread.arm();
  });
  onDestroy(() => reread.stop());
  let unlinkingNote = $state<string | null>('');
  async function requested(note: string) {
    unlinkingNote = note;
    slow = false;
    await refresh();
    reread.arm();
  }

  const live = $derived((view?.connections ?? []).filter((c) => c.state !== 'unlinked'));
  const unlinked = $derived((view?.connections ?? []).filter((c) => c.state === 'unlinked'));
  const target = (id: string): Connection | null => view?.connections.find((c) => c.id === id) ?? null;
  const now = $derived(new Date());
  const name = $derived(data.entity?.name ?? '');
  // New connection needs a provider to choose from; a server that offers none shows #no-providers to every role.
  const noProviders = $derived((view?.providers.length ?? 0) === 0);
  const canNew = $derived((view?.canLink ?? false) && (view?.linkOn ?? false) && !noProviders);
</script>

<svelte:head><title>Connections · Custodial Accounts · Polycarpic</title></svelte:head>

<SectionNav />

{#if data.entity && view}
  <div class="mb-4 flex items-center justify-between gap-4 max-[760px]:flex-col max-[760px]:items-stretch">
    <p class="text-muted-foreground m-0 max-w-[640px] text-[13px]">{PAGE_INTRO(name)}</p>
    {#if canNew}
      <button type="button" class="{btnPrimary} {wide} flex-none" aria-haspopup="dialog" onclick={(e) => { open(e); dialog = { kind: 'connect' }; }}>
        <Icon name="plus" class="size-4" />New connection
      </button>
    {/if}
  </div>

  {#if !view.linkOn}
    <section id="link-off" class="{result} {tone.plain} conn-linkoff mt-0 mb-3" aria-labelledby="conn-linkoff-t">
      <Icon name="info" class="icon text-muted-foreground size-5" /><h2 id="conn-linkoff-t" class="{resultTitle} m-0">{LINK_OFF_TITLE}</h2>
      <div class="{resultBody} max-w-[72ch]">
        <p>{linkOffBody(name)}</p>
        {#if view.canLink && view.connections.length > 0}<p>{LINK_OFF_EXISTING}</p>{/if}
      </div>
    </section>
  {/if}

  {#if status}
    <div role="status" class="border-border bg-muted text-muted-foreground mb-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]">
      <Icon name="circle-check" class="text-positive mt-0.5 size-4 shrink-0" /><span class="min-w-0 flex-1">{status}</span>
      <button type="button" aria-label="Dismiss" class="hover:bg-accent focus-visible:ring-ring -my-1 rounded-md p-1 focus-visible:ring-2 focus-visible:outline-none" onclick={() => (status = '')}><Icon name="x" class="size-4" /></button>
    </div>
  {/if}

  {#if view.connections.length === 0}
    <section class="border-border bg-card text-card-foreground flex flex-col items-center gap-2 rounded-xl border px-6 py-10 text-center" aria-labelledby="conn-empty">
      <span class="bg-secondary text-secondary-foreground mb-1 inline-flex size-12 items-center justify-center rounded-full"><Icon name="link" class="size-[22px]" /></span>
      <h2 id="conn-empty" class="m-0 text-base font-semibold">{EMPTY_TITLE}</h2>
      <p class="text-muted-foreground m-0 max-w-[52ch] text-sm">{EMPTY_BODY(name)}</p>
      {#if !view.linkOn}
        {#if !view.canLink}<p class="text-muted-foreground m-0 text-[13px]">{EMPTY_VIEWER(name)}</p>{/if}
      {:else if noProviders}
        <p class="text-muted-foreground m-0 text-[13px]">{NO_PROVIDERS}</p>
      {:else if view.canLink}
        <button type="button" class="{btnPrimary} mt-2" aria-haspopup="dialog" onclick={(e) => { open(e); dialog = { kind: 'connect' }; }}><Icon name="plus" class="size-4" />New connection</button>
      {:else}
        <p class="text-muted-foreground m-0 text-[13px]">{EMPTY_VIEWER(name)}</p>
      {/if}
    </section>
  {:else}
    <div class="flex flex-col gap-3">
      {#each live as c (c.id)}
        <ConnectionCard {c} entityId={data.entity.id} entityName={name} canLink={view.canLink} canMap={view.canMap} targets={data.targets} {now} {slow} linkOn={view.linkOn} onchange={(e) => { open(e); dialog = { kind: 'change', id: c.id }; }} onunlink={(e) => { open(e); dialog = { kind: 'unlink', id: c.id }; }} />
      {/each}
    </div>
    {#if unlinked.length > 0}
      <details class="mt-6" bind:open={openUnlinked}>
        <summary class="focus-visible:ring-ring mb-3 flex cursor-pointer list-none items-center gap-2 rounded-md focus-visible:ring-2 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
          <Icon name="chevronRight" class="text-muted-foreground size-3.5 transition-transform [details[open]>summary>&]:rotate-90" />
          <span class="text-muted-foreground font-mono text-[11px] font-medium tracking-[0.06em] uppercase">Unlinked</span>
          <span class="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs">{unlinked.length}</span>
        </summary>
        <div class="flex flex-col gap-3">
          {#each unlinked as c (c.id)}
            <ConnectionCard {c} entityId={data.entity.id} entityName={name} canLink={view.canLink} canMap={view.canMap} targets={data.targets} {now} onchange={() => {}} onunlink={() => {}} />
          {/each}
        </div>
      </details>
    {/if}
  {/if}

  {#if unlinkingNote}
    <div class="txn">
      {#key unlinkingNote}<Toast bind:value={unlinkingNote} ondismiss={() => (unlinkingNote = '')}>
        <span class="icon toast-icon"><Icon name="circle-check" class="" /></span>
        <span>{unlinkingNote}</span>
        <a class="toast-action" href="/custodial-accounts?entity={data.entity.id}">See its card</a>
      </Toast>{/key}
    </div>
  {/if}

  {#if dialog?.kind === 'connect' && canNew}
    <ConnectDialog
      entity={data.entity.id}
      entityName={name}
      providers={view.providers}
      targets={data.targets}
      secondStep={data.secondStep}
      returnFocus={focusBack}
      onchanged={() => void reload()}
      ondone={(line) => (status = line)}
      onunlink={(id) => {
        void refresh().then(() => {
          if (target(id)) dialog = { kind: 'unlink', id };
        });
      }}
      onclose={() => (dialog = null)}
    />
  {:else if dialog?.kind === 'change' && target(dialog.id) && view.canMap}
    <ChangeDialog c={target(dialog.id)!} entity={data.entity.id} entityName={name} targets={data.targets} secondStep={data.secondStep} returnFocus={focusBack} onsaved={() => void reload()} onclose={() => (dialog = null)} />
  {:else if dialog?.kind === 'unlink' && target(dialog.id)}
    <UnlinkDialog c={target(dialog.id)!} entity={data.entity.id} entityName={name} secondStep={data.secondStep} targets={data.targets} returnFocus={focusBack} onrequested={requested} onstale={() => void refresh()} onclose={() => (dialog = null)} />
  {/if}
{/if}
