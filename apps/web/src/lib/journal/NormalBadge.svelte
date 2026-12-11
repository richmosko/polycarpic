<script lang="ts">
  // The normal-balance badge: Dr for an account a debit raises, Cr for one a credit raises. It reads the account's stored side, never a line's side.
  import type { Side } from '../transactions/types';

  let { side, class: extra = '' }: { side: Side; class?: string } = $props();
  const word = $derived(side === 'debit' ? 'debit' : 'credit');
</script>

<span
  class="border-border text-muted-foreground inline-flex min-w-[2.6em] flex-none items-center justify-center rounded-full border px-2 py-0.5 text-xs leading-none font-medium {extra}"
  title="Normal balance: {word}. A {word} raises it.">{side === 'debit' ? 'Dr' : 'Cr'}<span class="sr-only">, normal balance {word}</span></span
>
