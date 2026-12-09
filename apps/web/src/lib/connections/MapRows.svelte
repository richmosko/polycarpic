<script lang="ts">
  // "At <provider>" and "In <entity>": each provider account against a select of the entity's custodial accounts, Not tracked first
  // (DESIGN `.conn-map-row`). The options are the page's own list; nothing is typed here.
  import { maskOf } from './copy';
  import type { MappedAccount, Target } from './types';

  let {
    provider,
    entity,
    accounts,
    targets,
    choice = $bindable(),
    disabled = false,
  }: {
    provider: string;
    entity: string;
    accounts: MappedAccount[];
    targets: Target[];
    /** Provider account id → custodial account id, or '' for Not tracked. */
    choice: Record<string, string>;
    disabled?: boolean;
  } = $props();
  const field = 'border-input bg-card text-foreground focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none';
</script>

<div class="text-muted-foreground border-border grid grid-cols-[1fr_220px] gap-3 border-b pb-1.5 font-mono text-[11px] font-medium tracking-[0.06em] uppercase max-[760px]:hidden"><span>At {provider}</span><span>In {entity}</span></div>
<div>
  {#each accounts as a (a.id)}
    <div class="border-border grid grid-cols-[1fr_220px] items-center gap-3 border-b py-2.5 last:border-b-0 max-[760px]:grid-cols-1 max-[760px]:gap-1.5">
      <label for="map-{a.id}" class="flex min-w-0 flex-col gap-0.5">
        <span>{a.name}{#if a.numberMask}{' '}<span class="text-muted-foreground font-mono text-[13px]" title="Account number ending {a.numberMask}">{maskOf(a.numberMask)}</span>{/if}</span>
      </label>
      <select id="map-{a.id}" class={field} bind:value={choice[a.id]} {disabled}>
        <option value="">Not tracked</option>
        {#each targets as t (t.id)}<option value={t.id}>{t.name}{t.mask ? ` ${t.mask}` : ''}</option>{/each}
      </select>
    </div>
  {/each}
</div>
