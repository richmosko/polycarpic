<script lang="ts">
  // The contra switch of Add an account and Edit account (DESIGN § Contra accounts, The switch): its label, its explanation for the class it offsets,
  // the reason it is locked when it is, and the "Normal balance Dr/Cr" line that follows it. The dialog owns the value and what it sends.
  import Icon from '../shell/Icon.svelte';
  import NormalBadge from '../journal/NormalBadge.svelte';
  import { CONTRA_COPY as K } from './copy';

  type Cls = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  let {
    cls,
    on,
    lock = null,
    disabled = false,
    onchange,
  }: {
    /** The class it would offset: Under's. Null before Under has a value; the switch is then disabled and says so. */
    cls: Cls | null;
    on: boolean;
    /** Why it can't change, bold lead and the rest; null when it can. */
    lock?: { lead: string; rest: string } | null;
    /** A request is in flight. */
    disabled?: boolean;
    onchange: (on: boolean) => void;
  } = $props();

  const locked = $derived(lock !== null);
  const describedby = $derived(['contra-help', locked ? 'contra-lock' : ''].filter(Boolean).join(' '));
  function toggle() {
    if (cls === null || locked || disabled) return;
    onchange(!on);
  }
</script>

<div data-testid="contra-field">
  <div class="contra-row">
    <button
      class="contra-switch"
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby="contra-l"
      aria-describedby={describedby}
      disabled={cls === null || disabled}
      aria-disabled={locked ? 'true' : undefined}
      onclick={toggle}
    ></button>
    <div class="min-w-0">
      <span class="block text-sm font-medium" id="contra-l">{K.label} <span class="text-muted-foreground font-normal">{K.term}</span></span>
      <p class="text-muted-foreground m-0 mt-0.5 text-xs" id="contra-help">{cls === null ? K.before : K.help(cls)}</p>
      {#if lock}
        <p class="text-muted-foreground m-0 mt-1.5 flex items-start gap-1.5 text-xs" id="contra-lock">
          <Icon name="lock" class="mt-px size-3.5 shrink-0" /><span><strong class="text-foreground font-semibold">{lock.lead}</strong>{lock.rest}</span>
        </p>
      {/if}
    </div>
  </div>
  {#if cls !== null}
    <div class="contra-side text-[13px]" aria-live="polite" data-testid="contra-side">Normal balance <NormalBadge side={K.side(cls, on)} />{K.sideLine(cls, on)}</div>
  {/if}
</div>

<style>
  .contra-row {
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }
  .contra-switch {
    position: relative;
    flex-shrink: 0;
    width: 36px;
    height: 20px;
    margin-top: 1px;
    padding: 0;
    border: none;
    border-radius: 999px;
    background: var(--input);
    cursor: pointer;
    transition: background 120ms ease;
  }
  .contra-switch::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--card);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shade) 20%, transparent);
    transition: transform 120ms ease;
  }
  .contra-switch[aria-checked='true'] {
    background: var(--primary);
  }
  .contra-switch[aria-checked='true']::after {
    transform: translateX(16px);
    background: var(--primary-foreground);
  }
  .contra-switch:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }
  .contra-switch:disabled,
  .contra-switch[aria-disabled='true'] {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .contra-side {
    margin: 8px 0 0 48px;
  }
  @media (max-width: 760px) {
    .contra-side {
      margin-left: 0;
    }
  }
</style>
