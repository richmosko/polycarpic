<script lang="ts" module>
  export type Note =
    | { kind: 'posted'; jid: string; text: string; amount: string; entryId: string }
    | { kind: 'adjustment'; jid: string; text: string; amount: string; entryId: string }
    | { kind: 'opening'; jid: string; text: string; amount: string; entryId: string }
    | { kind: 'corrected'; original: string; reversal: string; replacement: string; entryId: string }
    | { kind: 'category'; to: string; original: string; reversal: string; replacement: string; entryId: string }
    | { kind: 'ungrouped'; original: string; reversal: string; entries: string[]; entryId: string }
    | { kind: 'combined'; originals: string[]; entry: string; entryId: string };
</script>

<script lang="ts">
  // The toast after a hand entry posts or is corrected, with View (DESIGN § Journal entries by hand, Posting).
  import '../transactions/transactions.css';
  import './journal.css';
  import Icon from '../shell/Icon.svelte';
  import Toast from '../shell/Toast.svelte';

  // `note` is bound: the toast's own timer clears it (POLY-169 I6), as the x does through `ondismiss`.
  let { note = $bindable(), onview, href, ondismiss }: { note: Note | null; onview?: () => void; href?: string; ondismiss: () => void } = $props();
</script>

<!-- The host class gives the toast its rules wherever the page mounts it: they are all scoped under .txn, and Transactions mounts it beside that root, not in it. -->
<div class="txn">
<Toast bind:value={note} {ondismiss}>{#if note}
  <span class="icon toast-icon"><Icon name="circle-check" class="" /></span>
  {#if note.kind === 'posted'}
    <span>Posted as <span class="mono">{note.jid}</span> · {note.text}{' '}<span class="toast-amount">{note.amount}</span></span>
  {:else if note.kind === 'adjustment'}
    <span>Adjustment posted as <span class="mono">{note.jid}</span> · {note.text}{' '}<span class="toast-amount">{note.amount}</span></span>
  {:else if note.kind === 'opening'}
    <span>Opening balance posted as <span class="mono">{note.jid}</span> · {note.text}{' '}<span class="toast-amount">{note.amount}</span></span>
  {:else if note.kind === 'category'}
    <span>Category changed to <strong>{note.to}</strong>. <span class="mono">{note.original}</span> reversed by <span class="mono">{note.reversal}</span>, replaced by <span class="mono">{note.replacement}</span></span>
  {:else if note.kind === 'ungrouped'}
    <span>Ungrouped <span class="mono">{note.original}</span> into {#each note.entries as e, i (e)}{#if i > 0}{i === note.entries.length - 1 ? ' and ' : ', '}{/if}<span class="mono">{e}</span>{/each}; reversed by <span class="mono">{note.reversal}</span></span>
  {:else if note.kind === 'combined'}
    <span>Combined {#each note.originals as e, i (e)}{#if i > 0}{i === note.originals.length - 1 ? ' and ' : ', '}{/if}<span class="mono">{e}</span>{/each} into <span class="mono">{note.entry}</span>; each reversed</span>
  {:else}
    <span>Corrected <span class="mono">{note.original}</span>: reversed by <span class="mono">{note.reversal}</span>, replaced by <span class="mono">{note.replacement}</span></span>
  {/if}
  {#if href}
    <a class="toast-action" {href}>View</a>
  {:else}
    <button class="link-btn toast-action" type="button" onclick={onview}>View</button>
  {/if}{/if}
</Toast>
</div>
