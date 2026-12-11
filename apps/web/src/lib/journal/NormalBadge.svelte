<script lang="ts">
  // The normal-balance badge: Dr for assets and expenses, Cr for liabilities, equity and income. It comes from the account's class, never from a line's side.
  import type { EntryClass } from './types';
  import { normalSide } from './model';

  let { cls, class: extra = '' }: { cls: EntryClass; class?: string } = $props();
  const side = $derived(normalSide(cls));
  const word = $derived(side === 'debit' ? 'debit' : 'credit');
</script>

<span
  class="border-border text-muted-foreground inline-flex min-w-[2.6em] flex-none items-center justify-center rounded-full border px-2 py-0.5 text-xs leading-none font-medium {extra}"
  title="Normal balance: {word}. A {word} raises it.">{side === 'debit' ? 'Dr' : 'Cr'}<span class="sr-only">, normal balance {word}</span></span
>
