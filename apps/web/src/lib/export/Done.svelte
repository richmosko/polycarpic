<script lang="ts">
  // #done, #done-empty, #done-unposted: shown only after the stream ended cleanly and the receipt read afterwards matches this download (RV2).
  // The checksum and the head are the receipt's; the page computes none (RV7).
  import { onMount } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import Fingerprint from './Fingerprint.svelte';
  import { bytesLabel, count, hashSpaced, whenLabel } from './format';
  import { btnOutline, card, cardHeadBadge, cardTitle, fileRow, mono, sub, wide } from './styles';

  let {
    kind,
    label,
    name,
    fileName,
    bytes,
    at,
    head,
    sha256,
    rawImports,
    drafts,
    ondone,
  }: {
    kind: 'done' | 'empty' | 'unposted';
    /** `Mosko (Person)`, and the name alone for the sentences that read better without the type. */
    label: string;
    name: string;
    fileName: string;
    bytes: number;
    at: string;
    head: { number: string; alg: number; hash: string } | null;
    sha256: string;
    rawImports: number;
    drafts: number;
    ondone: () => void;
  } = $props();

  let el = $state<HTMLElement>();
  onMount(() => el?.focus());
  const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;
</script>

<section bind:this={el} tabindex="-1" aria-labelledby="dn-title" class="{card} outline-none">
  <div class={cardHeadBadge}>
    <h2 class={cardTitle} id="dn-title">Export saved</h2>
    <span class="bg-[color-mix(in_srgb,var(--positive)_14%,var(--card))] text-positive inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"><Icon name="check" class="size-3" />Recorded</span>
  </div>
  <div class={fileRow}>
    <Icon name="file" class="text-muted-foreground size-5 shrink-0" />
    <span class={mono}>{fileName}</span>
    <span class="text-muted-foreground text-xs">{bytesLabel(bytes)} · {whenLabel(at)} · saved by your browser to Downloads</span>
  </div>
  <div class="mt-4">
    {#if kind === 'done' && head}
      <Fingerprint id="dn-fp" number={head.number} alg={head.alg} hash={head.hash} />
    {:else}
      <div role="group" aria-labelledby="dn-fp" class="flex flex-col gap-2.5 rounded-lg border border-[color-mix(in_srgb,var(--primary)_30%,var(--border))] bg-[color-mix(in_srgb,var(--primary)_5%,var(--card))] px-[18px] py-4">
        <div class="flex items-center gap-3"><span class="text-muted-foreground text-xs font-medium tracking-[0.06em] uppercase" id="dn-fp">Ledger fingerprint</span><span class="border-border text-muted-foreground rounded-full border px-2 py-0.5 text-xs">None yet</span></div>
        {#if kind === 'empty'}
          <p class="text-foreground m-0 text-sm">{name} has nothing posted or imported yet, so there is nothing to fingerprint. The file holds its accounts.</p>
        {:else}
          <p class="text-foreground m-0 text-sm">{name} has no posted entries yet, so there is nothing to fingerprint. The file holds its accounts, {plural(rawImports, 'raw import', 'raw imports')} and {plural(drafts, 'draft', 'drafts')}, but they aren’t posted, so no fingerprint covers them.</p>
        {/if}
        <p class="text-muted-foreground m-0 max-w-[70ch] text-xs">The ledger fingerprint is a code computed from every posted entry, in order (a SHA-256 hash chain). The first export after an entry is posted carries one.</p>
      </div>
    {/if}
  </div>
  <div role="note" class="border-border bg-muted text-muted-foreground mt-3 flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px]">
    <Icon name="mail" class="mt-px size-4 shrink-0" />
    {#if kind === 'done'}
      <span>We’ve emailed this fingerprint and the file checksum to every owner of {label}, you included: a copy held outside this server.</span>
    {:else}
      <span>We’ve emailed every owner of {name} that it was exported, with the file checksum.</span>
    {/if}
  </div>
  {#if kind === 'done'}
    <ol class="m-0 mt-4 flex list-none flex-col gap-3 p-0 text-sm" aria-label="How to keep it">
      {#each [['Keep the file somewhere safe.', 'Copy it to a drive or a cloud folder you control, not only the computer it downloaded to. It holds your complete books, so keep it as safely as a bank statement.'], ['Keep the email.', 'It holds the same ledger fingerprint and the file checksum, outside this server. If the file and this server were both changed later, the email still shows it.'], ['Check it later.', 'Check an export, below, is a quick look on this server. The file and the email are the record that doesn’t depend on it.']] as [t, d], i (i)}
        <li class="grid grid-cols-[24px_1fr] gap-2.5">
          <span aria-hidden="true" class="bg-secondary text-secondary-foreground flex size-6 items-center justify-center rounded-full text-xs font-semibold">{i + 1}</span>
          <span><strong class="block">{t}</strong><span class="text-muted-foreground text-[13px]">{d}</span></span>
        </li>
      {/each}
    </ol>
  {/if}
  <details class="mt-4">
    <summary class="{sub} cursor-pointer">File checksum (SHA-256)</summary>
    <p class="text-muted-foreground mt-1.5 text-xs">A code computed from the file itself, also in the email. It tells this exact file apart from any copy that was changed: <span class="font-mono text-xs [overflow-wrap:anywhere]">{hashSpaced(sha256)}</span></p>
  </details>
  <div class="mt-4 flex flex-wrap items-center justify-between gap-4">
    <span class={sub}>The file isn’t kept on the server. To get another copy, export again.</span>
    <button type="button" class="{btnOutline} {wide}" onclick={ondone}>Done</button>
  </div>
</section>
