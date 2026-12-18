<script lang="ts">
  // The (i) beside a control in the map cards (DESIGN 5.19 `.fs-info` and `.fs-pop`): a button that opens a small pop-over on tap, click, Enter or
  // Space, and closes it on Escape (which the dialog under it never sees) or a press outside. Refusals and field errors never go in here.
  import type { Snippet } from 'svelte';
  import Icon from '../shell/Icon.svelte';

  let { label, id, children }: { label: string; id: string; children: Snippet } = $props();
  let open = $state(false);
  let button: HTMLButtonElement | undefined = $state();

  function away(node: HTMLElement) {
    const press = (e: PointerEvent) => {
      if (e.target instanceof Node && !node.contains(e.target)) open = false;
    };
    document.addEventListener('pointerdown', press, true);
    return { destroy: () => document.removeEventListener('pointerdown', press, true) };
  }
  /** Keeps the open pop-over whole inside the box that would clip it: the nearest scrolling or dialog ancestor, else the window. */
  function fit(node: HTMLElement) {
    const place = () => {
      node.style.left = '0px';
      const clip = node.parentElement?.parentElement?.closest<HTMLElement>('.overflow-y-auto, [role="dialog"]');
      const b = clip ? clip.getBoundingClientRect() : { left: 0, right: document.documentElement.clientWidth };
      const pad = 8;
      node.style.width = `${Math.min(300, b.right - b.left - 2 * pad)}px`;
      const r = node.getBoundingClientRect();
      let shift = 0;
      if (r.right > b.right - pad) shift = b.right - pad - r.right;
      if (r.left + shift < b.left + pad) shift = b.left + pad - r.left;
      node.style.left = `${shift}px`;
    };
    place();
    window.addEventListener('resize', place);
    return { destroy: () => window.removeEventListener('resize', place) };
  }
  function key(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return;
    e.stopPropagation();
    e.preventDefault();
    open = false;
    button?.focus();
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<span class="fs-info-wrap relative inline-flex align-middle" onkeydown={key} use:away>
  <button
    bind:this={button}
    type="button"
    class="text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:ring-ring inline-flex size-6 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none max-md:size-9"
    aria-label={label}
    aria-expanded={open}
    aria-controls={id}
    onclick={() => (open = !open)}
  >
    <Icon name="info" class="size-3.5" />
  </button>
  {#if open}
    <div
      {id}
      role="dialog"
      aria-label={label}
      use:fit
      class="fs-pop bg-popover text-popover-foreground border-border absolute top-full left-0 z-50 mt-1 grid w-[300px] gap-2 rounded-md border p-3 text-left font-sans text-[13px] leading-snug font-normal tracking-normal normal-case whitespace-normal shadow-md"
    >
      {@render children()}
    </div>
  {/if}
</span>
