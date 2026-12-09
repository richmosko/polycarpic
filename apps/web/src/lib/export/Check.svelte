<script lang="ts">
  // Check an export (R7): the browser reads the chosen file's first line only and posts that object alone; the server recomputes the chain through the
  // file's entry and answers {result, journal_number, code}. Nothing from the file is hashed or sent beyond that line. A result takes focus.
  import { tick } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import type { IconName } from '../shell/icons';
  import { bytesLabel, hashShort, hashSpaced, jeId, sinceLine, whenLabel } from './format';
  import { headOf, readHeaderObject } from './header';
  import { recheck, type RecheckAnswer } from './recheck';
  import { btnGhost, btnOutline, card, cardHead, cardTitle, fileRow, intro, mono, result, resultBody, resultTitle, sub, tone } from './styles';

  let { entityId, label, headNumber }: { entityId: string; label: string; headNumber: number | null } = $props();

  type View =
    | { s: 'idle' }
    | { s: 'working'; n: string | null }
    | { s: 'unreadable' }
    | { s: 'failed' }
    | { s: 'answer'; a: RecheckAnswer };
  let view = $state<View>({ s: 'idle' });
  let file = $state<File | null>(null);
  let picked = $state<{ name: string; size: number } | null>(null);
  /** What the file's own first line said, for the words only: the answer never comes from it. */
  let seen = $state<{ at: string | null; hash: string | null; alg: number | null; number: string | null }>({ at: null, hash: null, alg: null, number: null });
  let input = $state<HTMLInputElement>();
  let box = $state<HTMLElement>();
  let over = $state(false);

  async function check(f: File) {
    file = f;
    picked = { name: f.name, size: f.size };
    const h = await readHeaderObject(f);
    if (!h) return land({ s: 'unreadable' });
    const head = headOf(h);
    seen = { at: typeof h.exported_at === 'string' && !Number.isNaN(Date.parse(h.exported_at)) ? h.exported_at : null, hash: head ? head.entry_hash : null, alg: head ? head.alg_version : null, number: head ? head.journal_number : null };
    view = { s: 'working', n: seen.number };
    await tick();
    box?.focus();
    const out = await recheck(entityId, h);
    land(out.kind === 'answer' ? { s: 'answer', a: out.answer } : { s: out.kind });
  }
  async function land(v: View) {
    view = v;
    await tick();
    box?.focus();
  }
  const pick = (e: Event) => {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = '';
    if (f) void check(f);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    over = false;
    const f = e.dataTransfer?.files?.[0];
    if (f) void check(f);
  };

  const when = $derived(seen.at ? whenLabel(seen.at) : null);
  const n = (a: RecheckAnswer) => (a.journal_number ? jeId(a.journal_number) : seen.number ? jeId(seen.number) : '');
</script>

