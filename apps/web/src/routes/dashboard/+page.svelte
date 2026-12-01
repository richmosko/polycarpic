<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import { holdReturn, returnPath, takeReturn } from '../../lib/auth/reauth-return';
  import EmptyState from '../../lib/shell/EmptyState.svelte';
  import Icon from '../../lib/shell/Icon.svelte';
  import OfferBanner from '../../lib/notifications/OfferBanner.svelte';
  import { holdRaised, isRoleOffer, type MyOffer } from '../../lib/notifications/offer';
  import SecondStepSetup from '../../lib/second-step/SecondStepSetup.svelte';
  import { setUpCopy } from '../invitation/[id]/offer-page';

  let { data } = $props();
  /** The waiting offer the set-up dialog opened for; held so the dialog outlives the banner it turns off. */
  let settingUp = $state<MyOffer | null>(null);
  let dismissed = $state(false);

  // "Sign in again" from Confirm it's you lands here when the sign-in carried no `next` (seceng C5).
  onMount(() => {
    const back = takeReturn(page.data.session?.user.id ?? '');
    if (!back) return;
    holdReturn(back);
    void goto(returnPath(back), { replaceState: true });
  });
</script>

<!-- The dialog stays mounted while its own set-up turns the banner off: its last step is still on screen. -->
{#if data.banner && !dismissed}
  {@const banner = data.banner}
  <OfferBanner {banner} onsetup={() => banner.kind !== 'joined' && (settingUp = banner.offer)} ondismiss={() => (dismissed = true)} />
{/if}

<EmptyState title="Dashboard" />

{#if settingUp}
  {@const words = setUpCopy(settingUp)}
  <SecondStepSetup
    resume={data.resume}
    subtitle={words.subtitle}
    passwordNote={words.passwordNote}
    next="/dashboard?entity={settingUp.entityId}&joined=1"
    hasPassword={data.hasPassword}
    resetCodeNeeded={data.resetCodeNeeded}
    onfinish={() => {
      if (settingUp && isRoleOffer(settingUp)) holdRaised(settingUp.entityId);
      settingUp = null;
    }}
    onclose={() => (settingUp = null)}
  />
{/if}
