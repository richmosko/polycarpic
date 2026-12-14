<script lang="ts">
  // The card's details: where its entries come from, the transactions not offered for posting, and every feed start move (DESIGN § Custodial accounts and their feeds).
  import Icon from '../shell/Icon.svelte';
  import { dateTime, longDate } from '../transactions/format';
  import { formatSigned } from '../format/money';
  import { FEED_COPY as C, feedState, openRange, providerLabel, spans, type FeedFacts } from './feed';

  type HeldRow = { rawTransactionId: string; date: string; payee: string; amount: string };
  let { id, feed, entityId }: { id: string; feed: FeedFacts; entityId: string | null } = $props();

  const kind = $derived(feedState(feed));
  const list = $derived(spans(feed));
  const open = $derived(openRange(feed));
  const source = $derived(providerLabel((open ?? feed.ranges.at(-1))?.provider ?? null));
  let heldOpen = $state(false);
  let rows = $state<HeldRow[]>([]);
  let more = $state(false);
  let failed = $state(false);
  let busy = $state(false);

  async function load() {
    if (!entityId || busy) return;
    busy = true;
    failed = false;
    // The cursor is opaque to the page: the date and id of the last row shown, sent back as is (addendum 2 §5).
    const last = rows.at(-1);
    const before = last ? `${last.date}_${last.rawTransactionId}` : undefined;
    try {
      const res = await fetch(`/api/v1/entities/${entityId}/custodial-accounts/${id}/held${before ? `?before=${encodeURIComponent(before)}` : ''}`, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { rows: HeldRow[]; more: boolean };
      rows = [...rows, ...body.rows];
      more = body.more;
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
  function toggle() {
    heldOpen = !heldOpen;
    if (heldOpen && rows.length === 0) void load();
  }
</script>

<div class="border-border mt-4 grid gap-4 border-t pt-4 text-sm" data-testid="feed-details">
  <section>
    <h4 class="m-0 text-sm font-medium">{C.heading}</h4>
    <p class="text-muted-foreground m-0 mt-1 text-xs">{C.gloss}</p>
    {#if list.length > 0}
      <ol class="m-0 mt-2 grid list-none gap-1 p-0">
        {#each list as span}
          <li class="flex items-baseline gap-2">
            <span aria-hidden="true" class="inline-block size-2.5 shrink-0 rounded-[2px] border {span.kind === 'feed' ? 'border-positive bg-positive' : 'border-muted-foreground'}"></span>
            <span>{span.text}</span>
          </li>
        {/each}
      </ol>
    {/if}
    {#if kind === 'new'}<p class="m-0 mt-2">{C.nothingPosted}</p>{:else if kind === 'unfed'}<p class="m-0 mt-2">{C.noFeed}</p>{/if}
  </section>

  {#if feed.held.count > 0}
    <section data-testid="feed-held">
      <h4 class="m-0 text-sm font-medium">{C.heldHeading(feed.held.count)}</h4>
      <p class="text-muted-foreground m-0 mt-1 text-xs">{C.heldBody(source, open?.start ?? null)} <a class="underline" href="/transactions">For review</a></p>
      <button type="button" class="mt-2 inline-flex items-center gap-1.5 text-[13px]" aria-expanded={heldOpen} aria-controls="held-{id}" onclick={toggle}>
        <Icon name="chevronDown" class="size-4 {heldOpen ? 'rotate-180' : ''}" />{C.heldShow(feed.held.count)}
      </button>
      {#if heldOpen}
        <div id="held-{id}" class="mt-2">
          {#if failed}<p class="m-0 text-xs" role="alert">The list didn’t load. Try again.</p>{/if}
          <ul class="m-0 grid list-none gap-1 p-0">
            {#each rows as r (r.rawTransactionId)}
              <li class="flex flex-wrap items-baseline justify-between gap-2"><span class="font-mono text-xs">{longDate(r.date)}</span><span class="min-w-0 flex-1 break-words">{r.payee}</span><span class="font-mono">{formatSigned(r.amount)}</span></li>
            {/each}
          </ul>
          <p class="text-muted-foreground m-0 mt-2 text-xs">{C.heldCount(rows.length, feed.held.count)}</p>
          {#if more}<button type="button" class="mt-1 text-[13px] underline" disabled={busy} onclick={() => void load()}>{C.heldMore}</button>{/if}
        </div>
      {/if}
    </section>
  {/if}

  {#if feed.moves.length > 0}
    <section data-testid="feed-moves">
      <h4 class="m-0 text-sm font-medium">{C.movesHeading(feed.moves.length)}</h4>
      <p class="text-muted-foreground m-0 mt-1 text-xs">{C.movesHint}</p>
      <ul class="m-0 mt-2 grid list-none gap-2 p-0">
        {#each feed.moves as m}
          <li>
            <div class="text-muted-foreground text-xs">{dateTime(m.at)} · {m.by}</div>
            <div class="font-mono text-[13px]">{longDate(m.from)} → {longDate(m.to)}</div>
            <div>“{m.reason}”</div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>
