<script lang="ts">
  // The contra badge (DESIGN § Contra accounts, The list badge): "Contra · Cr" from the account's stored side, never from its class.
  import { CONTRA_COPY as K } from './copy';

  type Cls = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  let { side, cls }: { side: 'debit' | 'credit'; cls: Cls } = $props();
</script>

<span class="contra-badge border-border text-foreground inline-flex items-center rounded-full border px-2 py-px align-middle text-[11px] leading-4 font-medium" title={K.tip(side, cls)}
  >Contra · <abbr title={side}>{side === 'debit' ? 'Dr' : 'Cr'}</abbr></span
>

<style>
  .contra-badge {
    white-space: nowrap;
  }
  .contra-badge abbr {
    text-decoration: none;
    font-family: var(--font-mono);
  }
</style>
