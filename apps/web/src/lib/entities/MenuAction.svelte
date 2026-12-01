<script lang="ts">
  // One action of a row's menu, as the element bits-ui's Item renders through its `child` snippet. bits sets its own aria-disabled from
  // its `disabled` prop, which would also take the item out of the arrow keys' reach; an unavailable action stays reachable so its
  // reason is read, so both attributes are written here, after bits' props.
  import type { Snippet } from 'svelte';

  let {
    item,
    unavailable,
    reasonId,
    children,
  }: { item: Record<string, unknown>; unavailable: boolean; reasonId: string; children?: Snippet } = $props();
</script>

<div {...item} aria-disabled={unavailable ? 'true' : undefined} aria-describedby={unavailable ? reasonId : undefined}>{@render children?.()}</div>
