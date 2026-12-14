<script lang="ts">
  // "At <provider>" and "In <entity>": each provider account against a select of the entity's custodial accounts, Not tracked first
  // (DESIGN `.conn-map-row`). The options are the page's own list; nothing is typed here.
  // A choice that opens a feed shows the Feed start box under its row; one that ends a feed shows the caution note (DESIGN § Custodial accounts and their feeds).
  import { longDate } from '../transactions/format';
  import { maskOf } from './copy';
  import { endNote, feedStartHelp, feedStartMin, feedStartProblem, FEED_FIELD, NO_FEED_TARGET } from './feed-start';
  import type { MappedAccount, Target } from './types';

  let {
    provider,
    entity,
    accounts,
    targets,
    choice = $bindable(),
    feedStarts = $bindable({}),
    refused = {},
    today = new Date().toISOString().slice(0, 10),
    disabled = false,
    tried = false,
  }: {
    provider: string;
    entity: string;
    accounts: MappedAccount[];
    targets: Target[];
    /** Provider account id → custodial account id, or '' for Not tracked. */
    choice: Record<string, string>;
    /** Provider account id → the feed start typed for the custodial account it opens a feed on. */
    feedStarts?: Record<string, string>;
    /** Provider account id → the day an entry by hand was posted meanwhile (`hand_entry_after`): the field's floor moves past it. */
    refused?: Record<string, string>;
    today?: string;
    disabled?: boolean;
    /** Save was pressed: an empty Feed start is an error from now on. */
    tried?: boolean;
  } = $props();
  const field = 'border-input bg-card text-foreground focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none';
  const target = (id: string) => targets.find((t) => t.id === id);
  /** The custodial account the provider account was mapped to when this opened, if its feed is open: choosing it again changes nothing. */
  const same = (a: MappedAccount) => a.tracked && a.custodialAccountId !== null && a.custodialAccountId === (choice[a.id] || null);
  const opens = (a: MappedAccount) => {
    const id = choice[a.id];
    if (!id || same(a)) return null;
    const t = target(id);
    return t && !t.feed?.openStart ? t : null;
  };
  const fedBy = (a: MappedAccount) => {
    const id = choice[a.id];
    return id && same(a) ? (target(id)?.feed?.openStart ?? null) : null;
  };
  /** Not tracked on the last provider account that feeds an open range. */
  const ends = (a: MappedAccount) => {
    const was = a.tracked ? a.custodialAccountId : null;
    if (!was || (choice[a.id] || null) === was) return null;
    const t = target(was);
    const others = accounts.some((o) => o.id !== a.id && o.tracked && o.custodialAccountId === was && (choice[o.id] || null) === was);
    return t?.feed?.openStart && !others ? { name: t.name, start: t.feed.openStart } : null;
  };
  const floor = (a: MappedAccount, t: Target): Target['feed'] => {
    const f = t.feed ?? NO_FEED_TARGET;
    const day = refused[a.id];
    return day && (!f.latestHand || day > f.latestHand.date) ? { ...f, latestHand: { date: day, journalNumber: f.latestHand?.journalNumber ?? '' } } : f;
  };
  const problem = (a: MappedAccount, t: Target) => {
    const v = feedStarts[a.id] ?? '';
    if (v === '' && !tried) return null;
    const f = floor(a, t)!;
    if (refused[a.id] && v !== '' && v <= refused[a.id]!) return `Choose a date after ${longDate(refused[a.id]!)}.`;
    return feedStartProblem(t.name, f, v, today);
  };
</script>

<div class="text-muted-foreground border-border grid grid-cols-[1fr_220px] gap-3 border-b pb-1.5 font-mono text-[11px] font-medium tracking-[0.06em] uppercase max-[760px]:hidden"><span>At {provider}</span><span>In {entity}</span></div>
<div>
  {#each accounts as a (a.id)}
    {@const t = opens(a)}
    {@const e = ends(a)}
    {@const fed = fedBy(a)}
    <div class="border-border grid grid-cols-[1fr_220px] items-center gap-3 border-b py-2.5 last:border-b-0 max-[760px]:grid-cols-1 max-[760px]:gap-1.5">
      <label for="map-{a.id}" class="flex min-w-0 flex-col gap-0.5">
        <span>{a.name}{#if a.numberMask}{' '}<span class="text-muted-foreground font-mono text-[13px]" title="Account number ending {a.numberMask}">{maskOf(a.numberMask)}</span>{/if}</span>
      </label>
      <select id="map-{a.id}" class={field} bind:value={choice[a.id]} {disabled}>
        <option value="">Not tracked</option>
        {#each targets as o (o.id)}<option value={o.id} disabled={!!o.feed?.openStart && o.id !== a.custodialAccountId}>{o.name}{o.mask ? ` ${o.mask}` : ''}{o.feed?.openStart ? ' (fed)' : ''}</option>{/each}
      </select>
      {#if t}
        {@const err = problem(a, t)}
        <div class="feed-start-field col-span-full grid gap-1">
          <label for="feed-{a.id}" class="text-[13px] font-medium">{FEED_FIELD.label}</label>
          <input
            id="feed-{a.id}"
            type="date"
            class="{field} aria-invalid:border-destructive max-w-[220px] max-[760px]:max-w-none"
            bind:value={feedStarts[a.id]}
            min={feedStartMin(floor(a, t)!) ?? undefined}
            max={today}
            {disabled}
            aria-invalid={err ? 'true' : undefined}
            aria-describedby="feed-{a.id}-help{err ? ` feed-${a.id}-err` : ''}"
          />
          {#if err}<div class="text-destructive text-[13px]" id="feed-{a.id}-err">{err}</div>{/if}
          <div class="text-muted-foreground text-xs" id="feed-{a.id}-help">{feedStartHelp(t.name, floor(a, t)!)}</div>
        </div>
      {:else if fed}
        <div class="text-muted-foreground col-span-full text-xs">{FEED_FIELD.open(fed, target(choice[a.id]!)?.name ?? 'the account')}</div>
      {:else if e}
        {@const n = endNote(e.name, e.start, a.lastRow)}
        <div class="feed-start-ends col-span-full rounded-md border px-3 py-2 text-[13px]" style="border-color: color-mix(in srgb, var(--warning) 45%, var(--card))"><strong>{n.lead}</strong>{n.rest}</div>
      {/if}
    </div>
  {/each}
</div>
