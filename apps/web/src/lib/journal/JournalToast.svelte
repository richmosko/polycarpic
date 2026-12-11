<script lang="ts" module>
  export type Note =
    | { kind: 'posted'; jid: string; text: string; amount: string; entryId: string }
    | { kind: 'opening'; jid: string; text: string; amount: string; entryId: string }
    | { kind: 'corrected'; original: string; reversal: string; replacement: string; entryId: string };
</script>

<script lang="ts">
  // The toast after a hand entry posts or is corrected, with View (DESIGN § Journal entries by hand, Posting).
  import Icon from '../shell/Icon.svelte';

  let { note, onview, href }: { note: Note; onview?: () => void; href?: string } = $props();
</script>

<div class="toast" role="status">
  <span class="icon toast-icon"><Icon name="circle-check" class="" /></span>
  {#if note.kind === 'posted'}
    <span>Posted as <span class="mono">{note.jid}</span> · {note.text}{' '}<span class="toast-amount">{note.amount}</span></span>
  {:else if note.kind === 'opening'}
    <span>Opening balance posted as <span class="mono">{note.jid}</span> · {note.text}{' '}<span class="toast-amount">{note.amount}</span></span>
  {:else}
    <span>Corrected <span class="mono">{note.original}</span>: reversed by <span class="mono">{note.reversal}</span>, replaced by <span class="mono">{note.replacement}</span></span>
  {/if}
  {#if href}
    <a class="toast-action" {href}>View</a>
  {:else}
    <button class="link-btn toast-action" type="button" onclick={onview}>View</button>
  {/if}
</div>
