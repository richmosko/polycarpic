<script lang="ts">
  // The normal side of an account, Dr or Cr, read from its stored side. Plain text: an abbreviation with its meaning on hover.
  import type { Side } from '../transactions/types';

  let { side, title = undefined, class: extra = 'font-mono no-underline' }: { side: Side; title?: string; class?: string } = $props();
  const word = $derived(side === 'debit' ? 'debit' : 'credit');
</script>

<abbr class={extra} title={title ?? `${word}: a ${word} raises it`}>{side === 'debit' ? 'Dr' : 'Cr'}</abbr>
