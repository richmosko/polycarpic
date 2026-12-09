<script lang="ts">
  // POLY-110: Settings › Export (DESIGN flow 5.18). The page drives the download: a fetch whose stream is read for the header and the record count, then
  // saved as a Blob only after the receipt read afterwards matches this download (same time, same byte count). The page computes no hash (RV7).
  import { invalidateAll } from '$app/navigation';
  import { onDestroy, onMount } from 'svelte';
  import { claimReturn } from '../../../lib/auth/reauth-return';
  import { openSetUp } from '../../../lib/second-step/locked.svelte';
  import ConfirmItsYou from '../../../lib/second-step/ConfirmItsYou.svelte';
  import SecondStepSetup from '../../../lib/second-step/SecondStepSetup.svelte';
  import Icon from '../../../lib/shell/Icon.svelte';
  import SettingsNav from '../../../lib/shell/SettingsNav.svelte';
  import { bannerBody, bannerLead } from '../../../lib/shell/locked-copy';
  import Check from '../../../lib/export/Check.svelte';
  import Done from '../../../lib/export/Done.svelte';
  import { downloadExport, ExportError, saveBlob, type ExportFailure } from '../../../lib/export/download';
  import { count, sinceLine } from '../../../lib/export/format';
  import type { ExportHeader } from '../../../lib/export/header';
  import Progress from '../../../lib/export/Progress.svelte';
  import Receipt from '../../../lib/export/Receipt.svelte';
  import { action, btnPrimary, wide, card, cardHead, cardTitle, intro, result, resultBody, resultTitle, sub, tone } from '../../../lib/export/styles';

  let { data } = $props();

  type Phase = 'ready' | 'working' | 'done' | 'failed' | 'dropped' | 'too-big' | 'too-many';
  let phase = $state<Phase>('ready');
  let dialog = $state<null | 'confirm' | 'setup'>(null);
  let started = $state(new Date().toISOString());
  let header = $state<ExportHeader | null>(null);
  let rows = $state(0);
  let reference = $state<string | null>(null);
  let finished = $state<{ kind: 'done' | 'empty' | 'unposted'; fileName: string; bytes: number; at: string; head: { number: string; alg: number; hash: string } | null; sha256: string; rawImports: number; drafts: number } | null>(null);
  let controller: AbortController | null = null;
  let opener: HTMLElement | null = null;

  const drop = () => {
    controller?.abort();
    controller = null;
  };
  // A return from "Sign in again" lands here holding the page-only item; nothing to reopen, so it is just cleared.
  onMount(() => void claimReturn('export'));

  onDestroy(drop);
  // A different entity's page starts clean: nothing of one entity's export stays on screen for another.
  let shown = $state('');
  $effect(() => {
    if (shown && shown !== data.entity.id) {
      drop();
      phase = 'ready';
      finished = null;
      header = null;
    }
    shown = data.entity.id;
  });

  const label = $derived(data.entity.label as string);
  const locked = $derived(data.locked ?? 0);
  const noMfa = $derived(!data.secondStep.on);
  const receipt = $derived(
    data.receipt ? { at: data.receipt.at, byYou: data.receipt.actorUserId === data.session?.user.id, fileName: data.receipt.fileName, head: data.receipt.head } : null,
  );
  const since = $derived.by(() => {
    const r = data.receipt;
    if (!r) return null;
    if (r.head) return sinceLine(Number(r.head.number), data.headNumber);
    return data.headNumber ? `Every entry posted since, ${count(data.headNumber)} so far, isn’t in it.` : null;
  });
  const tableCount = (h: ExportHeader, table: string) => Number(h.counts?.[table] ?? 0);

  /** Export pressed. No method yet: set-up comes first and counts as the fresh check; the export then runs as a new request. */
  function press(e: MouseEvent) {
    opener = e.currentTarget as HTMLElement;
    if (noMfa) dialog = 'setup';
    else void run();
  }

  async function run() {
    drop();
    const mine = new AbortController();
    controller = mine;
    phase = 'working';
    header = null;
    rows = 0;
    reference = null;
    started = new Date().toISOString();
    try {
      const got = await downloadExport(data.entity.id, {
        signal: mine.signal,
        onHeader: (h) => (header = h),
        onRows: (n) => (rows = n),
      });
      // A clean end is not yet a recorded export: the receipt read now must be this download's (RV2, Addendum 1 item 9).
      await invalidateAll();
      const r = data.receipt;
      if (!r || r.at !== got.header.exported_at || r.bytes !== got.bytes || r.actorUserId !== data.session?.user.id) {
        phase = 'dropped';
        return;
      }
      saveBlob(got.blob, got.fileName);
      const raw = tableCount(got.header, 'public.raw_transaction');
      const drafts = tableCount(got.header, 'public.draft');
      finished = {
        kind: r.head ? 'done' : raw === 0 && drafts === 0 ? 'empty' : 'unposted',
        fileName: got.fileName,
        bytes: got.bytes,
        at: r.at,
        head: r.head,
        sha256: r.sha256,
        rawImports: raw,
        drafts,
      };
      phase = 'done';
    } catch (e) {
      if (controller !== mine) return; // another run, another entity or leaving the page took over
      const kind: ExportFailure = e instanceof ExportError ? e.kind : 'failed';
      reference = e instanceof ExportError ? e.reference : null;
      if (kind === 'step_up_required') {
        phase = 'ready';
        dialog = 'confirm';
      } else if (kind === 'not_found') {
        await invalidateAll();
        phase = 'failed';
      } else phase = kind === 'too_many' ? 'too-many' : kind === 'too_big' ? 'too-big' : kind;
    } finally {
      if (controller === mine) controller = null;
    }
  }

  function cancel() {
    controller?.abort();
  }
  const closeDialog = () => {
    dialog = null;
    opener?.focus();
  };
  /** After a pass or a finished set-up the data has reloaded; the export is a new request, never a replay of the refused one. */
  const afterCheck = () => {
    dialog = null;
    void run();
  };
  const alertFocus = (node: HTMLElement) => node.focus();
  const exportAgain = (e: MouseEvent) => {
    opener = e.currentTarget as HTMLElement;
    if (noMfa) dialog = 'setup';
    else void run();
  };
  const contents = $derived([
    ['Accounts', data.counts.accounts],
    ['Journal entries', data.counts.journalEntries],
    ['Raw imports', data.counts.rawImports],
    ['Drafts', data.counts.drafts],
    ['Records in all', data.counts.total],
  ] as [string, number][]);
