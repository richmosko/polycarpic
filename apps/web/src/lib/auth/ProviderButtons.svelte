<script lang="ts">
  // "Continue with Google" / "Continue with GitHub" (DESIGN 5.15): only the configured ones, always in this order. A blocked button stays
  // focusable (aria-disabled, never disabled) and does nothing when pressed.
  import type { Snippet } from 'svelte';
  import ProviderMark from './ProviderMark.svelte';
  import { PROVIDER_NAME, PROVIDER_ORDER, type Provider } from './notice';

  let {
    providers,
    opening,
    blocked = false,
    describedby,
    onchoose,
    lead,
  }: {
    /** Drawn first in the row: Sign in's passkey button and its help line (DESIGN 5.16). */
    lead?: Snippet;
    providers: readonly Provider[];
    /** The provider whose hand-off is in flight. */
    opening: Provider | null;
    blocked?: boolean;
    describedby?: string;
    onchoose: (provider: Provider) => void;
  } = $props();

  const shown = $derived(PROVIDER_ORDER.filter((p) => providers.includes(p)));
</script>

<div class="auth-oauth-row">
  {@render lead?.()}
  {#each shown as p (p)}
    {@const off = blocked || opening !== null}
    <button
      type="button"
      class="btn btn-dark"
      aria-busy={opening === p ? 'true' : undefined}
      aria-disabled={off ? 'true' : undefined}
      aria-describedby={blocked ? describedby : undefined}
      onclick={() => !off && onchoose(p)}
    >
      <span class="oauth-glyph" aria-hidden="true"><ProviderMark provider={p} /></span>{opening === p ? `Opening ${PROVIDER_NAME[p]}…` : `Continue with ${PROVIDER_NAME[p]}`}
    </button>
  {/each}
</div>
