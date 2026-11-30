<script lang="ts">
  // A dialog's still wait line, or its finished one: a disc over the words, with no spinner (DESIGN, second-step-dialog.html).
  import type { Snippet } from 'svelte';
  import Icon from '../shell/Icon.svelte';
  import type { IconName } from '../shell/icons';

  let { icon = 'key', children }: { icon?: IconName; children: Snippet } = $props();
</script>

<div role="status" class="text-muted-foreground flex flex-col items-center gap-3 py-2 text-center text-[13px]">
  <span class="bg-secondary text-secondary-foreground inline-flex size-14 items-center justify-center rounded-full"><Icon name={icon} class="size-6" /></span>
  <span>{@render children()}</span>
</div>
