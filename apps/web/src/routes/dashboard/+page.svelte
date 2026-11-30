<script lang="ts">
  import EmptyState from '../../lib/shell/EmptyState.svelte';
  import Icon from '../../lib/shell/Icon.svelte';
  import SecondStepSetup from '../../lib/second-step/SecondStepSetup.svelte';

  let { data } = $props();
  let open = $state(false);
</script>

<!-- The dialog stays mounted while its own set-up turns the banner off: its last step is still on screen. -->
{#if data.invitationWaiting}
  <div role="status" class="bg-secondary text-secondary-foreground mb-4 flex flex-wrap items-center gap-2 rounded-md px-4 py-2.5 text-[13px]">
    <Icon name="mail" class="size-4 shrink-0" />
    <span class="min-w-0 flex-1 basis-60"><strong>An invitation is waiting for you.</strong> Set up multi-factor authentication to open it: a quick check that it’s really you, usually Face ID or your fingerprint.</span>
    <button type="button" aria-haspopup="dialog" onclick={() => (open = true)} class="bg-primary text-primary-foreground focus-visible:ring-ring shrink-0 rounded-md px-3 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none">Set up multi-factor authentication</button>
  </div>
{/if}

<EmptyState title="Dashboard" />

{#if open}
  <!-- "/" takes the newly seated person to the entity shared with them. -->
  <SecondStepSetup resume={data.resume} next="/" hasPassword={data.hasPassword} resetCodeNeeded={data.resetCodeNeeded} onclose={() => (open = false)} />
{/if}
