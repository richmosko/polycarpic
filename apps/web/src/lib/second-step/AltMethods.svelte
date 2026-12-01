<script lang="ts">
  // Confirm it's you: the two other ways to pass, a matched pair of quiet buttons (DESIGN, step-up; screen.css `.alt-methods`):
  // one baseline, no separator, one per line on a phone.
  import Icon from '../shell/Icon.svelte';

  let { onpasskey, onbackup }: { onpasskey: () => void; onbackup: () => void } = $props();

  const quiet = 'text-foreground focus-visible:ring-ring inline-flex items-center gap-2 rounded-md py-1.5 text-[13px] font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none';
</script>

<div class="-mt-1 mb-1 flex flex-wrap items-center gap-x-5 gap-y-1 max-md:flex-col max-md:items-start max-md:gap-0">
  <button type="button" class={quiet} onclick={onpasskey}><Icon name="key" class="size-4 shrink-0" />Use a passkey instead</button>
  <button type="button" class={quiet} onclick={onbackup}><Icon name="list-ordered" class="size-4 shrink-0" />Use a backup code</button>
</div>
