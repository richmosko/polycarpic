<script lang="ts">
  // "At <provider>" and "In <entity>", then one card per provider account (DESIGN 5.19 `.conn-map-row.conn-card`), shared by New connection and
  // Change accounts…. The options are the page's own list; nothing is typed here but a created account's fields and a feed start.
  import InfoPop from './InfoPop.svelte';
  import MapCard from './MapCard.svelte';
  import { CHOICES_INFO, CREATE, type CardState, type Refusal } from './map-cards';
  import type { MappedAccount, Target } from './types';

  let {
    provider,
    entity,
    accounts,
    targets,
    cards = $bindable(),
    historyDays,
    today,
    refusedDays = {},
    refusals = {},
    saved = {},
    arriving = {},
    disabled = false,
    tried = false,
  }: {
    provider: string;
    entity: string;
    accounts: MappedAccount[];
    targets: Target[];
    /** Provider account id → its card. */
    cards: Record<string, CardState>;
    historyDays: number | null;
    today: string;
    refusedDays?: Record<string, string>;
    refusals?: Record<string, Refusal>;
    saved?: Record<string, { name: string; mask: string | null; added: boolean; feedStart: string | null; already?: boolean }>;
    arriving?: Record<string, string>;
    disabled?: boolean;
    tried?: boolean;
  } = $props();

  const target = (id: string) => targets.find((t) => t.id === id);
  const chosen = (a: MappedAccount) => (cards[a.id]?.choice === CREATE ? (cards[a.id]?.createdId ?? CREATE) : cards[a.id]?.choice || null);
  /** The card stays on the account it already feeds: its feed start is shown, not asked. */
  const fedBy = (a: MappedAccount) => (a.tracked && a.custodialAccountId !== null && a.custodialAccountId === chosen(a) ? (target(a.custodialAccountId)?.feed?.openStart ?? null) : null);
  /** Not tracked (or another account) on the last provider account that feeds an open range. */
  const ends = (a: MappedAccount) => {
    const was = a.tracked ? a.custodialAccountId : null;
    if (!was || chosen(a) === was) return null;
    const t = target(was);
    const others = accounts.some((o) => o.id !== a.id && o.tracked && o.custodialAccountId === was && chosen(o) === was);
    return t?.feed?.openStart && !others ? { name: t.name, start: t.feed.openStart } : null;
  };
</script>

<div class="text-muted-foreground grid grid-cols-[1fr_220px] gap-3 pb-2 font-mono text-[11px] font-medium tracking-[0.06em] uppercase max-[760px]:hidden">
  <span>At {provider}</span>
  <span class="inline-flex items-center gap-1">In {entity}<InfoPop label={CHOICES_INFO.label} id="map-choices-about">{#each CHOICES_INFO.body as p (p)}<p class="m-0">{p}</p>{/each}</InfoPop></span>
</div>
<div>
  {#each accounts as a (a.id)}
    {#if cards[a.id]}
      <MapCard
        {a}
        {provider}
        {entity}
        {targets}
        bind:card={cards[a.id]!}
        {historyDays}
        {today}
        fed={fedBy(a)}
        ends={ends(a)}
        refusedDay={refusedDays[a.id] ?? null}
        refusal={refusals[a.id] ?? null}
        saved={saved[a.id] ?? null}
        arriving={arriving[a.id] ?? null}
        {disabled}
        {tried}
      />
    {/if}
  {/each}
</div>