</script>

<svelte:head><title>Export · Settings · Polycarpic</title></svelte:head>

<SettingsNav />

{#if locked > 0 && noMfa}
  <div role="note" class="bg-secondary text-secondary-foreground mb-4 flex flex-wrap items-center gap-2 rounded-md px-4 py-2.5 text-[13px]">
    <Icon name="shield" class="size-4 shrink-0" />
    <span class="min-w-0 flex-1 basis-60"><strong>{bannerLead(locked)}</strong> {bannerBody(locked)}</span>
    <button type="button" aria-haspopup="dialog" onclick={(e) => openSetUp(e.currentTarget)} class="bg-primary text-primary-foreground focus-visible:ring-ring shrink-0 rounded-md px-3 py-1.5 font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none max-md:ml-6 max-md:min-h-11">Set up multi-factor authentication</button>
  </div>
{/if}

{#if phase === 'working'}
  <Progress
    {label}
    {started}
    header={header ? { at: header.exported_at, number: header.head ? header.head.journal_number : null, total: header.rows } : null}
    {rows}
    oncancel={cancel}
  />
{:else if phase === 'done' && finished}
  <Done
    {...finished}
    {label}
    name={data.entity.name}
    ondone={() => {
      phase = 'ready';
      finished = null;
    }}
  />
{:else if phase === 'failed' || phase === 'dropped' || phase === 'too-big'}
  <section class={card} aria-labelledby="fl-title">
    <div class={cardHead}><h2 class={cardTitle} id="fl-title">Export {label}</h2><span class={sub}>This entity only · owners</span></div>
    {#if phase === 'failed'}
      <div role="alert" tabindex="-1" use:alertFocus class="{result} {tone.bad} mt-0 outline-none">
        <Icon name="circle-x" class="icon size-5" /><p class={resultTitle}>The export didn’t finish</p>
        <div class={resultBody}>
          <p>No export was recorded and nothing was kept on the server. Your books are unchanged.</p>
          {#if reference}<p class={sub}>If it fails again, give the operator this reference: <span class="font-mono">{reference}</span></p>{/if}
        </div>
      </div>
    {:else if phase === 'dropped'}
      <div role="alert" tabindex="-1" use:alertFocus class="{result} {tone.caution} mt-0 outline-none">
        <Icon name="alert" class="icon size-5" /><p class={resultTitle}>The download stopped before the end</p>
        <div class={resultBody}><p>The connection dropped or the download was cancelled, so this doesn’t count as an export: none was recorded and the owners weren’t emailed. Delete any part-file your browser left; it isn’t complete.</p></div>
      </div>
    {:else}
      <div role="alert" tabindex="-1" use:alertFocus class="{result} {tone.caution} mt-0 outline-none">
        <Icon name="alert" class="icon size-5" /><p class={resultTitle}>Too large to export in one file</p>
        <div class={resultBody}>
          <p>{label}’s books come to more than the 64 MB one export can hold, so the export stopped before any of it was sent. No export was recorded and the owners weren’t emailed.</p>
          <p class={sub}>Ask the operator to raise the limit, then export again.</p>
        </div>
      </div>
    {/if}
    {#if phase !== 'too-big'}
      <div class="{action} mt-4">
        <span class={sub}>Within 5 minutes of your last check, exporting again doesn’t ask for multi-factor authentication again.</span>
        <button type="button" class="{btnPrimary} {wide}" onclick={exportAgain}><Icon name="download" class="size-4" />Export again</button>
      </div>
    {/if}
  </section>
{:else}
  <section class={card} aria-labelledby="ex-title">
    <div class={cardHead}><h2 class={cardTitle} id="ex-title">Export {label}</h2><span class={sub}>This entity only · owners</span></div>
    <p class={intro}>One file with the entity’s complete books, in an open format. It carries the ledger fingerprint, so you can later show these are the books Polycarpic held.</p>
    <dl class="border-border bg-border m-0 mb-4 grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-px overflow-hidden rounded-md border p-0 max-[760px]:[&>div:last-child:nth-child(odd)]:col-span-full" aria-label="What the export holds">
      {#each contents as [name, n] (name)}
        <div class="bg-card flex flex-col gap-0.5 px-3 py-2.5"><dt class="text-muted-foreground text-xs">{name}</dt><dd class="m-0 font-mono text-[15px] font-semibold tabular-nums">{count(n)}</dd></div>
      {/each}
    </dl>
    {#if phase === 'too-many'}
      <div role="alert" tabindex="-1" use:alertFocus class="{result} {tone.caution} mt-0 mb-4 outline-none">
        <Icon name="clock" class="icon size-5" /><p class={resultTitle}>Another export is running, or one just finished</p>
        <div class={resultBody}><p>One export at a time, and two a minute at most. Wait a minute, then export again.</p></div>
      </div>
    {/if}
    <div class={action}>
      {#if noMfa}
        <span class={sub}>Export asks for multi-factor authentication (MFA), a quick check that it’s really you. You haven’t set it up, so Export sets it up first, which takes about two minutes, then exports.</span>
      {:else}
        <span class={sub}>One JSON Lines file: a first line with the ledger fingerprint, then one line per record. A database or a short script reads it; a spreadsheet won’t open it directly. Members and the activity log aren’t in it. Asks for multi-factor authentication (MFA) first.</span>
      {/if}
      <button type="button" class="{btnPrimary} {wide}" aria-haspopup="dialog" onclick={press}><Icon name="download" class="size-4" />Export {label}…</button>
    </div>
  </section>
{/if}

{#if phase !== 'working' && phase !== 'done'}
  <Receipt {receipt} {since} />
{/if}
{#if phase !== 'working' && phase !== 'done'}
  <Check entityId={data.entity.id} {label} headNumber={data.headNumber} />
{/if}

{#if dialog === 'confirm'}
  <ConfirmItsYou
    action="Exporting {label}"
    hasPassword={data.secondStep.hasPassword}
    hasApp={data.secondStep.hasApp}
    hasPasskey={data.secondStep.hasPasskey}
    returnFocus={() => opener}
    returnTo={{ key: 'export', entity: data.entity.id }}
    comeBack="You come back to the export to finish"
    onconfirmed={afterCheck}
    onclose={closeDialog}
  />
{:else if dialog === 'setup'}
  <SecondStepSetup resume={data.secondStep.resume} hasPassword={data.secondStep.hasPassword} onfinish={afterCheck} onclose={closeDialog} />
{/if}