<section class={card} aria-labelledby="ck-title">
  <div class={cardHead}><h2 class={cardTitle} id="ck-title">Check an export</h2><span class={sub}>Against the ledger as it is now</span></div>
  <p class={intro}>Choose an export of {label}. This server recomputes the ledger fingerprint up to the Journal ID the export reaches and compares it with the one in the file. It’s a quick look, run by this server: the file and the owners’ email, kept outside it, are the record that doesn’t depend on it.</p>
  <input bind:this={input} type="file" class="sr-only" tabindex="-1" aria-label="Choose an export file" onchange={pick} />
  {#if view.s === 'idle'}
    <div role="presentation" class="border-input bg-muted flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center text-sm {over ? 'border-primary' : ''}" ondragover={(e) => { e.preventDefault(); over = true; }} ondragleave={() => (over = false)} ondrop={drop}>
      <Icon name="upload" class="text-muted-foreground size-6" />
      <span>Drop an export file here, or <button type="button" class={btnOutline} onclick={() => input?.click()}>Choose file…</button></span>
      <span class="{sub} text-xs">Only the file’s first line, which holds its fingerprint, is sent to the server. The rest stays on your computer.</span>
    </div>
  {:else}
    {#if picked}
      <div class={fileRow}>
        <Icon name="file" class="text-muted-foreground size-5 shrink-0" />
        <span class={mono}>{picked.name}</span>
        <span class="text-muted-foreground text-xs">{bytesLabel(picked.size)}</span>
        <button type="button" class="{btnGhost} ml-auto" onclick={() => input?.click()}>Choose another file</button>
      </div>
    {/if}
    {#if view.s === 'working'}
      <div bind:this={box} tabindex="-1" role="status" class="{result} {tone.plain} outline-none">
        <Icon name="clock" class="icon size-5" /><p class={resultTitle}>Checking…</p>
        <div class={resultBody}><p class={sub}>{view.n ? `Recomputing the ledger fingerprint from ${jeId(1)} to ${jeId(view.n)}. ` : ''}Only the file’s first line was sent.</p></div>
      </div>
    {:else if view.s === 'unreadable'}
      <div bind:this={box} tabindex="-1" role="alert" class="{result} {tone.caution} outline-none">
        <Icon name="alert" class="icon size-5" /><p class={resultTitle}>This file doesn’t start like an export</p>
        <div class={resultBody}><p>Its first line isn’t an export’s: it isn’t a Polycarpic export, it’s damaged, or it comes from a newer Polycarpic than this one. Choose the file as it was downloaded.</p></div>
      </div>
    {:else if view.s === 'failed'}
      <div bind:this={box} tabindex="-1" role="alert" class="{result} {tone.caution} outline-none">
        <Icon name="alert" class="icon size-5" /><p class={resultTitle}>The check didn’t run</p>
        <div class={resultBody}>
          <p>This server couldn’t be reached or didn’t answer, so nothing was compared. Your file and your books are unchanged.</p>
          <p><button type="button" class={btnOutline} onclick={() => file && void check(file)}>Check again</button></p>
        </div>
      </div>
    {:else}
      {@const a = view.a}
      {#if a.result === 'unchanged'}
        <div bind:this={box} tabindex="-1" role="status" class="{result} {tone.ok} outline-none">
          <Icon name="circle-check" class="icon size-5" /><p class={resultTitle}>Unchanged through {n(a)}</p>
          <div class={resultBody}>
            <p>Recomputed now, the ledger fingerprint at {n(a)} is the one in this file{when ? `, exported ${when}` : ''}.</p>
            {#if seen.hash}
              <div class="grid grid-cols-[max-content_1fr_max-content] items-center gap-x-3 gap-y-1.5 text-[13px] max-md:grid-cols-[1fr_max-content]">
                <span class="{sub} text-xs max-md:col-span-full max-md:mt-1">In the file</span><span class="font-mono text-[13px] [overflow-wrap:anywhere]" title={hashSpaced(seen.hash)}>{hashShort(seen.hash)}</span>
                <span class="bg-[color-mix(in_srgb,var(--positive)_14%,var(--card))] text-positive inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"><Icon name="check" class="size-3" />Match</span>
              </div>
            {/if}
            {#if sinceLine(Number(a.journal_number), headNumber, 'covered by this file')}<p class={sub}>{sinceLine(Number(a.journal_number), headNumber, 'covered by this file')} Export again to cover them.</p>{/if}
          </div>
        </div>
      {:else if a.result === 'changed'}
        <div bind:this={box} tabindex="-1" role="alert" class="{result} {tone.bad} outline-none">
          <Icon name="circle-x" class="icon size-5" /><p class={resultTitle}>Doesn’t match the ledger</p>
          <div class={resultBody}>
            {#if a.code === 'head_differs' || !a.journal_number}
              <p>Recomputed now, the ledger fingerprint at {n(a)} isn’t the one in this file. Either the ledger was rewritten up to there, or the fingerprint in this file was edited.</p>
            {:else}
              <p>Recomputed now, the ledger fingerprint at {seen.number ? jeId(seen.number) : n(a)} isn’t the one in this file. The ledger’s chain first breaks at <span class="font-mono">{jeId(a.journal_number)}</span>: an entry there or after it was changed or removed, or the fingerprint in this file was edited.</p>
            {/if}
            {#if seen.hash}
              <div class="grid grid-cols-[max-content_1fr_max-content] items-center gap-x-3 gap-y-1.5 text-[13px] max-md:grid-cols-[1fr_max-content]">
                <span class="{sub} text-xs max-md:col-span-full max-md:mt-1">In the file</span><span class="font-mono text-[13px] [overflow-wrap:anywhere]" title={hashSpaced(seen.hash)}>{hashShort(seen.hash)}</span>
                <span class="bg-[color-mix(in_srgb,var(--destructive)_14%,var(--card))] text-destructive inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"><Icon name="circle-x" class="size-3" />Differs</span>
              </div>
            {/if}
            <p class={sub}>Compare the file’s fingerprint with the one in the owners’ email{when ? ` from ${when.split(',').slice(0, 2).join(',')}` : ''}: if they’re the same, the file wasn’t edited.</p>
            <p><strong>Keep this file as it is,</strong> and the owners’ email from when it was exported. The weekly ledger check also emails every owner when it finds a break.</p>
          </div>
        </div>
      {:else if a.result === 'not_reached'}
        <div bind:this={box} tabindex="-1" role="alert" class="{result} {tone.bad} outline-none">
          <Icon name="circle-x" class="icon size-5" /><p class={resultTitle}>The ledger ends before this export does</p>
          <div class={resultBody}>
            <p>This export reaches {seen.number ? jeId(seen.number) : 'an entry the ledger no longer has'}, but the ledger now ends at <span class="font-mono">{jeId(a.journal_number ?? '0')}</span>. Posted entries are never removed, so entries have been taken away{when ? ` since ${when.split(',').slice(0, 2).join(',')}` : ''}.</p>
            <p><strong>Keep this file as it is,</strong> and the owners’ email from when it was exported. The weekly ledger check also emails every owner when it finds a break.</p>
          </div>
        </div>
      {:else if a.result === 'no_head'}
        <div bind:this={box} tabindex="-1" role="status" class="{result} {tone.plain} outline-none">
          <Icon name="info" class="icon size-5" /><p class={resultTitle}>Nothing to compare</p>
          <div class={resultBody}><p>This export was taken when {label} had no posted entries, so it carries no ledger fingerprint to check.</p></div>
        </div>
      {:else}
        <div bind:this={box} tabindex="-1" role="alert" class="{result} {tone.caution} outline-none">
          <Icon name="alert" class="icon size-5" /><p class={resultTitle}>This is an export of another entity</p>
          <div class={resultBody}><p>It can only be checked against its own entity’s ledger. Switch to that entity with the selector at the top, then check it there.</p></div>
        </div>
      {/if}
    {/if}
  {/if}
</section>
