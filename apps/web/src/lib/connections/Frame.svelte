<script lang="ts">
  // The dialog shell of the Connections page (DESIGN `.je-modal.conn-dialog`): a title with an optional step label, the close button, a body and a
  // footer. The same bits-ui dialog the Entities confirm uses, so focus is trapped, Escape closes, and focus goes back to the opener.
  import { Dialog } from 'bits-ui';
  import type { Snippet } from 'svelte';
  import Icon from '../shell/Icon.svelte';

  let {
    title,
    step,
    wide = false,
    busy = false,
    returnFocus,
    onclose,
    children,
    footer,
    heading,
  }: {
    title: string;
    step?: string;
    wide?: boolean;
    /** A request is in flight: Escape and the close button wait for it. */
    busy?: boolean;
    returnFocus: () => HTMLElement | null;
    onclose: () => void;
    children: Snippet;
    footer: Snippet;
    /** Drawn as the title instead of `title`, for a title with markup (Move's number in mono). */
    heading?: Snippet;
  } = $props();
  // svelte-ignore state_referenced_locally
  const focusBack = returnFocus;
</script>

<Dialog.Root open={true} onOpenChange={(o) => !o && !busy && onclose()}>
  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-40 bg-black/40 dark:bg-black/60" />
    <Dialog.Content
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        focusBack()?.focus();
      }}
      class="bg-card text-card-foreground dark:border-border fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100svh-1.5rem)] {wide ? 'w-[min(640px,calc(100vw-1.5rem))]' : 'w-[min(560px,calc(100vw-1.5rem))]'} -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg p-5 shadow-lg md:p-7 dark:border"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          {#if step}<span class="text-muted-foreground mb-0.5 block text-xs">{step}</span>{/if}
          <Dialog.Title class="text-lg font-semibold break-words">{#if heading}{@render heading()}{:else}{title}{/if}</Dialog.Title>
        </div>
        <button type="button" aria-label="Close" aria-disabled={busy ? 'true' : undefined} onclick={() => !busy && onclose()} class="hover:bg-accent focus-visible:ring-ring -mt-1 -mr-1 rounded-md p-1.5 focus-visible:ring-2 focus-visible:outline-none">
          <Icon name="x" class="size-4" />
        </button>
      </div>
      <!-- 4px of room each side, so a field's focus ring is not clipped by the scrolling body; the content stays where it was. -->
      <div class="-mx-1 mt-2 min-h-0 flex-1 overflow-y-auto px-1 text-sm">{@render children()}</div>
      <div class="mt-5 flex flex-wrap items-center justify-end gap-2 max-md:[&>span]:w-full">{@render footer()}</div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
