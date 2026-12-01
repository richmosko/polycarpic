<script lang="ts">
  // The one dialog surface of the invitation and offer flows (DESIGN 5.17): a title, an optional subtitle, and the caller's body.
  import { Dialog } from 'bits-ui';
  import type { Snippet } from 'svelte';

  let {
    title,
    subtitle,
    returnFocus,
    onclose,
    children,
  }: {
    title: string;
    subtitle?: string;
    /** Where focus goes as the dialog closes, for a caller whose opener may be gone by then. */
    returnFocus?: () => HTMLElement | null;
    onclose: () => void;
    children: Snippet;
  } = $props();
  // Read once: it is called as the dialog goes, when the caller's state is already cleared.
  // svelte-ignore state_referenced_locally
  const focusBack = returnFocus;
</script>

<Dialog.Root open={true} onOpenChange={(o) => !o && onclose()}>
  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-40 bg-black/40 dark:bg-black/60" />
    <Dialog.Content
      onCloseAutoFocus={(e) => {
        const to = focusBack?.();
        if (!to?.isConnected) return;
        e.preventDefault();
        to.focus();
      }}
      class="bg-card text-card-foreground dark:border-border fixed top-1/2 left-1/2 z-50 max-h-[calc(100svh-1.5rem)] w-[min(520px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg p-5 text-sm break-words shadow-lg md:p-7 dark:border"
    >
      <Dialog.Title class="text-lg font-semibold">{title}</Dialog.Title>
      {#if subtitle}<Dialog.Description class="text-muted-foreground mt-1 text-sm">{subtitle}</Dialog.Description>{/if}
      <div class="mt-4">{@render children()}</div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
