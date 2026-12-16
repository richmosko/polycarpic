<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import { holdReturn, returnPath, takeReturn } from '../../lib/auth/reauth-return';
  import AccountsCard from '../../lib/dashboard/AccountsCard.svelte';
  import NetWorthHero from '../../lib/dashboard/NetWorthHero.svelte';
  import RecentActivity from '../../lib/dashboard/RecentActivity.svelte';
  import SummaryCard from '../../lib/dashboard/SummaryCard.svelte';
  import EmptyState from '../../lib/shell/EmptyState.svelte';
  import { withEntity } from '../../lib/shell/shell-data';
  import OfferBanner from '../../lib/notifications/OfferBanner.svelte';
  import type { MyOffer } from '../../lib/notifications/offer';
  import SecondStepSetup from '../../lib/second-step/SecondStepSetup.svelte';
  import { setUpCopy } from '../invitation/[id]/offer-page';
  import { formatMoney } from '../../lib/format/money';

  let { data } = $props();
  const eyebrowLink =
    'text-muted-foreground hover:text-foreground focus-visible:text-foreground focus-visible:ring-ring inline-flex gap-1.5 rounded-sm font-mono text-[11px] font-medium tracking-[0.06em] uppercase hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:outline-none';
  /** The waiting offer the set-up dialog opened for; held so the dialog outlives the banner it turns off. */
  let settingUp = $state<MyOffer | null>(null);
  let dismissed = $state(false);
  /** The hero's range, which the account rows' sparklines follow (DESIGN §5.2). */
  let range = $state<'1m' | '1y'>('1m');
  const spanOf = (pts: { date: string }[]): { first: string; last: string } | null => (pts.length > 0 ? { first: pts[0]!.date, last: pts[pts.length - 1]!.date } : null);

  // "Sign in again" from Confirm it's you lands here when the sign-in carried no `next` (seceng C5).
  onMount(() => {
    const back = takeReturn(page.data.session?.user.id ?? '');
    if (!back) return;
    holdReturn(back);
    void goto(returnPath(back), { replaceState: true });
  });
</script>

<svelte:head>{#if data.dash}<title>Dashboard · Polycarpic</title>{/if}</svelte:head>

<!-- The dialog stays mounted while its own set-up turns the banner off: its last step is still on screen. -->
{#if data.banner && !dismissed}
  {@const banner = data.banner}
  <OfferBanner {banner} onsetup={() => banner.kind !== 'joined' && (settingUp = banner.offer)} ondismiss={() => (dismissed = true)} />
{/if}

{#if data.dash}
  {@const d = data.dash}
  {#key d.entityId}
    <NetWorthHero entity={d.entityId} figure={formatMoney(d.netWorth)} change={d.change} hasEntries={d.hasEntries} series={d.series} bind:range />
    <div class="mb-6 grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-6 max-md:grid-cols-1">
      <AccountsCard entity={d.entityId} groups={d.accounts} hasAccounts={d.hasAccounts} canManage={d.canManage} {range} span={spanOf(d.series[range])} now={d.now} />
      <SummaryCard entity={d.entityId} assets={d.summary.assets} liabilities={d.summary.liabilities} />
    </div>
    <div class="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-6 max-md:grid-cols-1">
      <RecentActivity entity={d.entityId} rows={d.recent} hasAccounts={d.hasAccounts} canManage={d.canManage} />
      <div class="grid gap-6">
        <section class="bg-card text-card-foreground border-border rounded-lg border p-6 shadow-xs" data-testid="pending-tax">
          <h2><a href={withEntity('/tax', d.entityId)} class="{eyebrowLink}">Pending tax liability <span aria-hidden="true">→</span></a></h2>
          <p class="text-muted-foreground py-2 text-[13px]">Not set up yet. This card will show your pending tax liability, safe-harbor gap and next due date.</p>
        </section>
        <section class="bg-card text-card-foreground border-border rounded-lg border p-6 shadow-xs" data-testid="asset-allocation">
          <h2><a href={withEntity('/allocation', d.entityId)} class="{eyebrowLink}">Asset allocation <span aria-hidden="true">→</span></a></h2>
          <p class="text-muted-foreground py-2 text-[13px]">Not set up yet. This card will compare your actual asset allocation with your target.</p>
        </section>
      </div>
    </div>
  {/key}
{:else}
  <EmptyState title="Dashboard" />
{/if}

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
      settingUp = null;
    }}
    onclose={() => (settingUp = null)}
  />
{/if}
