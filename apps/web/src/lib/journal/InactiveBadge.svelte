<script lang="ts">
  // The chart's Inactive badge, where an inactive account can still be named (DESIGN § Journal entries by hand, Inactive accounts where they still appear).
  import { INACTIVE_COPY as I } from '../accounts/copy-manage';
</script>

<span class="border-border text-muted-foreground inline-flex flex-none items-center rounded-full border px-2 py-0.5 align-middle text-xs leading-none font-normal" title={I.badgeTip}
  >{I.badge}<span class="sr-only">. {I.badgeTip}</span></span
>
